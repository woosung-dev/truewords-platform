import assert from "node:assert/strict";
import { test } from "node:test";
import { compare, countSource } from "./hoondok-token-ratchet.mjs";

test("간격은 4·8·16·24·32·48 과 토큰만 허용하고 나머지 px 를 센다", () => {
  const css = `[data-app="hoondok"] { .a { padding: 10px var(--space-4) 12px; margin: 0 calc(-1 * var(--gutter)); gap: 8px; } }`;
  assert.equal(countSource(css).spacing, 2);
});

test("메인 파일은 첫 토큰 블록(정의 자리)을 세지 않는다", () => {
  const css = `[data-app="hoondok"] { --space-x: 10px; } [data-app="hoondok"] { .a { padding: 10px; } }`;
  assert.equal(countSource(css, { hasTokens: true }).spacing, 1);
});

test("반경·글자 크기·버튼 높이 규칙", () => {
  const css = `[data-app="hoondok"] { .a { border-radius: 14px; font-size: 17px; } .b { border-radius: var(--r); font-size: var(--fs-md); } .btn-x { min-height: 50px; } .btn-y { min-height: 48px; } }`;
  assert.deepEqual(countSource(css), { spacing: 0, radius: 1, fontSize: 1, tapHeight: 1 });
});

test("기준선보다 늘면 실패 목록, 줄면 낮출 수 있는 목록", () => {
  const base = { "a.css": { spacing: 3, radius: 1, fontSize: 0, tapHeight: 0 } };
  const now = { "a.css": { spacing: 4, radius: 0, fontSize: 0, tapHeight: 0 } };
  const { increased, decreased } = compare(now, base);
  assert.deepEqual(increased, ["a.css: spacing 3 → 4"]);
  assert.deepEqual(decreased, ["a.css: radius 1 → 0"]);
});
