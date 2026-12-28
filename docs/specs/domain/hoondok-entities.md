# 훈독 도메인 명세 — `users` · `daily_readings` · `mission_logs` · `jeongseong_periods`

> 추가일: 2026-09-16 (S4, [PLAN-HD-001](../../plans/active/2026-09-17-hoondok-mvp.md) §2)
> 관련 API: [훈독 API 명세](../api/hoondok-api.md)
> 소유: `apps/api/app/modules/hoondok/`(daily_readings·mission_logs·jeongseong_periods), `apps/api/app/modules/identity/`(users). PostgreSQL, alembic additive-only(계획 §3)

---

## 공통 규칙

- PK 는 `uuid`(`uuid4`), 타임스탬프 컬럼은 **aware UTC**(`timestamptz`, 생성은 `app/core/common/clock.py` 의 `utcnow()`)이다. naive 값은 DB 바인딩에서 거부된다.
- "오늘"·"날짜" 컬럼(`date`)은 **KST(`Asia/Seoul`) 기준**으로 서버가 계산한다(결정 9). 클라이언트 시간을 신뢰하지 않는다.
- 상태값은 Postgres ENUM 이 아니라 `varchar` + 애플리케이션 검증이다.
- 기존 테이블(`admin_users`, `research_sessions` 등)과 FK 를 맺지 않는다. 훈독 계정은 `AdminUser` 와 완전히 분리한다(`REQ-PWA-008`).
- `[가정]` 라벨이 있는 필드는 Phase 2 구현 시 확정한다.
- **가정예배·설교·가족·친구 화면(`SCR-PWA-010`~`013`·`016`)에는 대응하는 엔티티가 없다.** 프리뷰 프로토타입 코드는 삭제했고 필요하면 git 이력에서 복원한다. 실데이터 도입은 `DEC-PWA-020`·`DEC-PWA-021` 이 정해진 뒤다.

---

## ENT-HD-001 `users` — 일반 사용자 (Phase 2)

| 필드 | 타입 | 제약 | 설명 |
|---|---|---|---|
| `id` | uuid | PK | |
| `email` | varchar(255) | unique, not null | 연락·표시용 주소. 소문자 정규화 후 저장. **계정 키가 아니다**(ENT-HD-022) |
| `password_hash` | varchar(255) | null | bcrypt (`admin/auth.py` 유틸 재사용). NULL = 비밀번호 로그인 수단 없음(구글 전용 계정, 구글을 연결해 비밀번호를 지운 계정, 탈퇴 계정) |
| `display_name` | varchar(64) | not null | 홈 인사에 쓰는 이름. 실명 강제 없음 |
| `timezone` | varchar(64) | not null, default `Asia/Seoul` | **예약 컬럼.** 베타는 KST 고정이며 읽지 않는다 |
| `consented_at` | datetime | null | 약관·처리방침 동의 시각. 문구 확정 전(`DEC-PWA-001` `[확인 필요]`)에는 NULL |
| `consent_version` | varchar(32) | null | 동의한 문구 버전. 예약 컬럼 — 문구 확정 전에는 API 가 받지 않는다 |
| `created_at` | datetime | not null | |
| `deleted_at` | datetime | null | 소프트 삭제. 값이 있으면 로그인·`me` 모두 401. [API-HD-011](../api/hoondok-api.md) `DELETE /hoondok/auth/me` 가 기록하며 `email` 을 `deleted:{id}` 로 익명화해 같은 주소로 재가입할 수 있다(2026-09-19 W0-B). 물리 삭제 주기는 비범위 `[가정: 30일]` |
| `email_verified_at` | datetime | null | 권위 있는 제공자(구글)가 이 `email` 의 소유를 확인한 시각. 제공자가 확인한 이메일이 계정 `email` 과 같을 때만 기록한다. 이메일·비밀번호로 가입한 기존 계정은 NULL(미검증) |
| `email_verified_by` | varchar(255) | null | 확인한 제공자의 issuer |
| `session_version` | integer | not null, default 0 | 로그인 수단이 바뀔 때(연결·해제) 올린다. 세션 토큰의 `sv` 와 다르면 미인증 — 다른 기기·옛 토큰을 끊는다 |

- 인증: 별도 HttpOnly 쿠키 `hoondok_token`, JWT `aud="hoondok"`, 만료 7일(`HOONDOK_JWT_EXPIRE_MINUTES`). `admin_token` 을 읽지 않는다.
- 이메일은 `strip().lower()` 후 저장·조회한다. 비밀번호는 bcrypt(`admin/auth.py hash_password`).
- 비밀번호 재설정은 베타 기간 운영자 수동(결정 4). 메일 인프라는 없다.
- 새 계정은 구글 로그인으로만 만들어진다(이메일·비밀번호 가입 종료, [API-HD-002](../api/hoondok-api.md)). 비밀번호 계정이 구글을 연결하면 `password_hash` 는 NULL 이 되고 `session_version` 이 오른다.
- 탈퇴([API-HD-011](../api/hoondok-api.md))는 `user_identities` 행을 하드 삭제하고 `password_hash` 를 NULL 로 바꾼다. 같은 구글 계정으로 다시 가입할 수 있다.

---

## ENT-HD-022 `user_identities` — 로그인 수단

계정(`users`)과 로그인 수단을 분리한다. 한 계정이 여러 수단을 가질 수 있도록 제공자 계정을 이 테이블에 둔다. 비밀번호는 행이 아니라 `users.password_hash` 로 표현한다.

| 필드 | 타입 | 제약 | 설명 |
|---|---|---|---|
| `id` | uuid | PK | |
| `user_id` | uuid | FK `users.id` ON DELETE CASCADE, not null | |
| `provider` | varchar(32) | not null | `google` 등. ENUM 이 아니라 varchar + 앱 검증 |
| `issuer` | varchar(255) | not null | 저장용으로 정규화한 OIDC issuer |
| `subject_scope` | varchar(255) | not null, default `''` | `sub` 가 앱 단위로 발급되는 제공자(카카오 등)만 앱 식별자를 채운다. 구글은 `''` |
| `subject` | varchar(255) | not null | 제공자가 준 `sub` |
| `client_id` | varchar(255) | not null | 로그인 때 쓴 OAuth client id |
| `email` | varchar(255) | null | 제공자가 준 이메일(소문자). 표시·참고용 힌트 |
| `email_verified` | boolean | null | 제공자가 준 값 |
| `created_at` | datetime | not null | 연결 시각 |
| `last_login_at` | datetime | null | |

| 제약 | 의미 |
|---|---|
| unique `uq_user_identities_subject` (`issuer`, `subject_scope`, `subject`) | 같은 제공자 계정은 한 훈독 계정에만 연결된다 |
| unique `uq_user_identities_user_issuer` (`user_id`, `issuer`, `subject_scope`) | 한 계정에 같은 제공자(같은 앱 범위)는 하나만 연결된다 |

- **불변식: 계정 키는 `(issuer, subject_scope, subject)` 이고 이메일은 키가 아니다.** 이메일이 같다는 이유로 계정을 찾아 로그인시키거나 연결·병합하지 않는다. 같은 이메일의 기존 계정이 있으면 새 계정을 만들지 않는다(사전 가입으로 남의 계정을 가로채는 것을 막는다). 연결은 로그인된 세션에서 시작한 흐름에서만 한다.
- `subject_scope` 는 `sub` 가 앱 단위인 제공자를 위해 키에 넣은 열이다. 같은 사람이 다른 앱에서는 다른 `sub` 를 받는다.
- 삭제된 계정을 가리키는 낡은 행은 같은 신원의 다음 로그인 때 지우고 새 신원으로 처리한다.

---

## ENT-HD-002 `daily_readings` — 오늘 말씀 편성 (Phase 1)

| 필드 | 타입 | 제약 | 설명 |
|---|---|---|---|
| `id` | uuid | PK | |
| `reading_date` | date | unique, not null, index | 편성일(KST). 하루 1건 |
| `title` | varchar(200) | not null | 카드 제목 |
| `body` | text | not null | 말씀 본문. 저작물 원문 발췌 |
| `speaker` | varchar(64) | not null | 화자 (AC-016-01 ①) |
| `spoken_on` | varchar(32) | null | 원문 날짜 표기. 정확한 날짜가 없어 문자열 (AC-016-01 ②) |
| `work_title` | varchar(200) | not null | 저작물 (AC-016-01 ③) |
| `edition` | varchar(120) | null | 판본 (AC-016-01 ④) |
| `authority_grade` | varchar(8) | not null | 공식성 등급 `O1`~`O5`, `R`(권리 확인 중) (AC-016-01 ⑤, `DES-PWA-003` §2.3) |
| `review_status` | varchar(16) | not null, default `unverified` | 검수 상태 `reviewed` · `unverified` · `withdrawn` (AC-016-01 ⑥). `withdrawn` 은 화면에 본문을 내지 않는다(AC-016-04) |
| `source_note` | varchar(500) | null | 운영자 수기 출처 메모(페이지·출전 등) |
| `chunk_id` | varchar(128) | null | Qdrant point id. **DB FK 아님.** 원문 열기 연결용. Phase 1 화면은 쓰지 않고, 편성 후보 검색([API-HD-012](../api/hoondok-api.md))으로 채운 편성은 여기에 출처 청크를 남긴다 |
| `estimated_minutes` | smallint | not null, default 3 | 예상 읽기 시간 (AC-016-01) |
| `created_at` | datetime | not null | |
| `updated_at` | datetime | not null | |

- 편성 주체는 운영자 1명, N일분 수기 입력(결정 5). Phase 1 은 시드 스크립트로만 채운다. **2026-09-19 확정(Phase 3 A):** 편성자가 비개발자라 운영 입력 수단은 `apps/admin` 편성 화면 + [API-HD-006~008](../api/hoondok-api.md)(`/admin/hoondok/daily-readings`)이다. CSV 안은 폐기, 시드는 로컬·E2E 한정. 삭제 대신 `review_status=withdrawn` 으로 철회한다. **2026-12-02:** 관리자 편성 화면과 API-HD-006~008·012를 제거했다. 운영 입력 수단은 없고, 테이블은 `/read`·연속일 skip·푸시 대상이 대체될 때까지 읽기 전용으로 남는다 `[확인 필요]`.
- `featured_malssum.json` 20건은 로컬·E2E 시드에만 쓰고 `review_status=unverified`, `source_note` 에 시드 출처를 남긴다(결정 6).
- 화면 표시: `speaker · work_title · edition · authority_grade` 가 출처 줄, `review_status` 는 사용자 웹에 배지로 그리지 않는다(2026-12-13, 미확인 상태 배지 제거). 관리자 화면은 별도.

---

## ENT-HD-003 `mission_logs` — 미션 완료 기록 (Phase 2)

| 필드 | 타입 | 제약 | 설명 |
|---|---|---|---|
| `id` | uuid | PK | |
| `user_id` | uuid | FK `users.id`, not null, index | |
| `mission_date` | date | not null | 완료 판정일(KST) |
| `kind` | varchar(16) | not null | `read`(훈독하기) · `pray`(기도하기) · `study`(말씀 읽기) · `meditate`(네 단계 훈독, ENT-HD-029) |
| `completed_at` | datetime | not null | 실제 완료 시각(UTC) |
| — | — | unique(`user_id`, `mission_date`, `kind`) | 하루 1회 (AC-016-02) |
| — | — | index(`mission_date`, `kind`) `ix_mission_logs_date_kind` | 하루 완료자 수 집계 (API-HD-029, PLAN-HD-009) |

- 연속일·최대 연속일·누적일은 저장하지 않고 `mission_logs` 의 별이 켜진 날에서 계산한다(API-HD-004, `hoondok/streak.py`). 별 조건은 `practice/stars.py` `star_condition()` 하나다 — `meditate`·`study` 는 언제나, `read` 는 `mission_date` 가 ENT-HD-040 `star_meditate_only` 전환일 이하일 때만(2026-12-17). 계산 기준은 KST 05시(서비스 하루 시작), "쉬어가기" 면제는 비범위.
- 비로그인 상태의 체크는 클라이언트(localStorage, KST 날짜 키)에만 두고, 로그인 후 소급 기록한다(AC-016-02). API 가 날짜를 받지 않으므로 소급은 **당일만** 가능하다.
- `user_id` 는 같은 Phase 에서 만든 `users.id` FK 다(기존 테이블과의 FK 금지 규칙과 충돌하지 않는다).
- 계정 삭제([API-HD-011](../api/hoondok-api.md))는 본인 행을 하드 삭제한다.

---

## ENT-HD-004 `jeongseong_periods` — 정성 기간 (W0-B)

| 필드 | 타입 | 제약 | 설명 |
|---|---|---|---|
| `id` | uuid | PK | |
| `user_id` | uuid | FK `users.id`, not null, index `ix_jeongseong_periods_user_id` | |
| `topic` | varchar(40) | not null | 정성 주제. 앞뒤 공백 제거 후 1~40자 |
| `resolution` | varchar(50) | null | 나의 각오(선택). 앞뒤 공백 제거, 빈 값은 NULL. 본인 응답에만 담는다 — 모임·가족·관리자 응답에 넣지 않는다. 처리방침 항목은 `DEC-PWA-001` 확정 때 함께 적는다 `[확인 필요]` |
| `duration_days` | int | not null | `1`~`365`(2026-12-17 전에는 `7`·`21`·`40`). 앱 검증(`Field(ge, le)`)만, DB CHECK 없음 |
| `started_on` | date | not null | 시작일(KST). 생성 시 오늘 ~ 오늘+30 |
| `reminder_time` | time | null | **사용 중단(2026-09-28)** — 웹은 더 보내지도 보여 주지도 않는다. 정성 기간 알림은 ENT-HD-008 `read_time` 의 훈독하기 알림에 통합됐다(PLAN-HD-006 §2-12). 컬럼 삭제는 별도 2단계 |
| `status` | varchar(16) | not null, server_default `active` | `active` · `completed` · `abandoned`. PG ENUM 아님 |
| `ended_at` | datetime | null | `completed`·`abandoned` 로 바뀐 시각(UTC) |
| `created_at` | datetime | not null | |
| `updated_at` | datetime | not null | 상태 전이 때 갱신 |
| `official_id` | uuid | FK `official_jeongseongs.id`, null, index `ix_jeongseong_periods_official_id` | 공식 정성 참여 행(ENT-HD-038). null 이면 개인 정성 |
| — | — | **부분 unique** `uq_jeongseong_periods_user_active` on (`user_id`) `WHERE status = 'active' AND official_id IS NULL` | 사용자당 진행 중 개인 정성 1건. `completed`·`abandoned` 행은 여러 건 남는다 |
| — | — | **부분 unique** `uq_jeongseong_periods_user_official_active` on (`user_id`) `WHERE status = 'active' AND official_id IS NOT NULL` | 사용자당 진행 중 공식 정성 1건 |

- **진행률은 저장하지 않는다.** `end_on = started_on + (duration_days - 1)`, `done_days`·`missed_days`·`remaining_days`·`percent`·`state(upcoming·active·completed)` 는 `mission_logs` 의 `read` 완료일에서 매번 계산한다(`hoondok/jeongseong.py`). `missed_days` 는 어제까지만 센다 — 오늘은 밀린 날이 아니다.
- 상태 전이: `active → completed` 는 `end_on < today` 인 상태로 `GET/POST/DELETE /hoondok/me/jeongseong` 이 읽는 시점에 기록한다(배치 없음). `active → abandoned` 는 DELETE. 두 전이 모두 `ended_at`·`updated_at` 을 채운다. 되돌리기는 없다. 가장 최근에 끝난 행(`ended_at` 순)이 `completed` 면 `end_on` 뒤 7일 동안 GET `last_ended`(마무리 카드)로 읽히고, `abandoned` 면 아무것도 읽히지 않는다.
- **2026-12-17 확정 · 구현(미머지)(`DEC-PWA-037`·`038`):** 공식 정성 1개 + 개인 정성 1개를 동시에 둔다 — 부분 unique 를 종류별(공식·개인)로 나누고 `official_id` 를 더했다(alembic `zx4a5b6c7d8e`). 공식 참여 행은 `topic`·`started_on`·`duration_days` 를 공식 정성 값으로 복사하고(이름을 바꾸면 `topic` 도 맞춘다), 일차는 공식 시작일 기준이다. 참여일(`joined_on`)은 저장하지 않고 `max(started_on, created_at 의 KST 날짜)` 로 계산한다. 공식 끝날이 지나면 읽는 시점에 `completed` 로 바꾼다. API-HD-009 의 `period`·`last_ended` 와 DELETE 는 개인 행만 다룬다. 기간은 7·21·40 + 직접 정하기(1~365일, 2026-12-17 구현(미머지)). 진행 중 정성 주제는 책갈피 고르기에만 쓴다.
- 부분 unique 는 SQLModel `__table_args__` 의 `Index(..., unique=True, postgresql_where=..., sqlite_where=...)` 로 선언해 aiosqlite 테스트에서도 같은 제약을 재현한다. 동시 생성 경쟁은 IntegrityError → 409.
- 계정 삭제([API-HD-011](../api/hoondok-api.md))는 본인 행을 하드 삭제한다.

---

## 결정 기록

| 날짜 | 결정 | 상태 |
|---|---|---|
| 2026-09-16 | 3테이블로 축소. 정성·챌린지·관계·설교 도메인은 비범위 | 확정 · 계획 §1-8 |
| 2026-09-16 | KST 고정, `users.timezone` 예약만 | 확정 · 계획 §1-9 |
| 2026-09-16 | `chunk_id` 는 FK 아님, 상태값은 varchar | 확정 · 계획 §3 |
| 2026-09-20 | `chunk_id` 가 실제로 쓰이기 시작한다 — 편성 후보 검색(API-HD-012)으로 채운 편성이 출처 청크 id 를 남긴다. 컬럼 변경 없음 | 확정 · PLAN-HD-003 |
| 2026-09-16 | `users` 확정(alembic `i1e2f3a4b5c6`). `consent_version`·`deleted_at` 은 예약 컬럼 | 확정 · Phase 2 sub-PR A |
| 2026-09-16 | `mission_logs` 확정(alembic `j3f4a5b6c7d8`). 연속일은 `read` 기준 계산, 소급은 당일만 | 확정 · Phase 2 sub-PR B |
| 2026-09-19 | `jeongseong_periods` 확정(alembic `k5a6b7c8d9e0`). 사용자당 active 1건은 부분 unique, 상태 varchar, 진행률 미저장. `users.deleted_at` 은 API-HD-011 이 기록하고 이메일을 `deleted:{id}` 로 익명화 | 확정 · PLAN-HD-002 W0-B |
| 2026-09-22 | `notification_preferences`·`push_subscriptions` 신설(alembic `m7c8d9e0f1a2`). 설정은 행 없으면 기본값·PUT 전체 교체, 구독은 `endpoint` unique + 소유 이전, 발송 상태(`last_sent_on`·`failed_count`)는 구독 행에 둔다 | 확정 · PLAN-HD-006 sub-PR A |
| 2026-09-28 | `notification_preferences` 의 알림 문구 수준 컬럼 삭제(alembic `u6f7a8b9c0d1`) — 오버 스펙, 알림 문구는 중립 문구 하나 | 확정 · PLAN-HD-006 §8 |
| 2026-09-29 | `jeongseong_periods.resolution` varchar(50) nullable 추가(alembic `w8b9c0d1e2f3`) — 나의 각오. 본인 응답에만, 수정 없음 | 확정(사용자 승인) |
| 2026-09-23 | 모임 5테이블 신설(ENT-HD-013~017, alembic `r3c4d5e6f7a8`). 공동 정성은 개인 정성을 확장하지 않고 `shared_jeongseongs`(group_id NULL = 공식)로 분리 | 확정 · PLAN-HD-010 트랙 A |
| 2026-09-29 | 형광펜을 단락 단위에서 구절(글자 범위) 단위로 옮긴다 — `passage_highlights` 신설(ENT-HD-021, alembic `v7a8b9c0d1e2`). `passage_marks` 는 북마크만 쓰고 예전 `highlight` 행은 옮기거나 지우지 않는다 | 확정 · API-HD-053 |
| 2026-11-04 | 모임 5테이블 drop(ENT-HD-013~017, alembic `zb2c3d4e5f6a`). 공식 정성도 모임 상세에만 보였으므로 함께 지운다 | 확정 · DEC-PWA-027 |
| 2026-11-13 | 로그인 수단 분리 — `user_identities`(ENT-HD-022) 신설, `users.password_hash` nullable, `email_verified_at`·`email_verified_by`·`session_version` 추가(alembic `f7a8b9c0d1e2`). 계정 키는 `(issuer, subject_scope, subject)`, 이메일은 키가 아니다 | 확정 · DEC-PWA-028 |
| 2026-12-11 | ENT-HD-010 `level` 3 추가(절·소제목·Ⅰ.). 컬럼·제약 변경 없음(int + 앱 검증). 평화경 날짜 없는 말씀("14. 천국을 여는 문 참가정") 추출 | 확정 |
| 2026-12-12 | 공지 게시판 — `hoondok_notice_categories`(ENT-HD-023)·`hoondok_notices`(ENT-HD-024) 신설(alembic `zh8c9d0e1f2a`). 분류는 관리자가 만든다 | 확정 · API-HD-078~082 |
| 2026-12-14 | 7일 정성 1a 테이블 `reading_paths`·`reading_path_steps`·`path_runs`·`path_step_completions`(alembic `e6f7a8b9c0d1`, ENT 번호 없음)은 기능 제거로 더 쓰지 않는다. 모델은 drop 마이그레이션까지만 남기고, 다음 배포에서 테이블을 drop 한다(컬럼·데이터 삭제 2단계 규칙) | 확정(소유자 결정) |
| 2026-12-17 | 훈독 UX 결정(`DEC-PWA-032`~`041`) 반영. ENT-HD-038 공식 정성 신설(확정 · 미구현, 테이블·컬럼 이름 `[가정]`). 바뀔 기존 엔티티: ENT-HD-004 사람당 진행 중 1건 → 공식·개인 종류별 1건, 공식 정성 연결 컬럼, `duration_days` 7·21·40 + 직접 정하기 1~365일 `[가정]`. ENT-HD-020 `card_receipts` 하루 단위 → 주 단위(일요일 시작), 기존 기록 이관 `[확인 필요]`. ENT-HD-030 정성 맺기는 `SCR-PWA-031·032` 대체 예정과 함께 바뀐다 | 확정 · 미구현 |
| 2026-12-17 | 이번 주 책갈피 — `hoondok_weekly_bookmarks`(ENT-HD-039) 신설(alembic `zv2e3f4a5b6c`). ENT-HD-020 은 주 단위로 바꾸지 않고 그대로 두며, 기존 받은 기록은 사용자·주별 첫 카드를 `legacy` 로 옮긴다(지난 주는 꽂힌 것으로) | 확정 · 구현(미머지) |
| 2026-12-17 | 규칙 전환일 — `hoondok_rule_cutovers`(ENT-HD-040) 신설(alembic `zw3f4a5b6c7d`). 별 기준을 새김+기도로 마친 네 단계 훈독(`meditate`)만으로 바꾸고, 마이그레이션 실행일까지의 `read`·`study` 기록은 계속 센다. `mission_logs` 는 바꾸지 않는다 | 확정 · 구현(미머지) |
| 2026-12-17 | 정성 모델 정리(`DEC-PWA-037`). ENT-HD-004 `duration_days` 앱 검증을 `1`~`365` 로 넓힌다(DB 변경·마이그레이션 없음). ENT-HD-030 `card_id`·`way` 는 새 웹이 쓰지 않는다(`way` 는 늘 `keep`) — 컬럼·데이터는 남기고 다음 배포에서 정리 후보 | 확정 · 구현(미머지) |
| 2026-12-17 | 공식 정성 — `official_jeongseongs`(ENT-HD-038) 신설, ENT-HD-004 `official_id` 추가와 부분 unique 를 개인·공식 둘로 나눔, `hoondok_ai_daily_schedule.topic`(varchar 20, null, 책갈피 주제 태그 하나 — QD) 추가(alembic `zx4a5b6c7d8e`, down `zw3f4a5b6c7d`). downgrade 는 진행 중 공식 참여 행을 `abandoned` 로 돌린 뒤 지운다 | 확정 · 구현(미머지) |
| 2026-12-20 | ENT-HD-033 `hoondok_notes` 에 `kind = 'meditate'`(AI 요약 묵상 질문의 답)와 nullable `summary_id`·`question_index`·`question`·`volume`·`section_position`, 부분 unique `(user_id, summary_id, question_index) WHERE kind = 'meditate'` 추가(alembic `a8eea67ed7d3`, down `94e1c87d53b2`). downgrade 는 meditate 행을 지운다 | 확정 · 구현(미머지) |
| 2026-12-20 | 서고 분류 — `hoondok_library_categories`(ENT-HD-041)·`hoondok_library_category_series`(ENT-HD-042) 신설(alembic `24bbf2a954e9`). 분류는 관리자가 만들고 처음에는 비어 있다(시드 없음) | 확정 · 구현(미머지) · API-HD-148~151 |
| 2026-12-26 | 낭독 제외 항목 — `hoondok_voice_skip_items`(ENT-HD-043)·`hoondok_voice_skip_volumes`(ENT-HD-044) 신설(alembic `d8f3b61c2a95`, down `c5e8a1d37f42`). 항목 8개를 시드하고 책별 설정은 비어 있다(모두 읽음) | 확정 · 구현(미머지) · API-HD-157~164 |

---

## ENT-HD-005 `content_rights` — 신규 말씀 기능 권리 원장

`volume` unique를 저작물 키로 사용한다. 승인된 메타데이터 조사에서 664개 volume 간 book_series 충돌이 없었다.
`work_title`, `source_keys`, `book_series`, `authority_grade`, `note`, 생성·갱신 시각을 기록한다.
`status`는 varchar이며 `pending`(기본)·`allowed`·`withdrawn`이다. 삭제 대신 철회한다.
`scope_search`, `scope_full_text`, `scope_jeongseong`은 서로 독립적인 bool이며 기본 false다.
각 신규 기능은 allowed와 해당 scope를 모두 만족해야 본문을 반환한다. 기존 AI/오늘 편성의 전면 전환은 후속이다.
`chunk_count`(nullable int, PLAN-HD-007)는 그 권의 Qdrant 청크 수이며 시드 스크립트가 채운다.
미집계와 0을 구분해야 해서 nullable이고, 권리 입력 스키마에는 없어 admin 개별 저장이 값을 덮지 않는다.

## ENT-HD-006 `jeongseong_readings` — 날짜별 정성 추출 말씀

`period_id` FK, `reading_date`, `volume`, `chunk_id`, 본문·제목·출처 메타데이터를 저장한다.
`(period_id, reading_date)` unique로 같은 날 동시 조회도 한 건만 확정한다. 같은 기간에 사용한 chunk_id는 다음 후보에서 제외한다.
미래 시작일에는 생성하지 않으며 후보가 없으면 행을 만들지 않는다. 이미 저장한 말씀도 권리 철회 후 반환하지 않는다.
기간은 ENT-HD-004의 달력 기준을 그대로 사용한다. 결석 시 기간 연장이나 day_index 기반 진도를 추가하지 않는다.
계정 삭제 시 해당 사용자의 기간에 속한 말씀을 함께 삭제한다.

## ENT-HD-007 `client_error_events` — 최소 오류 수집

오류 종류(`sw_register`, `install_prompt`, `unhandled`, `api_5xx`), 고정 안전 문구, 정규화된 경로,
발생 시각과 선택적인 사용자 연결을 기록한다. 원본 예외 메시지·질문·메모·검색어·토큰은 기록하지 않는다.
보고 요청 실패를 다시 수집하지 않으며 사용자 삭제 시 연결된 기록을 삭제한다. 90일이 지난 행은 새 오류를 저장할 때 함께 지운다. 관리자 조회 화면은 만들지 않는다.

## ENT-HD-008 `notification_preferences` — 사용자별 알림 설정 (PLAN-HD-006)

`user_id`가 PK이자 users FK인 1:1 테이블이다. 행이 없으면 기본값(`read_enabled=false`, `read_time='06:00'`)으로
취급하며 조회만으로 행을 만들지 않는다.
`read_time`은 time 컬럼이고 계약에서는 항상 `HH:MM` 문자열이다. 발송 기준 시간대는 KST 고정이라 사용자별 오프셋을 저장하지 않는다.
알림 종류는 "훈독하기" 1종뿐이라 종류별 테이블을 만들지 않는다.

## ENT-HD-009 `push_subscriptions` — 브라우저 푸시 구독 (PLAN-HD-006)

`endpoint`는 브라우저가 발급한 전역 식별자라 unique다. 한 사용자가 기기마다 여러 행을 가질 수 있고,
같은 기기를 다른 계정이 다시 구독하면 행을 늘리지 않고 `user_id`를 옮긴다.
`p256dh`·`auth`는 암호화 키이며 `user_agent`는 장애 분류용으로 200자까지만 저장한다.
`last_sent_on`(KST 날짜)과 `failed_count`는 발송기가 갱신한다 — 하루 1회 발송 판정과 만료 구독 정리의 근거다.
구독 성공·실패 이력이나 발송 로그 테이블은 두지 않는다.
계정 삭제 시 두 테이블의 행을 함께 하드 삭제한다(API-HD-011 purger).

이 테이블들은 모두 additive-only migration으로 추가하며 PostgreSQL ENUM이나 기존 컬럼 파괴적 변경을 도입하지 않는다.


## ENT-HD-010 `volume_sections` — 권 안의 장 목차 (PLAN-HD-007)

`volume`(Qdrant payload 원문 그대로) · `position`(권 안의 표시 순서) · `level`(1 편·장, 2 장·절·설교, 3 절·소제목·Ⅰ.) ·
`title` · `start_chunk_index` · `end_chunk_index` · `spoken_on` · `place` · `origin` 을 갖고
`(volume, position)`이 unique다. 본문 자체는 Qdrant에만 있고 여기에는 **경계만** 둔다.
`level`·`origin`은 PostgreSQL ENUM이 아니라 int/varchar + 앱 Literal 검증이다.
`origin`은 `auto`(본문 규칙 추출)와 `manual`(운영자 수기)이며, 추출 스크립트는 권 단위로
`auto` 행만 전량 교체하고 `manual` 행은 보존한다(`LibraryRepository.replace_auto_sections`).
장을 수기로 입력하지 않으며 미검출 구간은 행을 만들지 않고 웹이 "구간 N"으로 폴백한다.
3단계(2026-12-11)는 천성경 "N절", 평화경 말씀 안 소제목(번호 없는 짧은 줄 + 다음 줄이 본문)·"제N장",
원리강론 "Ⅰ." 줄이다. 웹 목차의 칸(읽음 표시·분량)은 가장 깊은 단계이고, 구간은 칸 경계에서 나뉜다.
추출 규칙이 바뀌면 `position` 이 다시 매겨지므로 예전에 공유된 `?section=N` 주소는 다른 칸을 연다.

## ENT-HD-011 `reading_positions` — 이어 읽기 위치 (PLAN-HD-007)

`user_id` FK · `volume` · `chunk_index` · `updated_at`이며 `(user_id, volume)`이 unique다.
권마다 최신 1건만 남기므로 이력 테이블을 두지 않는다. 단위는 Qdrant 청크다.
서버 값이 있으면 서버가 우선이고 없으면 기기 값을 1회 올린다. 비로그인은 기기 값만 쓴다.
원문이 허용되지 않은 권에는 저장하지 않는다(404).

## ENT-HD-012 `passage_marks` — 단락 북마크 (PLAN-HD-007)

`user_id` FK · `volume` · `chunk_id`(Qdrant point id, FK 아님) · `chunk_index` · `kind` ·
`color` · `note` · 생성·갱신 시각이며 `(user_id, chunk_id, kind)`가 unique다.
`kind`는 varchar + 앱 Literal 검증이며 이제 `bookmark`만 쓴다. `bookmark`의 `color`는 항상 null이다.
형광펜·메모는 구절 단위(ENT-HD-021)로 옮겨 `kind=highlight` 행(색·노트)은 더 기록하지 않는다.
예전 `highlight` 행은 지우지 않고 남기며 API는 읽지 않는다(삭제는 별도 절차).
2026-11-02 표시 API(API-HD-026)를 제거했다가 2026-12-22 북마크 API(API-HD-155)로 다시 쓴다. 예전 `bookmark` 행도 목록에 나온다.
`excerpt`(text, nullable)는 목록에 보일 본문 앞부분이며 예전 행은 null이다(additive migration `b7d2e4f61a90`).

세 테이블 모두 additive-only migration(`n8d9e0f1a2b3`)으로 추가하며 PostgreSQL ENUM이나 기존 컬럼 파괴적 변경을 도입하지 않는다.
계정 하드 삭제(API-HD-011)는 `reading_positions`·`passage_marks`·`passage_highlights`를 함께 지운다(`LibraryRepository` purger).

## ENT-HD-021 `passage_highlights` — 구절 형광펜·메모 (API-HD-053)

`id` · `user_id` FK · `volume`(≤512) · `chunk_id`(≤128, 시작 단락의 Qdrant point id, FK 아님) ·
`start_chunk_index` · `start_offset` · `end_chunk_index` · `end_offset` · `quote`(text, 필수) · `color`(1~3, 앱 검증) ·
`note`(text, nullable) · 생성·갱신 시각. index `user_id` · `(user_id, volume)`.
오프셋은 원문 뷰 청크 `display_text`의 글자 위치이며 끝은 배타다. 한 구절은 한 구간 안에서만 여러 단락에 걸친다 — 구간 경계는 목차에 따라 달라 API는 길이(한 화면이 넘을 수 없는 4청크 이하 — 구간 3청크 + 칸 끝에 붙는 다음 청크 1)만 검사한다.
한 단락에 여러 형광펜을 둘 수 있어 unique가 없다. `quote`는 고른 글 그대로이며 목록 표시와 오프셋이 어긋날 때 다시 고정하는 데 쓴다.
남의 형광펜은 조회·수정·삭제 조건에서 `user_id`로 걸러진다. 계정 삭제 시 함께 지운다.
additive-only migration `v7a8b9c0d1e2`(down `u6f7a8b9c0d1`).

## ENT-HD-013~017 모임 테이블 — 제거 (DEC-PWA-027)

`reading_groups`·`group_members`·`shared_jeongseongs`·`group_shares`·`share_reactions` 는 2026-11-04 모임 기능 제거로 alembic `zb2c3d4e5f6a`(down `z1e2f3a4b5c6`)가 drop 한다. downgrade 는 빈 스키마만 되살리며 데이터는 복구하지 않는다.

## ENT-HD-018 `hoondok_tts_usage` — AI 낭독 새 합성 (PLAN-HD-011)

`id` · `month`(`YYYY-MM`, America/Los_Angeles — Google 청구 달, index) · `voice`(≤16) · `chars`(합성했거나 과금됐을 수 있는 글자 수, 공백 정규화 후) · `cache_key`(sha256 hex) · `user_id`(nullable, FK 없음) · `created_at`(index `user_id, created_at`).
캐시 적중은 행을 만들지 않는다. 합성 전에 예약 행을 만들고 실패하면 줄이거나 지운다. `user_id` 는 사용자 최근 24시간 한도 계산용이다 — FK 를 두지 않아 계정 삭제와 무관하게 비용 기록이 남는다. [확인 필요] 계정 삭제 시 `user_id` 를 비울지는 계정 삭제 정책과 함께 정한다. additive-only migration `s4d5e6f7a8b9`(down `r3c4d5e6f7a8`).

## ENT-HD-019 `word_cards` — 오늘의 책갈피 카드 풀 (PLAN-HD-012)

`id` · `text`(원문 그대로, 등록 뒤 수정 불가) · `volume`(index) · `chunk_id`(필수, FK 아님) · `chunk_index` · `work_title` · `source_label`(≤300) · `topic` · `status`(`draft`·`active`·`retired`, varchar) · `pinned_on`(KST, unique `uq_word_cards_pinned_on`) · `created_at`. 오늘 카드는 저장하지 않고 계산한다.

## ENT-HD-020 `card_receipts` — 나의 책갈피 (PLAN-HD-012)

`id` · `user_id` FK · `card_id` FK · `received_on`(KST) · `shared_at`(nullable, 처음 건넨 시각). unique `(user_id, card_id)` · index `user_id`·`card_id`. 열람 수·받은 사람 정보는 저장하지 않는다. 계정 삭제 시 함께 지운다. 두 테이블 모두 additive-only migration `t5e6f7a8b9c0`(down `s4d5e6f7a8b9`). **2026-12-17 (`DEC-PWA-035`, 구현 · 미머지):** 이 표는 그대로 둔다(하루 단위 받은 기록, unique·`received_on` 의미 불변). 주 1장 고정은 ENT-HD-039 가 맡고, 이번 주 카드를 처음 넣을 때 이 표에도 받은 기록을 남긴다. 기존 기록은 마이그레이션 `zv2e3f4a5b6c` 가 사용자·주별 첫 카드를 ENT-HD-039 `legacy` 로 옮긴다. 엮인 줄은 저장하지 않는다(ENT-HD-029 에서 계산).

## ENT-HD-023 `hoondok_notice_categories` — 공지 분류 (API-HD-080)

`id` · `name`(≤20, unique) · `position`(작은 값이 앞) · `created_at`. 관리자가 만든다. 사용자 화면에는 게시 글이 있는 분류만 탭으로 나온다.

## ENT-HD-024 `hoondok_notices` — 공지 글 (API-HD-078~082)

`id` · `category_id`(nullable FK, `ON DELETE SET NULL`, index) · `title`(≤120) · `body`(text, 빈 줄로 문단을 나눈 일반 글) · `status`(`draft`·`published`, varchar) · `pinned` · `published_at`(처음 게시 시각) · `created_at` · `updated_at`. index `(status, published_at)`. 사용자 데이터가 없어 계정 삭제와 무관하다. 두 테이블 모두 additive-only migration `zh8c9d0e1f2a`(down `zg7b8c9d0e1f`).

## ENT-HD-025 `hoondok_bgm_tracks` — 훈독 배경음 (API-HD-083~086)

`id` · `title`(≤40) · `description`(≤120, 기본 "") · `image_filename`·`image_mime` · `audio_filename`·`audio_mime`·`audio_bytes` · `is_active`(기본 true) · `position`(작은 값이 앞) · `created_at` · `updated_at`. 파일은 미디어 폴더(`HOONDOK_BGM_MEDIA_DIR`)에 `{uuid}.{확장자}` 로 두고 바꿀 때마다 새 이름을 쓴다. 사용자별 기록은 없다(켬·고른 곡은 기기 저장).

## ENT-HD-026 `hoondok_meditation_shares` — 훈독 나눔 (API-HD-087~090)

`id` · `user_id`(→ users) · `content_id`(AI 훈독 글, FK 없음) · `open_date`(KST) · `marked`(JSON 글귀 목록) · `find_text` · `act_text` · `show_name`(기본 false) · `status`(`visible`/`hidden`, 관리자만 바꾼다) · `created_at` · `updated_at`. `(user_id, open_date, content_id)` 유일 — 하루 한 건을 덮어쓴다. 본인이 내리거나 탈퇴하면 행을 지운다(숨김 상태에서 본인이 내리면 본문만 비운다). 진행·밑줄 원본은 로그인 사용자면 ENT-HD-029(API-HD-094)에 있다(웹 전환은 후속 PR). 여기에는 사용자가 나누기로 고른 글만 복사된다.

## ENT-HD-027 `hoondok_series_covers` — 저작물 표지 그림 (API-HD-091·092)

`book_series`(PK, ≤200, `content_rights.book_series` 키) · `image_filename`·`image_mime` · `updated_at`. 시리즈마다 1장이고 권별 표지는 없다. 파일은 미디어 폴더(`HOONDOK_SERIES_COVER_MEDIA_DIR`)에 `{uuid}.{확장자}` 로 두고 바꿀 때마다 새 이름을 쓴다. 행이 없으면 화면은 글자 표지를 그린다. additive-only migration `zk1f2a3b4c5d`(down `zj0e1f2a3b4c`).

## ENT-HD-029 `hoondok_meditation_records` — 네 단계 훈독 기록 (API-HD-094)

`id` · `user_id`(→ users, ondelete 없음 — 탈퇴 시 `UserDataPurger` 가 하드 삭제) · `content_id`(AI 훈독 글, FK 없음 — 나눔과 같다) · `open_date`(서버 훈독 날짜, KST 05시 기준) · `progress`(JSON, 웹 Progress v2 를 검증한 값) · `finished_at`(nullable, 처음 마친 시각 — 다시 하기로 `finished=false` 가 돼도 지우지 않는다) · `created_at` · `updated_at`. `(user_id, open_date, content_id)` 유일 — 하루·글마다 한 건을 덮어쓴다. 로그인 사용자의 네 단계 훈독 진행(단계·밑줄·고른 답·적은 글) 원본이며 본인에게만 돌려준다(관리자 API 없음). 마치고 새김(1)을 건너뛰지 않고 마쳤으며 기도(`prayed`)도 했으면 같은 트랜잭션에서 `mission_logs`(ENT-HD-003) 에 오늘 `meditate` 를 남긴다(2026-12-17, 그 전에는 마침만). ENT-HD-028 은 닫힌 PR(#522)이 먼저 쓴 번호라 건너뛴다. additive-only migration `zm3b4c5d6e7f`(down `zk1f2a3b4c5d`).

내 카드(API-HD-107~112) 칼럼: `card_sentence`(Text, nullable — NULL 이면 남기지 않음, 그날 말씀에 있는 문장만) · `card_include_vow`(기본 false — 다짐 문구는 저장하지 않고 `progress` 의 실천에서 읽는다) · `card_kept_at`(처음 남긴 시각) · `card_shared_at`(처음 건넨 시각, NULL 이면 아직). 기록 한 건에 카드 하나라 새 테이블을 두지 않는다. 남기지 않기는 네 칼럼을 비운다. additive-only migration `zp6e7f8a9b0c`(down `zo5d6e7f8a9b`).

## ENT-HD-030 `jeongseong_closings` — 정성 맺기 (API-HD-097~099)

`id` · `period_id`(→ jeongseong_periods, unique — 기간마다 한 건을 덮어쓴다) · `user_id`(→ users, index) · `note`(≤40, 빈 값 허용) · `card_id`(nullable → word_cards, 고른 책갈피) · `way`(`share`·`keep`, varchar) · `closed_on`(KST 맺은 날) · `created_at` · `updated_at`. FK 에 ondelete 없음 — 탈퇴 시 `UserDataPurger` 가 기간보다 먼저 하드 삭제한다. `note` 는 본인에게만 돌려준다(관리자 API 없음). additive-only migration `zn4c5d6e7f8a`(down `zm3b4c5d6e7f`). 2026-12-17(`DEC-PWA-037`)부터 웹은 `card_id` 를 보내지 않고 `way` 는 늘 `keep` 이다 — 컬럼은 남기며 새 화면은 쓰지 않음, 다음 배포에서 정리 후보.

## ENT-HD-031 `card_collections` — 나만의 모음 (API-HD-100~106)

`id` · `user_id`(→ users, index) · `name`(≤20, 앞뒤 공백 제거) · `is_default`(기본 false) · `created_at` · `updated_at`. 부분 unique 인덱스 `(user_id) WHERE is_default` — 사용자마다 기본 모음("다시 읽고 싶은 말씀")은 하나다. 기본 모음은 지울 수 없고 이름은 바꿀 수 있다. 본인에게만 돌려준다(관리자 API 없음, 공유·공개 없음). FK 에 ondelete 없음 — 탈퇴 시 `UserDataPurger` 가 항목 다음에 하드 삭제한다. additive-only migration `zo5d6e7f8a9b`(down `zn4c5d6e7f8a`).

## ENT-HD-032 `card_collection_items` — 모음에 담은 책갈피·훈독 카드 (API-HD-102·105·106·111·112)

`id` · `collection_id`(→ card_collections, ondelete CASCADE, index) · `user_id`(→ users, index) · `card_id`(nullable → word_cards, index) · `meditation_record_id`(nullable → hoondok_meditation_records, index, ondelete 없음) · `created_at`(담은 시각 — 최근 담은 것 먼저 정렬). CHECK `ck_card_collection_items_one_kind` — `card_id`·`meditation_record_id` 중 정확히 하나. `(collection_id, card_id)`·`(collection_id, meditation_record_id)` 유일. 카드 공개가 내려간 책갈피, 남기지 않았거나 원문 권리가 빠진 훈독 카드 항목은 응답에서 뺀다. 남기지 않기(API-HD-109)는 그 기록의 항목을 지운다. 탈퇴 시 모음 purger 가 네 단계 훈독 기록 purger 보다 먼저 돈다. 모음은 migration `zo5d6e7f8a9b`, `meditation_record_id`·CHECK 는 `zp6e7f8a9b0c`(둘 다 비어 있던 옛 행은 이때 지운다).

## ENT-HD-033 `hoondok_notes` — 오늘의 한 줄·마음 한 장 한 줄·묵상 답 (API-HD-113~117·146·147)

`id`(pray 는 클라이언트가 정한 id) · `user_id`(→ users, index, ondelete 없음 — 탈퇴 시 `UserDataPurger` 가 하드 삭제) · `kind`(`daily`·`pray`, CHECK) · `note_date`(서비스 하루, KST 05시 기준) · `card_id`(nullable, pray 에서 본 말씀 카드, FK 없음) · `text`(daily ≤200·pray ≤100) · `created_at` · `updated_at`. 부분 unique `(user_id, note_date) WHERE kind = 'daily'` — 오늘의 한 줄은 하루 한 건을 덮어쓰고 마음 한 장 한 줄은 쓸 때마다 쌓인다. 로그인 사용자의 두 한 줄 원본이며 본인에게만 돌려준다(관리자 API·로그·감사 기록 없음). additive-only migration `zq7f8a9b0c1d`(down `zp6e7f8a9b0c`).

2026-12-20 `kind` 에 `meditate`(AI 요약 묵상 질문의 답)를 더하고 nullable 칼럼 `summary_id`(AI 요약 단위 id, FK 없음) · `question_index`(묵상 질문 번호 0~4) · `question`(text, 질문 문장 스냅숏) · `volume`(≤512, 요약이 붙은 권) · `section_position`(int, 목차 장 위치)을 둔다 — meditate 만 채운다. 부분 unique `(user_id, summary_id, question_index) WHERE kind = 'meditate'` — 질문마다 한 건을 덮어쓰고 `note_date` 는 마지막으로 저장한 서비스 하루다. 질문·권·장 위치는 저장 시점 값이라 요약이 내려가거나 다시 발행돼도 답이 남는다. `text` 는 meditate ≤500. migration `a8eea67ed7d3`(down `94e1c87d53b2`) — CHECK `ck_hoondok_notes_kind` 를 바꿔 만들고, downgrade 는 meditate 행을 먼저 지운다(롤백하면 묵상 답이 사라진다).

## ENT-HD-034 `hoondok_read_ranges` — 읽음 표시 (API-HD-118·119)

`id` · `user_id`(→ users, index, ondelete 없음 — 탈퇴 시 `UserDataPurger` 가 하드 삭제) · `volume`(≤512) · `ranges`(JSON `[[start, end], …]`, 합친 뒤 정렬·최대 400개) · `created_at` · `updated_at`. `(user_id, volume)` 유일(`uq_hoondok_read_ranges_user_volume`) — 권마다 한 행을 덮어쓴다. 사용자마다 `updated_at` 최근 40권만 남기고 나머지는 쓰기 때 지운다. 로그인 사용자의 목차 칸 읽음 표시 원본이며 본인에게만 돌려준다(관리자 API 없음). 이어 읽기 위치는 기존 `reading_positions`(API-HD-025)를 쓴다. additive-only migration `zr8a9b0c1d2e`(down `zq7f8a9b0c1d`).

## ENT-HD-035 `hoondok_user_prefs` — 화면 설정 (API-HD-120·121)

`user_id`(PK, → users, ondelete 없음 — 탈퇴 시 `UserDataPurger` 가 하드 삭제) · `prefs`(JSON `{ favorites: { menu, works }, card_looks: { 카드 id: { format, bg, src } }, highlight_color }`) · `created_at` · `updated_at`. 사용자당 한 행이다. 메뉴 즐겨찾기·사진 카드 모양(최근 200장)·형광펜 마지막 색만 담고 개인 글·검색어는 담지 않는다. 읽을 때 다시 검증해 모양이 틀린 칸은 버린다. 본인에게만 돌려준다(관리자 API·로그 없음). additive-only migration `zs9b0c1d2e3f`(down `zr8a9b0c1d2e`).

## ENT-HD-036 `hoondok_recent_searches` — 최근 검색 (API-HD-122~125)

`id` · `user_id`(→ users, index, ondelete 없음 — 탈퇴 시 `UserDataPurger` 가 하드 삭제) · `query`(1~200, 앞뒤 공백 제거) · `searched_at`. `(user_id, query)` 유일(`uq_hoondok_recent_searches_user_query`) — 같은 말은 한 행의 시각만 바꾼다. 사용자마다 `searched_at` 최근 10개만 남기고 나머지는 쓰기 때 지운다. 화면의 "최근 검색" 에만 쓰고 통계·추천에 쓰지 않는다. 본인에게만 돌려준다(관리자 API·로그·오류 수집 없음). 설정 행(ENT-HD-035)과 나눈 이유: 한 개 지우기를 행 id 로 받아 검색어가 주소에 실리지 않게 하고, 중복을 unique 로 막는다. migration `zs9b0c1d2e3f`.

## ENT-HD-037 `hoondok_user_personal` — 맞춤 첫 말씀 답 (API-HD-126~128)

`user_id`(PK, → users, ondelete 없음 — 탈퇴 시 `UserDataPurger` 가 하드 삭제) · `interests`(JSON 관심 주제 id 목록) · `moods`(JSON 마음 id 목록, ≤2) · `reading_time`(문자열 + check: dawn|commute|noon|night|null) · `reading_length`(문자열 + check: short|long|null) · `created_at` · `updated_at`. 사용자당 한 행이고 답이 모두 비면 행을 지운다. 신앙·마음은 민감해 화면 설정(ENT-HD-035)과 다른 표에 둔다. 본인 화면의 맞춤에만 쓰고 통계·분석·관리자 API·로그·오류 수집에 싣지 않는다. 읽을 때 다시 검증해 목록 밖 값은 버린다. additive-only migration `zt0c1d2e3f4a`(down `zs9b0c1d2e3f`).

## ENT-HD-038 `official_jeongseongs` — 공식 정성 (API-HD-129~133·138) — 확정 · 구현(미머지)

`DEC-PWA-038`(결정 기록 D19~D24), alembic `zx4a5b6c7d8e`. `id` · `name`(varchar 40, 1~40) · `intro`(varchar 80, 1~80, 소개 한 줄) · `started_on`(date, KST, index) · `duration_days`(1~365, 앱 검증) · `notice_url`(varchar 500, nullable, `https://` 협회 공지 링크) · `created_by`·`updated_by`(FK `admin_users.id`, nullable) · `created_at`·`updated_at`. 상태(예정·진행·마침)는 저장하지 않고 날짜로 계산한다. 진행이 시작되면 `started_on`·`duration_days`·`notice_url` 은 바꾸지 않는다(이름·소개만, 409). 기간이 겹치는 행은 하나만 둔다(동시 진행 1개, 서비스 검사 409). 참여는 ENT-HD-004 행의 공식 정성 연결로 남기고, 바깥에는 익명 숫자만 낸다(`HOONDOK_TOGETHER_MIN_COUNT`(기본 10) 미만은 숫자 없음, `DEC-PWA-040`). 교회·모임 단위 없음(`DEC-PWA-023` ⑧). 모임과 함께 지운 공식 정성 테이블을 되살리지 않는다.

## ENT-HD-039 `hoondok_weekly_bookmarks` — 이번 주 책갈피 (API-HD-134~137)

`DEC-PWA-035`. `id` · `user_id`(→ users, ondelete 없음 — 탈퇴 시 `UserDataPurger` 가 하드 삭제) · `week_start`(그 주 일요일, KST 05시 서비스 하루) · `card_id`(→ word_cards) · `basis`(varchar + check: `jeongseong`·`woven`·`general`·`legacy`) · `pinned_at`(nullable, "정원에 꽂아 두기"를 처음 누른 시각) · `opened_at`(nullable, 그 주 봉투를 처음 연 시각, migration `c5e8a1d37f42`) · `created_at`. unique `(user_id, week_start)`(`uq_hoondok_weekly_bookmarks_user_week`) — 사용자·주마다 1장이고 넣은 뒤 카드는 바꾸지 않는다. 고른 이유는 종류만 두고 관심 주제·요즘 마음 값은 저장하지 않는다. `pinned_at` 이 NULL 이어도 다음 주 월요일 05시부터는 꽂힌 것으로 본다(조회할 때 날짜로 계산, QB). 엮인 줄·별은 저장하지 않고 ENT-HD-029·미션 기록에서 계산한다. additive-only migration `zv2e3f4a5b6c`(down `zu1d2e3f4a5b`) — ENT-HD-020 기존 기록을 사용자·주별 첫 카드(같은 날 여러 장이면 id 가 작은 쪽)로 `legacy` 행에 옮기고, 이번 주보다 앞선 주는 `pinned_at` 을 그 주 다음 월요일 05시(KST)로 둔다.

## ENT-HD-040 `hoondok_rule_cutovers` — 규칙 전환일

`DEC-PWA-032` D4·`DEC-PWA-034`. `key`(varchar(64), PK) · `since_on`(date, not null — 서비스 하루, KST 05시 기준). 규칙이 바뀐 날을 키마다 한 행으로 두고, 그날까지는 옛 규칙도 함께 적용해 지난 기록이 줄지 않게 한다. 행은 마이그레이션이 넣고 앱은 읽기만 한다(관리자 API 없음). 지금 키는 `star_meditate_only` 하나 — 별(연속일·이번 주·정성 일차·함께 읽기·관리자 훈독 완료 수·아침 알림 대상)은 `meditate`·`study` 를 하루 한 번 세며, `read` 는 날짜가 `since_on` 이하일 때만 센다. 행이 없으면 세 종류 모두 센다(옛 기준). 사용자 데이터가 아니라 탈퇴 삭제 대상이 아니다. additive-only migration `zw3f4a5b6c7d`(down `zv2e3f4a5b6c`) — 실행한 날을 `since_on` 으로 넣고, downgrade 는 표만 지운다.

## ENT-HD-041 `hoondok_library_categories` — 서고 분류

API-HD-148~151. `id`(uuid, PK) · `name`(varchar(20), unique) · `sort_order`(int, 작은 값이 앞, 같으면 이름순) · `is_visible`(bool, 기본 true) · `created_at` · `updated_at`. 관리자가 만들고 처음에는 비어 있다(시드 없음). 숨긴 분류는 사용자 서고(API-HD-014)에 나오지 않고, 그 시리즈는 분류 없음("기타")으로 보인다 `[가정]`. 사용자 데이터가 아니라 탈퇴 삭제 대상이 아니다.

## ENT-HD-042 `hoondok_library_category_series` — 분류에 넣은 시리즈

API-HD-148~151. `series_key`(varchar(200), PK — `content_rights.book_series` 키, 코드 상수 `BOOK_SERIES_TITLES` 에 있는 값만 받는다) · `category_id`(uuid, FK → ENT-HD-041, `ON DELETE CASCADE`, index) · `sort_order`(int, 분류 안 순서). PK 라서 시리즈는 분류 하나에만 든다. 분류를 지우면 행도 지워져 시리즈는 분류 없음으로 돌아간다. 두 테이블 모두 additive-only 마이그레이션 `24bbf2a954e9`.

## ENT-HD-043 `hoondok_voice_skip_items` — 낭독 제외 항목

API-HD-157~164. `id`(uuid, PK) · `name`(varchar(20), unique) · `patterns`(json, 정규식 문자열 목록) · `is_builtin`(bool, 마이그레이션이 넣은 8개는 true — 고칠 수 있고 지울 수 없다 `[가정]`) · `sort_order`(int). 정규식은 모든 책이 함께 쓴다. 고치기 전 정규식은 감사 로그에만 남는다. 사용자 데이터가 아니라 탈퇴 삭제 대상이 아니다.

## ENT-HD-044 `hoondok_voice_skip_volumes` — 책이 읽지 않는 항목

API-HD-157·160. `volume`(varchar(512)) · `item_id`(uuid, FK → ENT-HD-043, `ON DELETE CASCADE`). 둘을 합쳐 PK. **행이 있으면 안 읽고 없으면 읽는다** — 새 책과 새 항목은 읽는 상태로 시작한다. `volume` 은 `content_rights.volume` 값이지만 FK 는 없다: 권리를 철회했다 다시 허용해도 설정이 남는다. 두 테이블 모두 additive-only 마이그레이션 `d8f3b61c2a95`.
