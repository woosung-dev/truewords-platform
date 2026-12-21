import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

// 검사 끄기 주석(biome-ignore · # noqa · # type: ignore · # pyright: ignore · @ts-expect-error · @ts-ignore) 래칫.
// 파일마다 개수를 baseline 과 견줘 늘어나면 실패한다. 오류는 고쳐서 없애고 주석으로 덮지 않는다.
//   node tooling/checks/ignore-ratchet.mjs           검사
//   node tooling/checks/ignore-ratchet.mjs --update  줄어든 만큼 baseline 을 낮춘다(늘리지 않는다)
//   ... --update --allow-increase                    사용자가 승인한 예외만. baseline diff 가 PR 리뷰에 보인다.
const root = fileURLToPath(new URL("../../", import.meta.url));
export const BASELINE = "tooling/checks/ignore-baseline.json";
const CODE_FILE = /\.(?:py|pyi|ts|tsx|js|jsx|mjs|cjs|css|json|jsonc)$/;
const SKIPPED = [
  "packages/api-client-ts/src/generated/",
  "contracts/",
  "docs/",
  "tooling/checks/ignore-ratchet",
  "tooling/checks/ignore-baseline.json",
];
export const PATTERNS = [
  /biome-ignore/g,
  /#\s*noqa\b/g,
  /#\s*type:\s*ignore\b/g,
  /#\s*pyright:\s*ignore\b/g,
  /@ts-expect-error\b/g,
  /@ts-ignore\b/g,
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

/** 새 baseline. allowIncrease 가 아니면 파일마다 min(현재, 기존) 이다. 0 은 적지 않는다. */
export function nextBaseline(current, baseline, { allowIncrease = false } = {}) {
  const next = {};
  for (const file of Object.keys(current).sort()) {
    const value = allowIncrease ? current[file] : Math.min(current[file], baseline[file] ?? 0);
    if (value > 0) next[file] = value;
  }
  return next;
}

function scan() {
  const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {
    cwd: root,
    encoding: "utf8",
  })
    .split("\n")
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

function main() {
  const update = process.argv.includes("--update");
  const allowIncrease = process.argv.includes("--allow-increase");
  const current = scan();
  const baseline = readBaseline();
  if (update) {
    const next = nextBaseline(current, baseline, { allowIncrease });
    writeFileSync(`${root}${BASELINE}`, `${JSON.stringify(next, null, 2)}\n`);
  }
  const { increased, decreased } = compare(current, update ? readBaseline() : baseline);
  if (decreased.length > 0 && !update) {
    console.log(`ignore-ratchet: ${decreased.length}개 파일에서 줄었다 — \`make fix\` 가 baseline 을 낮춘다.`);
  }
  if (increased.length > 0) {
    console.error("ignore-ratchet: 검사 끄기 주석이 늘었다. 주석 대신 원인을 고친다.");
    for (const { file, now, allowed } of increased) console.error(`  ${file}: ${allowed} → ${now}`);
    process.exit(1);
  }
  const total = Object.values(current).reduce((sum, n) => sum + n, 0);
  console.log(`ignore-ratchet: 통과 (${total}개)`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
