# TrueWords Platform 작업 지침

## 시작과 소유권

- 대화·계획·문서는 한국어, 코드 이름·커밋 접두사는 영어, 주석은 한국어로 쓴다.
- 새 작업에서는 이 파일과 변경 대상 앱의 `AGENTS.md`를 읽고, 필요한 경우 `docs/README.md`에서 현재 명세를 찾는다. 오래된 계획의 완료 표시보다 현재 코드·테스트·운영 runbook을 우선한다.
- 사용자 웹은 `apps/web`, 관리자는 `apps/admin`, 업무 규칙·최종 권한 검사는 `apps/api`가 소유한다. 공유 패키지는 `packages/api-client-ts`, `packages/typescript-config`뿐이다. 앱 간 UI·테마·CSS를 공유하지 않는다.
- FastAPI 라우트·Pydantic 모델이 API 원본이다. `contracts/openapi.json`과 생성 SDK를 직접 수정하지 않는다. SSE는 별도 이벤트 계약을 따른다.

## 웹 앱 공통 (`apps/web`·`apps/admin`)

- 각 앱의 UI·테마·표시 유틸은 그 앱이 소유한다. 관리자는 Tailwind·shadcn(`src/components/ui`·`src/app/globals.css`), 사용자 웹은 직접 쓴 CSS(`src/components/hoondok`·`src/app/hoondok.css`)로 만들고, 표시 유틸은 각 앱의 `src/lib/utils.ts`에 둔다(앱 간 import 금지는 `pnpm boundaries:check`가 강제).
- 생성 DTO/SDK는 `@truewords/api-client-ts`, 공통 TypeScript 설정은 `@truewords/typescript-config`를 쓴다. 린트·포맷은 루트 `biome.json` 하나가 맡는다(앱별 린터·포맷터 설정을 만들지 않는다).
- API는 같은 origin의 `/api/backend` 프록시·쿠키 경로로 호출한다. 앱 간 이동은 `NEXT_PUBLIC_WEB_URL`·`NEXT_PUBLIC_ADMIN_URL`을 쓰고, 계정 쿠키가 다른 hostname과 공유된다고 가정하거나 복사하지 않는다.
- 인증 실패 후 이동은 각 앱이 소유한다. 공통 SDK가 브라우저 위치를 바꾸지 않는다.
- 불명확한 API 값은 `unknown`으로 받아 검증한다. 동적 `params`/`searchParams`는 Promise로 다룬다.
- React Query Provider는 앱별로 두고 서버 상태를 맡긴다. 서버 모듈 전역에 사용자·세션 상태를 두지 않는다.

## 변경 원칙

- 작업 범위와 성공 조건을 짧게 확인하고, 영향받는 코드만 수정한다. 불확실한 업무 규칙은 `[가정]` 또는 `[확인 필요]`로 표시한다.
- 코드에서 드러나는 동작과 완료 이력을 반복해서 문서화하지 않는다. 외부 계약·권한/제품 정책·운영/복구 절차·장기 결정의 이유가 달라질 때만 관련 문서를 갱신한다. 기능마다 계획 문서나 TODO 항목을 만들지 않는다.
- 버그는 재현 테스트, 복잡한 업무 규칙은 의미 있는 동작 테스트로 확인한다. 단순 변경에는 테스트를 관례적으로 추가하지 않는다.
- 네트워크 실패, 빈 응답, 타입 불일치, 권한 오류 등 실제로 가능한 경계 조건을 검토한다.
- 명세 ID(`SCR-`·`API-`·`ENT-`·`REQ-`)는 한 번 부여하면 바꾸지 않고, 삭제한 항목의 ID를 재사용하지 않는다.
- 환경 변수를 추가하거나 바꾸면 앱별 `.env.example`도 함께 고친다. 값을 코드에 하드코딩하지 않는다.
- 폴더 이동만을 근거로 API URL·DB 스키마·RAG 정책을 변경하지 않는다.

## AGENTS.md 작성 기준

- 쓴다: 소유 경계, 코드만 봐서는 드러나지 않는 불변식(보안·개인정보·권리), 함정, 검증 명령.
- 쓰지 않는다: 기능 설명, 파일·키·컴포넌트 목록, 계획 ID·Phase·PR 번호, 계획 문서 링크, 스펙에 이미 있는 계약. 기능을 추가했다는 이유로 AGENTS.md를 고치지 않는다.

## Git·운영

- `main`에 직접 커밋·푸시하지 않는다. `{type}/{short-description}` 브랜치와 PR을 쓴다. 커밋 접두사는 `feat`, `fix`, `refactor`, `docs`, `chore`, `test` 중 하나다.
- 커밋, 푸시, PR, 배포는 사용자가 승인한 범위에서만 진행한다. 단계별 승인 없이 묶어 실행하는 것은 사용자가 묶어서 요청한 경우에 한한다. 배포는 별도 승인 후 `make deploy-*` 경로를 사용한다.
- worktree에서는 Compose project·포트를 격리한다. 기존 PostgreSQL·Qdrant 볼륨을 삭제하거나 재초기화하지 않는다. `.worktreeinclude`는 Claude Code worktree의 무시 파일 복사용이며 일반 `git worktree add`에는 적용되지 않는다.
- 큰 통합 브랜치의 절차는 `docs/runbooks/integration-branch-workflow.md`를 따른다.

## 검증 경로

- 작업 완료 전 `make verify`를 실행하고 통과시킨다: `make fix`(lint --fix → format) 뒤 `make ci`(ci.yml과 같은 전체 검사). 전제는 uv·pnpm·Docker 데몬·`origin/main`이다. 환경 때문에 돌리지 못한 단계는 생략 사실과 이유를 보고한다. E2E가 필요한 변경은 `make e2e`를 추가한다. 스타일은 도구가 정하므로 글로 된 스타일 규칙을 따로 두지 않는다.
- 검사 설정(tsconfig `strict`, `biome.json` 규칙, Ruff `select`, basedpyright 모드)을 완화하지 않는다.
- 검사 끄기 주석(`// biome-ignore`, `@ts-expect-error`, `@ts-nocheck`, `# noqa`, `# ruff: noqa`, `# type: ignore`, `# pyright: ignore`, `# fmt: off`)을 임의로 추가하지 않는다. 원인을 고친다. 고칠 수 없으면 사용자 승인을 받은 뒤에만 `node tooling/checks/ignore-ratchet.mjs --update --allow-increase=<파일>`로 그 파일의 baseline을 올린다. CI는 늘어난 주석과 줄었는데 낮추지 않은 baseline을 모두 막는다. basedpyright baseline(`--writebaseline`)을 늘리는 것도 같은 승인이 필요하다 — 포맷으로 위치만 옮겨진 항목은 `make fix`가 자동으로 맞춘다(API 변경을 이미 커밋했으면 `node tooling/checks/pyright-baseline.mjs`를 직접 실행한다).
- API Python 린트·import 정렬·포맷은 전체에 강제한다(`alembic/versions` 제외). 일괄 포맷 커밋은 `.git-blame-ignore-revs`에 적고, SHA가 바뀌지 않게 merge commit으로 머지한다.
- 루트 의존성: `pnpm install --frozen-lockfile`. 로컬 환경과 운영 절차: `docs/runbooks/environment-setup.md`, `infra/oracle-vm/README.md`.
