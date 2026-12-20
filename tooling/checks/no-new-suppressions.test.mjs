import assert from "node:assert/strict";
import test from "node:test";
import { findAddedSuppressions, findInNewFile } from "./no-new-suppressions.mjs";

const diff = (file, hunk, lines) => [`--- a/${file}`, `+++ b/${file}`, hunk, ...lines].join("\n");

test("추가된 줄의 억제 주석을 파일·줄 번호와 함께 찾는다", () => {
  const out = findAddedSuppressions(
    [
      diff("apps/web/src/a.tsx", "@@ -10,0 +11,2 @@", ["+  // biome-ignore lint/x: 이유", "+  const a = 1;"]),
      diff("apps/api/app/b.py", "@@ -3 +3,3 @@", [
        "-import os",
        "+import os  # noqa: F401",
        "+x = 1",
        "+y = f()  # type: ignore[arg-type]",
      ]),
    ].join("\n"),
  );
  assert.deepEqual(out, [
    "apps/web/src/a.tsx:11: // biome-ignore lint/x: 이유",
    "apps/api/app/b.py:3: import os  # noqa: F401",
    "apps/api/app/b.py:5: y = f()  # type: ignore[arg-type]",
  ]);
});

test("지운 줄·코드 아닌 파일·이 검사 자신은 보지 않는다", () => {
  const out = findAddedSuppressions(
    [
      diff("apps/api/app/c.py", "@@ -1 +0,0 @@", ["-x = 1  # pyright: ignore"]),
      diff("AGENTS.md", "@@ -1,0 +1 @@", ["+`# noqa` 를 새로 넣지 않는다"]),
      diff("tooling/checks/no-new-suppressions.test.mjs", "@@ -1,0 +1 @@", ['+"// @ts-ignore"']),
    ].join("\n"),
  );
  assert.deepEqual(out, []);
});

test("추적 안 된 새 파일은 모든 줄을 본다", () => {
  assert.deepEqual(findInNewFile("apps/web/src/new.ts", "const a = 1;\n// @ts-expect-error 이유\nf(a);"), [
    "apps/web/src/new.ts:2: // @ts-expect-error 이유",
  ]);
  assert.deepEqual(findInNewFile("docs/new.md", "# noqa"), []);
});
