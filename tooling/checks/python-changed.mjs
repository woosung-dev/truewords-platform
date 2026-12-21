import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

// 바뀐 Python 파일에만 ruff 포맷·import 정렬을 강제한다(전체 일괄 포맷은 릴리스 뒤 별도 PR).
//   node tooling/checks/python-changed.mjs          검사 (CI·make ci)
//   node tooling/checks/python-changed.mjs --write  고침: ruff check --fix → ruff format 순서 (make fix)
// basedpyright baseline 은 오류를 열 위치로 맞추므로 포맷만 해도 기존 오류가 "새 오류"로 보인다. 그래서 --write 는
// 포맷 뒤 baseline 위치를 다시 쓰되, 어느 파일에서든 오류 코드별 개수가 하나라도 늘면 되돌리고 실패한다(새 오류를 숨기지 않는다).
// 비교 기준은 PY_CHANGED_BASE(커밋 표현식) 또는 origin/main 과의 merge-base 다. 기준을 못 찾으면 통과시키지 않고 실패한다.
const root = fileURLToPath(new URL("../../", import.meta.url));
export const API_DIR = "apps/api";
const EXCLUDED = [`${API_DIR}/alembic/versions/`];
const PYRIGHT_BASELINE = `${API_DIR}/.basedpyright/baseline.json`;

/** 레포 상대 경로 목록에서 검사할 API Python 파일만 고른다 (중복 제거·정렬, apps/api 상대 경로로 돌려준다). */
export function selectPythonFiles(files) {
  const picked = new Set();
  for (const raw of files) {
    const file = raw.trim();
    if (!file.endsWith(".py") || !file.startsWith(`${API_DIR}/`)) continue;
    if (EXCLUDED.some((prefix) => file.startsWith(prefix))) continue;
    picked.add(file.slice(API_DIR.length + 1));
  }
  return [...picked].sort();
}

function git(args) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8" });
}

// -z: 한글 등 비 ASCII 파일 이름을 따옴표·8진수로 바꾸지 않고 그대로 받는다
function paths(text) {
  return text.split("\0").filter(Boolean);
}

export function resolveBase(env = process.env) {
  const explicit = env.PY_CHANGED_BASE?.trim();
  if (explicit && !/^0+$/.test(explicit)) return git(["rev-parse", "--verify", `${explicit}^{commit}`]).trim();
  return git(["merge-base", "HEAD", "origin/main"]).trim();
}

/** 기준 이후 커밋된 변경 + 작업 트리 변경 + 추적 안 된 새 파일 (지운 파일은 뺀다) */
function changedPaths(base) {
  const existing = new Set(paths(git(["ls-files", "-z", "--cached", "--others", "--exclude-standard"])));
  const all = [
    ...paths(git(["diff", "-z", "--name-only", "--diff-filter=ACMR", `${base}...HEAD`])),
    ...paths(git(["diff", "-z", "--name-only", "--diff-filter=ACMR", "HEAD"])),
    ...paths(git(["ls-files", "-z", "--others", "--exclude-standard"])),
  ];
  return all.filter((file) => existing.has(file));
}

function uv(args, { quiet = false } = {}) {
  const result = spawnSync("uv", ["run", "--frozen", ...args], {
    cwd: `${root}${API_DIR}`,
    stdio: quiet ? "ignore" : "inherit",
  });
  if (result.error) throw result.error;
  return result.status ?? 1;
}

const ruff = (args) => uv(["ruff", ...args]);
const basedpyright = (args, options) => uv(["basedpyright", "-p", "pyproject.toml", ...args], options);

/** baseline 에서 (파일, 오류 코드) 별 개수 */
function codeCounts(text) {
  const counts = new Map();
  for (const [file, entries] of Object.entries(JSON.parse(text).files ?? {})) {
    for (const { code } of entries) counts.set(`${file}\t${code}`, (counts.get(`${file}\t${code}`) ?? 0) + 1);
  }
  return counts;
}

/** before 보다 늘어난 (파일, 코드) 목록. 비어 있어야 위치만 옮겨진 것이다. */
export function grownEntries(beforeText, afterText) {
  const before = codeCounts(beforeText);
  const grown = [];
  for (const [key, count] of codeCounts(afterText)) {
    if (count > (before.get(key) ?? 0)) grown.push(key.replace("\t", " "));
  }
  return grown.sort();
}

/** 포맷으로 옮겨진 기존 오류의 위치만 baseline 에 다시 쓴다. 새 오류가 섞이면 되돌리고 오류를 보여 준다. */
function resyncPyrightBaseline() {
  const path = `${root}${PYRIGHT_BASELINE}`;
  const before = readFileSync(path, "utf8");
  basedpyright(["--writebaseline"], { quiet: true });
  const grown = grownEntries(before, readFileSync(path, "utf8"));
  if (grown.length > 0) {
    writeFileSync(path, before);
    console.error("python-changed: 새 타입 오류가 있어 basedpyright baseline 을 되돌렸다. 오류를 고친다:");
    for (const entry of grown) console.error(`  ${entry}`);
    basedpyright([]);
    return 1;
  }
  return 0;
}

function main() {
  const write = process.argv.includes("--write");
  let base;
  try {
    base = resolveBase();
  } catch {
    console.error(
      "python-changed: 비교 기준 커밋을 찾지 못했다. origin/main 을 fetch 하거나 PY_CHANGED_BASE 를 지정한다.",
    );
    process.exit(1);
  }
  const files = selectPythonFiles(changedPaths(base));
  if (files.length === 0) {
    console.log(`python-changed: ${base.slice(0, 7)} 이후 바뀐 API Python 파일 없음`);
    return;
  }
  console.log(`python-changed: ${files.length}개 파일 (기준 ${base.slice(0, 7)})`);
  // --force-exclude: 파일을 직접 넘겨도 pyproject 의 extend-exclude(alembic/versions)를 지킨다
  const common = ["--force-exclude"];
  // 두 단계를 모두 실행해 한 번에 결과를 보인다. 고칠 때 순서는 lint --fix → format 으로 고정이다.
  const lint = ruff(["check", ...(write ? ["--fix"] : []), "--extend-select", "I", ...common, ...files]);
  const format = ruff(["format", ...(write ? [] : ["--check", "--diff"]), ...common, ...files]);
  const types = write ? resyncPyrightBaseline() : 0;
  const status = lint || format || types;
  if (status !== 0) {
    if (!write) console.error("python-changed: `make fix` 로 고친 뒤 다시 실행한다.");
    process.exit(status);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
