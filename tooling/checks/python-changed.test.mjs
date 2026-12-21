import assert from "node:assert/strict";
import test from "node:test";
import { countBaselineEntries, selectPythonFiles } from "./python-changed.mjs";

test("API Python 파일만 apps/api 상대 경로로 고른다", () => {
  assert.deepEqual(
    selectPythonFiles([
      "apps/api/app/main.py",
      "apps/api/tests/test_a.py",
      "apps/api/app/main.py",
      "apps/web/src/page.tsx",
      "tooling/x.py",
      "apps/api/pyproject.toml",
    ]),
    ["app/main.py", "tests/test_a.py"],
  );
});

test("Alembic revision 은 포맷 대상에서 뺀다", () => {
  assert.deepEqual(selectPythonFiles(["apps/api/alembic/versions/abc_init.py", "apps/api/alembic/env.py"]), [
    "alembic/env.py",
  ]);
});

test("basedpyright baseline 항목 수를 파일 합으로 센다", () => {
  const text = JSON.stringify({ files: { "./a.py": [{ code: "x" }, { code: "y" }], "./b.py": [{ code: "z" }] } });
  assert.equal(countBaselineEntries(text), 3);
  assert.equal(countBaselineEntries("{}"), 0);
});
