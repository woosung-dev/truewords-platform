# TrueWords Platform

대화·문서·주석은 한국어로 쓴다. 코드 이름과 커밋 접두사는 영어로 쓴다.

## 구조

| 경로                     | 맡은 일                                      |
| ------------------------ | -------------------------------------------- |
| `apps/web`               | 사용자 웹(훈독). Next.js                     |
| `apps/admin`             | 관리자 웹. Next.js                           |
| `apps/api`               | FastAPI. 업무 규칙과 최종 권한 검사          |
| `packages/api-client-ts` | API 계약에서 생성한 TypeScript SDK           |
| `contracts`              | 생성된 OpenAPI, SSE 예시                     |
| `infra/oracle-vm`        | 운영 배포·복구                               |
| `docs`                   | 명세·결정·운영 절차. 색인은 `docs/README.md` |

- 앱 폴더에서 일할 때는 그 폴더의 `AGENTS.md`도 따른다.
- 앱끼리 코드·UI·테마·CSS를 공유하지 않는다. 공유 패키지는 `packages/api-client-ts`와 `packages/typescript-config`뿐이다.
- API 계약은 FastAPI 라우트·Pydantic 모델 → `contracts/openapi.json` → SDK 순서로 생성한다. 생성된 파일을 직접 고치지 않는다. SSE는 OpenAPI가 아니라 별도 이벤트 계약을 따른다.
- 브라우저는 같은 origin의 `/api/backend`로만 API를 호출한다. 계정 쿠키를 다른 hostname과 공유하거나 복사하지 않는다.
- 웹 서버 모듈의 전역 변수에 사용자·세션 상태를 두지 않는다.
- 문서가 코드와 다르면 현재 코드와 테스트를 따른다.

## 명령

| 언제                          | 명령                                                                     |
| ----------------------------- | ------------------------------------------------------------------------ |
| 작업을 끝내기 전              | `make verify`                                                            |
| 화면이나 API 흐름을 바꿨을 때 | `make e2e`                                                               |
| API 라우트·모델을 바꿨을 때   | `pnpm contracts:generate`                                                |
| 웹 테스트 파일 하나           | `pnpm --filter @truewords/web test <파일>` (관리자는 `@truewords/admin`) |
| API 테스트 파일 하나          | `pnpm --filter @truewords/api test <파일>`                               |

- 돌리지 못한 검사는 생략한 사실과 이유를 보고한다.
- `make e2e`는 Compose 이름과 포트가 고정이다. 두 worktree에서 동시에 돌리지 않는다.

## 사용자 승인이 필요한 일

- 커밋, 푸시, PR, 배포. 하나를 승인받았다고 다음 단계까지 진행하지 않는다. 묶어서 요청받은 경우만 묶어서 한다.
- 검사 끄기 주석이나 basedpyright의 baseline 늘리기.
- API 하위 호환을 깨는 변경을 `contracts/breaking-allowlist.txt`에 추가하기.

## 작업 규칙

- 요청에 필요한 코드만 고친다. 확실하지 않은 업무 규칙은 `[가정]`이나 `[확인 필요]`로 표시한다.
- 버그는 재현 테스트로, 복잡한 업무 규칙은 동작 테스트로 확인한다. 단순한 변경에 관례로 테스트를 더하지 않는다.
- 검사 오류는 원인을 고친다. 검사 설정(tsconfig, Biome, Ruff, basedpyright)을 완화하거나 `biome-ignore`, `@ts-expect-error`, `# noqa`, `# type: ignore` 같은 주석으로 덮지 않는다.
- DB 모델을 바꾸면 Alembic revision도 만든다.
- 환경 변수를 추가하면 그 앱의 `.env.example`에 적는다. `NEXT_PUBLIC_*`는 빌드할 때 값이 박히므로 그 앱의 `Dockerfile` ARG, `infra/oracle-vm/build-args.env`, `.github/workflows/release.yml`, `Makefile`의 `deploy-*`에도 넣는다.
- 명세 ID(`SCR-`·`API-`·`ENT-`·`REQ-`)는 바꾸거나 다시 쓰지 않는다.
- 문서는 외부 계약, 권한·제품 정책, 운영 절차, 오래 갈 결정이 바뀔 때만 고친다. 기능마다 계획 문서나 TODO를 만들지 않는다.

## Git·운영

- `main`에 직접 커밋·푸시하지 않는다. `{type}/{short-description}` 브랜치와 PR을 쓴다. type과 커밋 접두사는 `feat`, `fix`, `refactor`, `docs`, `chore`, `test`다.
- 여러 PR로 나눌 큰 작업은 `docs/runbooks/integration-branch-workflow.md`를 따른다.
- 일괄 포맷 커밋은 `.git-blame-ignore-revs`에 적고 merge commit으로 머지한다.
- 배포는 GitHub Actions Release로 한다. `make deploy-*`는 Actions를 쓸 수 없을 때만 쓴다. 절차는 `infra/oracle-vm/README.md`에 있다.
- 저장소, GHCR 이미지, Actions 로그는 공개다. 비밀 값과 개인정보를 코드·커밋·PR·빌드 인자·로그에 넣지 않는다.
- worktree에서는 Compose project 이름(`-p`)과 포트를 따로 쓴다. PostgreSQL·Qdrant 볼륨을 지우거나 초기화하지 않는다.

## AGENTS.md를 고칠 때

- 관련 파일을 열지 않고도 어길 수 있는 규칙만 쓴다. 코드·주석·테스트로 알 수 있거나 검사 도구가 막는 내용은 쓰지 않는다.
- 지금 지킬 규칙을 현재형으로 쓴다. 지난 일, 날짜, 계획 ID, PR 번호는 쓰지 않는다. 기록은 git에, 이유는 코드 주석이나 `docs/adr`에 남긴다.
