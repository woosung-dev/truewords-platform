import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

// 포맷으로 옮겨진 기존 타입 오류의 위치를 basedpyright baseline 에 다시 쓴다 (pnpm fix 가 ruff 뒤에 실행).
// basedpyright baseline 은 오류를 열 위치로 맞추므로 포맷만 해도 기존 오류가 "새 오류"로 보인다. 그래서
// 위치를 다시 쓰되, 어느 파일에서든 오류 코드별 개수가 하나라도 늘면 되돌리고 실패한다(새 오류를 숨기지 않는다).
// pnpm fix 는 apps/api 에 커밋 안 된 변경이 없으면 건너뛴다. 이미 커밋한 뒤라면 이 파일을 직접 실행한다.
const root = fileURLToPath(new URL("../../", import.meta.url));
const API_DIR = "apps/api";
const PYRIGHT_BASELINE = `${API_DIR}/.basedpyright/baseline.json`;

function basedpyright(args, { quiet = false } = {}) {
  const result = spawnSync("uv", ["run", "--frozen", "basedpyright", "-p", "pyproject.toml", ...args], {
    cwd: `${root}${API_DIR}`,
    stdio: quiet ? "ignore" : "inherit",
  });
  if (result.error) throw result.error;
}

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
    console.error("pyright-baseline: 새 타입 오류가 있어 basedpyright baseline 을 되돌렸다. 오류를 고친다:");
    for (const entry of grown) console.error(`  ${entry}`);
    basedpyright([]);
    return 1;
  }
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.exit(resyncPyrightBaseline());
