// 더 새 커밋의 자동 배포가 준비되면, 승인을 기다리는 옛 자동 배포 실행을 고른다(취소 대상).
//
// release.yml 의 supersede job 이 부른다(이 실행의 커밋이 VM 을 바꾸고 이미지 빌드가 끝났을 때):
//   gh api "repos/<owner>/<repo>/actions/workflows/release.yml/runs?status=waiting&per_page=100" > waiting.json
//   node tooling/checks/supersede-waiting.mjs --sha <40자> --run-id <이 실행 id> --runs waiting.json
// 표준 출력에 취소할 run id 를 한 줄에 하나씩 낸다.
//
// 왜 필요한가: deploy job 의 `concurrency: deploy-production` 은 환경 승인을 기다리는 job 도 그룹을 쥔 것으로 본다.
// 그래서 옛 실행이 승인 대기로 남아 있으면 새 실행의 deploy 는 승인 요청도 못 하고 줄을 선다 — 사람이 옛 대기를
// 먼저 승인하거나 취소해야 했다(2026-12-11 bb354c8 → 21c17b7). 옛 대기를 취소해도 잃는 것은 없다:
// 배포는 운영 태그부터 대상 커밋까지를 한 번에 올리고(deploy-services.mjs), migration 도 DB head 와 이미지
// head 를 비교해 다시 판정한다(deploy.sh 종료 3).
//
// 고르는 규칙:
// - 이 실행이 아닌 것, `workflow_run`(main 머지 자동 배포)으로 시작한 것만. 수동 실행(되돌리기 포함)은 사람이 고른
//   커밋이라 건드리지 않는다.
// - 상태가 `waiting`(환경 승인 대기 — production 또는 production-migrate) 인 것만. 승인되어 도는 실행은 고르지 않는다.
// - 그 커밋이 이 커밋의 조상인 것만(더 오래된 커밋). 같은 커밋이나 갈라진 커밋은 고르지 않는다.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const SHA40 = /^[0-9a-f]{40}$/;

/**
 * @param {object} input
 * @param {string} input.sha 이 실행이 배포할 커밋(40자)
 * @param {number} input.runId 이 실행의 id
 * @param {unknown} input.response Actions "list workflow runs" 응답 JSON (status=waiting)
 * @param {(older: string, newer: string) => boolean} input.isAncestor older 가 newer 의 조상인가
 * @returns {{cancel: number[], notes: string[]}}
 */
export function pickSuperseded({ sha, runId, response, isAncestor }) {
  if (!SHA40.test(sha)) throw new Error(`sha 는 40자 hex 여야 한다: ${sha}`);
  const list = /** @type {{workflow_runs?: unknown}} */ (response)?.workflow_runs;
  if (!Array.isArray(list)) throw new Error("응답에 workflow_runs 배열이 없다 — API 오류로 보고 중단한다");
  const cancel = [];
  const notes = [];
  for (const run of list) {
    if (!run || run.id === runId || run.status !== "waiting") continue;
    const label = `run ${run.id} (${String(run.head_sha).slice(0, 12)})`;
    if (run.event !== "workflow_run") {
      notes.push(`${label}: 수동 실행이라 두었다`);
      continue;
    }
    if (!SHA40.test(String(run.head_sha)) || run.head_sha === sha || !isAncestor(run.head_sha, sha)) {
      notes.push(`${label}: 이 커밋보다 오래된 커밋이 아니라 두었다`);
      continue;
    }
    cancel.push(run.id);
    notes.push(`${label}: 더 새 커밋 ${sha.slice(0, 12)} 의 배포가 대신한다 — 취소`);
  }
  return { cancel, notes };
}

function arg(argv, name) {
  const at = argv.indexOf(name);
  return at >= 0 ? argv[at + 1] : undefined;
}

function main(argv) {
  const sha = arg(argv, "--sha") ?? "";
  const runId = Number(arg(argv, "--run-id"));
  const file = arg(argv, "--runs");
  if (!file || !Number.isInteger(runId)) throw new Error("--sha, --run-id, --runs 가 필요하다");
  const response = JSON.parse(readFileSync(file, "utf8"));
  const isAncestor = (older, newer) => {
    try {
      execFileSync("git", ["merge-base", "--is-ancestor", older, newer], { stdio: "ignore" });
      return true;
    } catch {
      return false;
    }
  };
  const { cancel, notes } = pickSuperseded({ sha, runId, response, isAncestor });
  for (const note of notes) console.error(`::notice::${note}`);
  for (const id of cancel) console.log(id);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(`::error::${error instanceof Error ? error.message : error}`);
    process.exit(1);
  }
}
