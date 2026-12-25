import assert from "node:assert/strict";
import test from "node:test";
import { grownEntries } from "./pyright-baseline.mjs";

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
