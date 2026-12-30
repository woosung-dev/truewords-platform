# 로컬 환경 설정

모노레포 전환 후 실행 가이드다. 운영 전환은 [별도 runbook](monorepo-migration-and-rollback.md)을 따른다.

## 웹만 개발하기

Node.js 24와 pnpm 12.3.4를 사용한다(`corepack enable` 이면 루트 `packageManager` 필드가 버전을 고른다. pnpm 10+ 는 `package.json` 의 `pnpm.*` 설정을 읽지 않으므로 overrides·allowBuilds 는 `pnpm-workspace.yaml` 에 있다). API용 uv는 이 경로의 필수 조건이 아니다.

```bash
# 저장소 루트
pnpm install --frozen-lockfile
cp apps/web/.env.example apps/web/.env.local
cp apps/admin/.env.example apps/admin/.env.local
pnpm dev
```

`pnpm dev`는 두 웹을 함께 실행한다. 하나만 필요하면 `pnpm dev:web` 또는 `pnpm dev:admin`을 사용한다. 사용자 웹은 3000, 관리자는 3001 포트를 사용한다. 실제 API 기능에는 실행 중인 FastAPI 또는 해당 테스트의 mock이 필요하다.

## API와 로컬 인프라

Python 3.14·uv·Docker Compose가 필요하다.

1. `apps/api/.env.example`을 같은 디렉터리의 `.env`로 복사하고 **개발용 값만** 입력한다.
2. 기존 데이터가 있다면 [Compose project·볼륨 보존](monorepo-migration-and-rollback.md#로컬-compose-볼륨-보존)을 먼저 확인한다.
3. 루트에서 `make infra-up`을 실행한다.
4. `apps/api`에서 아래 의존성·schema·서버 명령을 실행한다.

```bash
cd apps/api
uv sync
uv run alembic upgrade head
uv run uvicorn app.main:app --reload --port 8000
```

API 문서는 http://localhost:8000/docs, 헬스는 http://localhost:8000/health다. 앱의 `.env`는 `apps/api` working directory 기준으로 읽는다. 이전 `backend/.env`를 자동 복제하거나 내용을 로그에 출력하지 않는다.

관리자 계정이 필요하면 개발 DB를 대상으로 `uv run python scripts/create_admin.py`의 안내를 따른다. 예시 이메일/비밀번호가 자동으로 존재한다고 가정하지 않는다. 기존 데모 관리자 게이트를 일반 사용자 권한 모델로 해석하지 않는다.

## 환경변수와 소유자

| 변수 | 소유자·용도 | 로컬 기본/주의 |
|---|---|---|
| `GEMINI_API_KEY` | API, 모델 호출 | 실제 개발용 키 필요. CI는 외부 호출 없는 mock·placeholder |
| `GEMINI_HELIUM_API_KEY` | API, 채팅 답 쓰기 전용 유료 키 | 선택. 넣으면 답만 Helium으로 쓰고 요금이 나온다. Helium이 실패하거나 값을 비우면 `GEMINI_API_KEY`와 기본 모델을 쓴다 |
| `DATABASE_URL` | API, PostgreSQL | `postgresql+asyncpg://…@localhost:5432/truewords`; test worktree는 별도 DB/포트 |
| `QDRANT_URL`, `QDRANT_API_KEY` | API, 검색 저장소 | localhost:6333; 운영 값과 격리 |
| `ADMIN_JWT_SECRET`, `COOKIE_SECURE` | API, 기존 데모 JWT 쿠키 | production은 기본 secret 금지·Secure 필수 |
| `WEB_FRONTEND_URL`, `ADMIN_FRONTEND_URL` | API, 명시적 CORS 허용 origin | http://localhost:3000 / http://localhost:3001 |
| `NEXT_PUBLIC_API_URL` | 두 Next 앱의 API rewrite 목적지 | http://localhost:8000; **build 시 고정** |
| `NEXT_PUBLIC_WEB_URL`, `NEXT_PUBLIC_ADMIN_URL` | 두 Next 앱의 앱 간 이동 | http://localhost:3000 / http://localhost:3001; **build 시 고정** |
| `HOONDOK_GOOGLE_CLIENT_ID`, `HOONDOK_GOOGLE_CLIENT_SECRET` | API, 훈독 구글 로그인 | 둘 다 있어야 켜진다. 하나라도 비면 `/oauth/google/*` 가 404. 비밀 값은 VM `.env`에만 둔다. 운영에서 켜면 `WEB_FRONTEND_URL`이 `https://`여야 한다 |
| `HOONDOK_KAKAO_CLIENT_ID`, `HOONDOK_KAKAO_CLIENT_SECRET` | API, 훈독 카카오 로그인 | 구글과 같은 규칙. 하나라도 비면 `/oauth/kakao/*` 가 404 |

전체 필드의 원본은 `apps/api/app/core/config.py`와 앱별 `.env.example`이다. `NEXT_PUBLIC_*` 값은 비밀이 아니며 사용자에게 노출될 수 있으므로 토큰·비밀번호를 넣지 않는다. 운영 Next 빌드에서는 API 주소가 내부 `http://backend:8080`이 된다.

| API 선택 설정 | 현재 기본 |
|---|---|
| `COLLECTION_NAME` / `CACHE_COLLECTION_NAME` | `malssum_poc_v5` / `semantic_cache` |
| `CACHE_THRESHOLD` / `CACHE_TTL_DAYS` | 0.88 / 7일 |
| `ADMIN_JWT_EXPIRE_MINUTES` | 1440분 |
| `ENVIRONMENT` | `development`; 운영은 `production` |
| `GEMINI_TIER` | `free`; 개별 배치 설정은 기존 API 설정 참조 |

과거 Cloud SQL/Secret Manager/Vercel Preview staging 표는 현재 환경의 설정값이 아니다. 별도 staging 자동 접미사가 존재한다고 가정하지 않으며 격리된 DB·컬렉션을 명시적으로 지정한다.

## 쿠키·프록시 확인

웹과 관리자는 같은 origin 프록시를 통해 API를 호출한다. 쿠키 전송은 `credentials: include`, 변경 요청은 `X-Requested-With: XMLHttpRequest`를 유지한다. 파일 업로드에는 JSON Content-Type을 강제하지 않는다.

localhost의 **포트는 쿠키 격리 경계가 아니다**. 3000/3001에서 쿠키가 같이 보이는 것은 운영의 서로 다른 hostname에서 로그인된다는 증거가 아니다. 독립 host에서는 별도 로그인이 필요할 수 있으며 broad Domain 쿠키나 앱 간·외부 통합 SSO를 임의로 추가하지 않는다. 훈독의 구글 로그인은 통합 SSO가 아니라 서비스 DB(`users`·`user_identities`) 안의 OIDC 클라이언트이며, 로그인 세션은 계속 해당 앱 origin의 `hoondok_token` 쿠키 하나다.

## 구글 로그인 설정 (훈독)

Google Cloud Console의 OAuth 클라이언트(유형: 웹 애플리케이션)를 만들고 아래를 등록한다. 리디렉션 URI는 API가 `{WEB_FRONTEND_URL}/api/backend/hoondok/auth/oauth/google/callback`으로 조립해 보내므로 **API의 `WEB_FRONTEND_URL`과 글자 그대로 같아야** 한다(스킴·호스트·포트·끝 슬래시 없음).

| 항목 | 값 |
|---|---|
| 승인된 리디렉션 URI (운영) | `https://<운영 web 호스트>/api/backend/hoondok/auth/oauth/google/callback` |
| 승인된 리디렉션 URI (로컬) | `http://localhost:3000/api/backend/hoondok/auth/oauth/google/callback` (`WEB_FRONTEND_URL=http://localhost:3000`일 때. 다른 포트·`127.0.0.1`을 쓰면 그 값으로 따로 등록) |
| 동의 화면 범위 | `openid` `email` `profile` — 민감·제한 범위 없음 |
| 환경변수 | `HOONDOK_GOOGLE_CLIENT_ID`, `HOONDOK_GOOGLE_CLIENT_SECRET` (`apps/api/.env.example` 참고) |

- 콜백은 web의 같은 origin 프록시(`/api/backend`)를 지나므로 API 호스트가 아니라 **web 호스트**를 등록한다.
- 동의 화면을 프로덕션으로 게시하는 조건과 운영 전환 절차는 [TODO](../TODO.md)와 [훈독 롤아웃](hoondok-pwa-rollout.md#구글-로그인-전환-기존-가입자)을 따른다.

## 카카오 로그인 설정 (훈독)

카카오디벨로퍼스의 협회 소유 앱 "훈독"(ID 1716143)을 쓴다. 규칙은 위 구글 설정과 같고 다른 점만 적는다.

| 항목 | 값 |
|---|---|
| 리다이렉트 URI | `https://<web 호스트>/api/backend/hoondok/auth/oauth/kakao/callback`. 앱 › 플랫폼 키 › REST API 키에 호스트마다 등록한다 |
| 카카오 로그인 · OpenID Connect | 둘 다 ON |
| 동의항목 | 닉네임 필수, 카카오계정(이메일) 필수. 이메일은 **비즈 앱 전환 뒤에만** 켤 수 있고, 없으면 모든 카카오 로그인이 `email_unverified`로 끝난다 |
| 환경변수 | `HOONDOK_KAKAO_CLIENT_ID`(REST API 키), `HOONDOK_KAKAO_CLIENT_SECRET`("카카오 로그인" 클라이언트 시크릿) |

- 회원번호는 앱 단위다. 앱을 바꾸면 같은 사람도 새 사용자가 되므로 앱을 옮기지 않는다. REST API 키 재발급은 괜찮다.

## DB 마이그레이션

```bash
cd apps/api
uv run alembic heads
uv run alembic current
```

폴더·import 이동만으로 새 revision을 만들거나 DB schema를 재생성하지 않는다. 실제 모델 변경은 별도 승인·마이그레이션 계획을 가진다. `alembic downgrade`·볼륨 삭제·운영 복원은 구조 이전의 검증 명령이 아니다.

## 검증

루트 `make ci`와 `node tooling/checks/docs-links.mjs`를 실행한다. 전체 pytest는 `apps/api`에서 `GEMINI_API_KEY=test-key-for-ci EMBED_BATCH_SLEEP=0.001 uv run --frozen pytest`로 검증한다. 실제 통과 결과는 PR 본문에 기록하며 과거 개수와 구분한다.
