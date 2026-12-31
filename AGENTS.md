# TrueWords Platform 작업 지침

## 시작과 소유권

- 대화·계획·문서는 한국어, 코드 이름·커밋 접두사는 영어, 주석은 한국어로 쓴다.
- 변경 대상 앱의 `AGENTS.md`를 함께 읽고, 명세는 `docs/README.md`에서 찾는다. 오래된 계획의 완료 표시보다 현재 코드·테스트·운영 runbook을 우선한다.
- 사용자 웹은 `apps/web`, 관리자는 `apps/admin`, 업무 규칙·최종 권한 검사는 `apps/api`가 소유한다. 공유 패키지는 `packages/api-client-ts`, `packages/typescript-config`뿐이다. 앱 간 UI·테마·CSS를 공유하지 않는다.
- FastAPI 라우트·Pydantic 모델이 API 원본이다. `contracts/openapi.json`과 생성 SDK는 직접 수정하지 않고 `pnpm contracts:generate`로 함께 다시 만든다. SSE는 별도 이벤트 계약을 따른다.
- 브라우저는 같은 origin의 `/api/backend`로만 API를 호출한다. 계정 쿠키가 다른 hostname과 공유된다고 가정하거나 복사하지 않는다.
- 웹 서버 모듈 전역에 사용자·세션 상태를 두지 않는다.

## 변경 원칙

- 작업 범위와 성공 조건을 짧게 확인하고, 영향받는 코드만 수정한다. 불확실한 업무 규칙은 `[가정]` 또는 `[확인 필요]`로 표시한다.
- 코드에서 드러나는 동작과 완료 이력을 반복해서 문서화하지 않는다. 외부 계약·권한/제품 정책·운영/복구 절차·장기 결정의 이유가 달라질 때만 관련 문서를 갱신한다. 기능마다 계획 문서나 TODO 항목을 만들지 않는다.
- 버그는 재현 테스트, 복잡한 업무 규칙은 의미 있는 동작 테스트로 확인한다. 단순 변경에는 테스트를 관례적으로 추가하지 않는다.
- 명세 ID(`SCR-`·`API-`·`ENT-`·`REQ-`)는 한 번 부여하면 바꾸지 않고, 삭제한 항목의 ID를 재사용하지 않는다.
- 환경 변수를 추가하거나 바꾸면 앱별 `.env.example`도 함께 고친다. `NEXT_PUBLIC_*`는 빌드할 때 박히므로 그 앱의 `Dockerfile` ARG, `infra/oracle-vm/build-args.env`, `.github/workflows/release.yml`의 키 목록, `Makefile`의 `deploy-*` 인자에도 넣어야 운영에 반영된다(`NEXT_PUBLIC_DEMO_ADMIN_EMAIL`만 저장소 Variable `DEMO_ADMIN_EMAIL`에서 온다).

## AGENTS.md 작성 기준

- 관련 파일을 열지 않고도 어길 수 있는 규칙만 쓴다: 소유 경계, 보안·개인정보·권리 불변식, 함정, 짐작할 수 없는 검증 명령.
- 고칠 파일을 열면 코드·주석·테스트로 알 수 있거나 검사 도구가 막는 내용은 쓰지 않는다. 이유를 남겨야 하면 그 코드 옆 주석에 적는다.
- 기능 설명, 파일·키·컴포넌트 목록, 계획 ID·Phase·PR 번호, 계획 문서 링크, 스펙에 이미 있는 계약도 쓰지 않는다. 기능을 추가했다는 이유로 AGENTS.md를 고치지 않는다.

## Git·운영

- `main`에 직접 커밋·푸시하지 않는다. `{type}/{short-description}` 브랜치와 PR을 쓴다. 커밋 접두사는 `feat`, `fix`, `refactor`, `docs`, `chore`, `test` 중 하나다.
- 커밋, 푸시, PR, 배포는 사용자가 승인한 범위에서만 진행한다. 단계별 승인 없이 묶어 실행하는 것은 사용자가 묶어서 요청한 경우에 한한다.
- 배포는 별도 승인 후 GitHub Actions Release(`production` 환경 승인)로 한다. `make deploy-*`는 Actions를 쓸 수 없을 때의 비상 경로다. 절차는 `infra/oracle-vm/README.md`를 따른다.
- 저장소·GHCR 이미지·Actions 로그는 공개다. 비밀 값과 개인정보를 코드·커밋·PR·빌드 인자·로그에 넣지 않는다.
- worktree에서는 Compose project(`-p`, 로컬 기본값은 `backend`)·포트를 격리한다. `make e2e`는 이름과 포트가 고정이라 두 worktree에서 동시에 돌리지 않는다. 기존 PostgreSQL·Qdrant 볼륨을 삭제하거나 재초기화하지 않는다.
- 큰 통합 브랜치의 절차는 `docs/runbooks/integration-branch-workflow.md`를 따른다.
- 일괄 포맷 커밋은 `.git-blame-ignore-revs`에 적고, SHA가 바뀌지 않게 merge commit으로 머지한다.

## 검증 경로

- 작업 완료 전 `make verify`를 실행하고 통과시킨다. 환경 때문에 돌리지 못한 단계는 생략 사실과 이유를 보고한다.
- `make verify`에는 E2E가 없다. 화면이나 API 흐름을 바꾸면 `make e2e`를 추가한다. DB 모델을 바꾸면 Alembic revision도 함께 만든다(CI가 `alembic check`로 막는다).
- 검사 설정(tsconfig `strict`, `biome.json` 규칙, Ruff `select`, basedpyright 모드)을 완화하지 않는다.
- 검사 끄기 주석(`biome-ignore`, `@ts-expect-error`, `# noqa`, `# type: ignore` 등)을 임의로 추가하지 않고 원인을 고친다. 고칠 수 없을 때 끄기 주석이나 basedpyright의 baseline을 늘리는 것, API 하위 호환을 깨는 변경을 `contracts/breaking-allowlist.txt`에 추가하는 것은 사용자 승인을 받은 뒤에만 한다.
