import assert from "node:assert/strict";
import test from "node:test";
import { pickSuperseded } from "./supersede-waiting.mjs";

const sha = (n) => String(n).repeat(40).slice(0, 40);
const NEW = sha("c");
const OLD = sha("a");
const OTHER = sha("b"); // 갈라진 커밋(조상 아님)
// a → c 만 조상 관계다
const isAncestor = (older, newer) => older === OLD && newer === NEW;
const run = (id, head_sha, extra = {}) => ({ id, head_sha, event: "workflow_run", status: "waiting", ...extra });

test("승인 대기 중인 옛 자동 배포만 고른다", () => {
  const response = {
    workflow_runs: [
      run(10, OLD),
      run(11, OLD, { event: "workflow_dispatch" }), // 수동 실행(되돌리기 포함)은 사람이 고른 것
      run(12, OTHER), // 조상이 아닌 커밋
      run(13, NEW), // 같은 커밋의 다른 실행
      run(14, OLD, { status: "in_progress" }), // 이미 승인되어 도는 실행
      run(20, NEW), // 이 실행
    ],
  };
  const { cancel, notes } = pickSuperseded({ sha: NEW, runId: 20, response, isAncestor });
  assert.deepEqual(cancel, [10]);
  assert.ok(notes.some((note) => note.includes("run 11") && note.includes("수동")));
  assert.ok(notes.some((note) => note.includes("run 12")));
});

test("대기 중인 실행이 없으면 아무것도 고르지 않는다", () => {
  assert.deepEqual(pickSuperseded({ sha: NEW, runId: 1, response: { workflow_runs: [] }, isAncestor }).cancel, []);
});

test("잘못된 입력은 중단한다", () => {
  assert.throws(() => pickSuperseded({ sha: "abc", runId: 1, response: { workflow_runs: [] }, isAncestor }));
  assert.throws(() => pickSuperseded({ sha: NEW, runId: 1, response: { message: "Bad credentials" }, isAncestor }));
});
