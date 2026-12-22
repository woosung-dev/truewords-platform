import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

// 검사 끄기 주석 래칫 — biome-ignore · @ts-expect-error · @ts-ignore · @ts-nocheck · # noqa · # ruff/flake8: noqa ·
// # type: ignore · # pyright: ignore · 파일 단위 pyright 모드·규칙 끄기 · # fmt: off/skip (대소문자 무시).
// 파일마다 개수를 baseline 과 견줘 늘어나면 실패한다. 오류는 고쳐서 없애고 주석으로 덮지 않는다.
// CI(환경변수 CI)에서는 줄어든 채 baseline 을 낮추지 않아도 실패한다 — 남는 여유를 나중에 다시 쓰지 못하게.
//   node tooling/checks/ignore-ratchet.mjs                              검사
//   node tooling/checks/ignore-ratchet.mjs --update                     줄어든 만큼 baseline 을 낮춘다(늘리지 않는다)
//   ... --update --allow-increase=<파일>[,<파일>]                       사용자가 승인한 파일만 늘린다. baseline diff 가 PR 리뷰에 보인다.
const root = fileURLToPath(new URL("../../", import.meta.url));
export const BASELINE = "tooling/checks/ignore-baseline.json";
const CODE_FILE = /\.(?:py|pyi|ts|tsx|js|jsx|mjs|cjs|css|json|jsonc)$/;
const SKIPPED = [
  "packages/api-client-ts/src/generated/",
  "contracts/",
  "docs/",
  "tooling/checks/ignore-ratchet.mjs",
  "tooling/checks/ignore-ratchet.test.mjs",
  "tooling/checks/ignore-baseline.json",
];
export const PATTERNS = [
  /biome-ignore/gi,
  /@ts-(?:expect-error|ignore|nocheck)\b/gi,
  /#\s*noqa\b/gi,
  /#\s*(?:ruff|flake8):\s*noqa\b/gi,
  /#\s*type:\s*ignore\b/gi,
  /#\s*(?:based)?pyright:\s*(?:ignore\b|basic\b|standard\b|off\b|report\w+\s*=\s*false)/gi,
  /#\s*fmt:\s*(?:off|skip)\b/gi,
];

export function isScanned(file) {
  return CODE_FILE.test(file) && !SKIPPED.some((prefix) => file.startsWith(prefix));
}

export function countIgnores(source) {
  let total = 0;
  for (const pattern of PATTERNS) total += source.match(pattern)?.length ?? 0;
  return total;
}

/** 현재 개수와 baseline 을 견준다. increased 가 비어야 통과다. */
export function compare(current, baseline) {
  const increased = [];
  const decreased = [];
  for (const file of new Set([...Object.keys(current), ...Object.keys(baseline)])) {
    const now = current[file] ?? 0;
    const allowed = baseline[file] ?? 0;
    if (now > allowed) increased.push({ file, now, allowed });
    else if (now < allowed) decreased.push({ file, now, allowed });
  }
  const byFile = (a, b) => a.file.localeCompare(b.file);
  return { increased: increased.sort(byFile), decreased: decreased.sort(byFile) };
}

/** 새 baseline. 파일마다 min(현재, 기존) 이고, allowIncrease 에 든 파일만 현재 값으로 올린다. 0 은 적지 않는다. */
export function nextBaseline(current, baseline, { allowIncrease = [] } = {}) {
  const allowed = new Set(allowIncrease);
  const next = {};
  for (const file of Object.keys(current).sort()) {
    const value = allowed.has(file) ? current[file] : Math.min(current[file], baseline[file] ?? 0);
    if (value > 0) next[file] = value;
  }
  return next;
}

export function scan() {
  // -z: 한글 등 비 ASCII 파일 이름을 따옴표·8진수로 바꾸지 않고 그대로 받는다
  const files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
    cwd: root,
    encoding: "utf8",
  })
    .split("\0")
    .filter((file) => file && isScanned(file));
  const counts = {};
  for (const file of files) {
    let source;
    try {
      source = readFileSync(`${root}${file}`, "utf8");
    } catch {
      continue; // 작업 트리에서 지운 파일
    }
    const count = countIgnores(source);
    if (count > 0) counts[file] = count;
  }
  return counts;
}

function readBaseline() {
  return JSON.parse(readFileSync(`${root}${BASELINE}`, "utf8"));
}

/** `--allow-increase=a,b` 의 파일 목록. 목록 없는 `--allow-increase` 는 null(거부) */
export function parseAllowIncrease(argv) {
  const files = [];
  for (const arg of argv) {
    if (arg === "--allow-increase") return null;
    if (arg.startsWith("--allow-increase="))
      files.push(...arg.slice("--allow-increase=".length).split(",").filter(Boolean));
  }
  return files;
}

function main() {
  const update = process.argv.includes("--update");
  const allowIncrease = parseAllowIncrease(process.argv);
  if (allowIncrease === null) {
    console.error("ignore-ratchet: --allow-increase=<파일>[,<파일>] 처럼 승인된 파일을 적는다.");
    process.exit(1);
  }
  const current = scan();
  const baseline = readBaseline();
  if (update) {
    const next = nextBaseline(current, baseline, { allowIncrease });
    writeFileSync(`${root}${BASELINE}`, `${JSON.stringify(next, null, 2)}\n`);
  }
  const { increased, decreased } = compare(current, update ? readBaseline() : baseline);
  if (increased.length > 0) {
    console.error("ignore-ratchet: 검사 끄기 주석이 늘었다. 주석 대신 원인을 고친다.");
    for (const { file, now, allowed } of increased) console.error(`  ${file}: ${allowed} → ${now}`);
    process.exit(1);
  }
  if (decreased.length > 0) {
    const message = `ignore-ratchet: ${decreased.length}개 파일에서 줄었다 — \`make fix\`(또는 --update)로 baseline 을 낮춰 커밋한다.`;
    for (const { file, now, allowed } of decreased) console.log(`  ${file}: ${allowed} → ${now}`);
    if (process.env.CI) {
      console.error(message);
      process.exit(1);
    }
    console.log(message);
  }
  const total = Object.values(current).reduce((sum, n) => sum + n, 0);
  console.log(`ignore-ratchet: 통과 (${total}개)`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
