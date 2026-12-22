import assert from "node:assert/strict";
import test from "node:test";
import { grownEntries, selectPythonFiles } from "./python-changed.mjs";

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

test("baseline 다시 쓰기는 위치 이동만 허용하고 파일·코드별 증가를 잡는다", () => {
  const base = {
    files: { "./a.py": [{ code: "x", range: { startColumn: 1 } }, { code: "y" }], "./b.py": [{ code: "x" }] },
  };
  const moved = {
    files: { "./a.py": [{ code: "y" }, { code: "x", range: { startColumn: 9 } }], "./b.py": [{ code: "x" }] },
  };
  assert.deepEqual(grownEntries(JSON.stringify(base), JSON.stringify(moved)), []);
  // 총 개수는 같아도 b.py 의 x 하나가 사라지고 a.py 에 새 x 가 생기면 잡는다
  const swapped = { files: { "./a.py": [{ code: "x" }, { code: "x" }, { code: "y" }] } };
  assert.deepEqual(grownEntries(JSON.stringify(base), JSON.stringify(swapped)), ["./a.py x"]);
});
