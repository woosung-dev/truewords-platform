import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { HOONDOK_CSS, listHoondokCssFiles, splitTokenBlock } from "./hoondok-css.mjs";

// 훈독 CSS 토큰 래칫 (간격·반경·글자 크기·버튼 높이).
// 지금 남아 있는 하드코딩 값은 한 번에 다 고치지 않는다. 파일별 위반 개수를 기준선(baseline JSON)과 비교해
// 늘면 실패하고, 줄면 기준선을 낮추라고 알린다. 새 코드는 토큰(--space-* · --r* · --fs-*)을 쓰게 된다.
//   검사: node tooling/checks/hoondok-token-ratchet.mjs
//   기준선 낮추기(값을 줄인 PR 에서만): node tooling/checks/hoondok-token-ratchet.mjs --write
const root = fileURLToPath(new URL("../../", import.meta.url));
export const BASELINE = "tooling/checks/hoondok-token-ratchet.baseline.json";

// 간격 4·8·16·24·32·48 (+0). 토큰 블록의 --space-* 와 같은 값이다. 12 처럼 그 밖의 px 는 위반으로 센다
export const SPACE_OK = new Set([0, 4, 8, 16, 24, 32, 48]);
const RADIUS_OK = /^(0|50%|inherit|var\(--r(-[a-z]+)?\)( var\(--r(-[a-z]+)?\)| 0)*)$/;
const FONT_OK = /^(var\(--fs-[\w-]+\)|inherit|1em|100%)$/;
// 버튼·행 min-height: 44(작은 버튼, 전환기) · 48(기본) · 56(화면의 주 행동 하나)
export const TAP_OK = new Set([44, 48, 56]);

export const RULES = {
  spacing: (prop, value) =>
    /^(padding|margin|gap|row-gap|column-gap)/.test(prop)
      ? [...value.replace(/var\([^)]*\)|env\([^)]*\)/g, "").matchAll(/(-?\d*\.?\d+)px/g)].filter(
          (m) => !SPACE_OK.has(Math.abs(Number(m[1]))),
        ).length
      : 0,
  radius: (prop, value) => (/radius$/.test(prop) && !RADIUS_OK.test(value.trim()) ? 1 : 0),
  fontSize: (prop, value) => (prop === "font-size" && !FONT_OK.test(value.trim()) ? 1 : 0),
  tapHeight: (prop, value, selector) =>
    prop === "min-height" &&
    /btn|cta|chip|row|opt|pick/.test(selector) &&
    /^\d+px$/.test(value.trim()) &&
    !TAP_OK.has(Number.parseInt(value, 10))
      ? 1
      : 0,
};

/** CSS 한 파일의 규칙별 위반 수. 메인 hoondok.css 는 첫 토큰 블록(정의 자리)을 뺀다 */
export function countSource(source, { hasTokens = false } = {}) {
  const css = hasTokens ? splitTokenBlock(source).rest : source.replace(/\/\*[\s\S]*?\*\//g, "");
  const out = Object.fromEntries(Object.keys(RULES).map((key) => [key, 0]));
  let selector = "";
  for (const match of css.matchAll(/([^{};]+)\{|([\w-]+)\s*:\s*([^;{}]+);/g)) {
    if (match[1]) {
      selector = match[1].trim();
      continue;
    }
    for (const [key, rule] of Object.entries(RULES)) out[key] += rule(match[2], match[3], selector);
  }
  return out;
}

/** 기준선과 비교: 늘어난 항목(실패)과 줄어든 항목(기준선을 낮출 수 있음) */
export function compare(now, base) {
  const increased = [];
  const decreased = [];
  for (const [file, counts] of Object.entries(now))
    for (const key of Object.keys(RULES)) {
      const was = base[file]?.[key] ?? 0;
      if (counts[key] > was) increased.push(`${file}: ${key} ${was} → ${counts[key]}`);
      else if (counts[key] < was) decreased.push(`${file}: ${key} ${was} → ${counts[key]}`);
    }
  return { increased, decreased };
}

export function countAll(rootDir) {
  return Object.fromEntries(
    listHoondokCssFiles(rootDir).map((file) => [
      file,
      countSource(readFileSync(path.join(rootDir, file), "utf8"), { hasTokens: file === HOONDOK_CSS }),
    ]),
  );
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const now = countAll(root);
  const totals = Object.fromEntries(
    Object.keys(RULES).map((key) => [key, Object.values(now).reduce((sum, counts) => sum + counts[key], 0)]),
  );
  if (process.argv.includes("--write")) {
    writeFileSync(path.join(root, BASELINE), `${JSON.stringify(now, null, 2)}\n`);
    console.log(`기준선을 저장했습니다 (${BASELINE}) ${JSON.stringify(totals)}`);
  } else {
    const base = JSON.parse(readFileSync(path.join(root, BASELINE), "utf8"));
    const { increased, decreased } = compare(now, base);
    for (const line of decreased) console.log(`${line} (줄었음 — pnpm hoondok:ratchet:update 로 기준선을 낮추세요)`);
    if (increased.length) {
      console.error(
        [
          ...increased.map((line) => `${line} (늘었음)`),
          "새 간격·반경·글자 크기는 토큰을 쓰세요: var(--space-1·2·4·6·8·12) · var(--r*) · var(--fs-*). 버튼 높이는 44·48·56.",
        ].join("\n"),
      );
      process.exitCode = 1;
    } else console.log(`훈독 토큰 래칫 통과 (현재 위반 합계 ${JSON.stringify(totals)})`);
  }
}
