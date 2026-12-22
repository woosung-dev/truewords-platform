import assert from "node:assert/strict";
import test from "node:test";
import { compare, countIgnores, isScanned, nextBaseline, parseAllowIncrease } from "./ignore-ratchet.mjs";

test("다섯 가지 검사 끄기 주석을 센다", () => {
  const source = [
    "// biome-ignore lint/x: 이유",
    "import os  # noqa: F401",
    "x = 1  # type: ignore[assignment]",
    "y = 2  # pyright: ignore[reportFoo]",
    "// @ts-expect-error 이유",
    "// @ts-ignore",
    "# 일반 주석 noqa 아님: notype",
  ].join("\n");
  assert.equal(countIgnores(source), 6);
});

test("대소문자·파일 단위 끄기·포맷 끄기도 센다", () => {
  const source = [
    "import os  # NOQA",
    "# ruff: noqa",
    "# flake8: noqa: E501",
    "// @ts-nocheck",
    "# pyright: basic",
    "# pyright: reportGeneralTypeIssues=false",
    "x = [1,2]  # fmt: skip",
    "# fmt: off",
    "#type:ignore",
    "/* biome-ignore-all lint: x */",
  ].join("\n");
  assert.equal(countIgnores(source), 10);
  assert.equal(countIgnores("# pyright: strict\n# 설명: noqa 라는 낱말"), 0);
});

test("생성 코드·문서·이 검사 자신은 세지 않는다", () => {
  assert.equal(isScanned("apps/api/app/main.py"), true);
  assert.equal(isScanned("apps/web/src/app/page.tsx"), true);
  assert.equal(isScanned("packages/api-client-ts/src/generated/sdk.gen.ts"), false);
  assert.equal(isScanned("docs/specs/a.md"), false);
  assert.equal(isScanned("tooling/checks/ignore-ratchet.test.mjs"), false);
  assert.equal(isScanned("README.md"), false);
});

test("파일마다 늘어난 것만 실패로 본다 (새 파일은 0 기준)", () => {
  const { increased, decreased } = compare({ "a.py": 3, "b.ts": 1, "new.py": 1 }, { "a.py": 2, "b.ts": 2 });
  assert.deepEqual(increased, [
    { file: "a.py", now: 3, allowed: 2 },
    { file: "new.py", now: 1, allowed: 0 },
  ]);
  assert.deepEqual(decreased, [{ file: "b.ts", now: 1, allowed: 2 }]);
});

test("다른 파일로 옮겨도 늘어난 파일은 잡는다", () => {
  const { increased } = compare({ "a.py": 0, "b.py": 2 }, { "a.py": 1, "b.py": 1 });
  assert.deepEqual(increased, [{ file: "b.py", now: 2, allowed: 1 }]);
});

test("--update 는 낮추기만 하고, 늘리기는 승인된 파일만 한다", () => {
  const current = { "a.py": 1, "b.py": 5, "c.py": 2 };
  const baseline = { "a.py": 3, "b.py": 4, "gone.py": 1 };
  assert.deepEqual(nextBaseline(current, baseline), { "a.py": 1, "b.py": 4 });
  assert.deepEqual(nextBaseline(current, baseline, { allowIncrease: ["c.py"] }), { "a.py": 1, "b.py": 4, "c.py": 2 });
});

test("--allow-increase 는 파일 목록이 있어야 한다", () => {
  assert.deepEqual(parseAllowIncrease(["--update", "--allow-increase=a.py,b.ts"]), ["a.py", "b.ts"]);
  assert.equal(parseAllowIncrease(["--update", "--allow-increase"]), null);
  assert.deepEqual(parseAllowIncrease(["--update"]), []);
});
