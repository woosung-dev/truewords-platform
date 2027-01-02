# 훈독 API 명세 — `/hoondok/*` · 관리자 `/admin/hoondok/*`

> 추가일: 2026-09-16 (S4, [PLAN-HD-001](../../plans/active/2026-09-17-hoondok-mvp.md) §2)
> 관련 도메인: [훈독 도메인 명세](../domain/hoondok-entities.md)
> 원본: FastAPI 라우트·Pydantic 모델. `contracts/openapi.json` 과 `packages/api-client-ts` 는 `pnpm contracts:generate` 로만 갱신한다

---

## 엔드포인트 목록

| ID | Method | Path | 인증 | Phase |
|---|---|---|---|---|
| `API-HD-001` | GET | `/hoondok/today` | 없음(공개) | 1 |
| `API-HD-002` | POST | `/hoondok/auth/signup` (**종료 — 항상 410**) | 없음 | 2 |
| `API-HD-003` | POST | `/hoondok/auth/login` (**deprecated**) · POST `/hoondok/auth/logout` · GET `/hoondok/auth/me` | login 없음 / logout·me 는 `hoondok_token` | 2 |
| `API-HD-004` | GET | `/hoondok/me/summary` | `hoondok_token` | 2 |
| `API-HD-005` | POST | `/hoondok/missions/{kind}/complete` | `hoondok_token` | 2 |
| `API-HD-006` | ~~GET~~ | ~~`/admin/hoondok/daily-readings` · `/admin/hoondok/daily-readings/{id}`~~ — 제거(2026-12-02, `DEC-PWA-030` 후속) | — | 3 |
| `API-HD-007` | ~~POST~~ | ~~`/admin/hoondok/daily-readings`~~ — 제거(2026-12-02, `DEC-PWA-030` 후속) | — | 3 |
| `API-HD-008` | ~~PUT~~ | ~~`/admin/hoondok/daily-readings/{id}`~~ — 제거(2026-12-02, `DEC-PWA-030` 후속) | — | 3 |
| `API-HD-009` | GET · POST · DELETE | `/hoondok/me/jeongseong` | `hoondok_token` (POST·DELETE 는 `X-Requested-With`) | W0-B |
| `API-HD-010` | GET | `/hoondok/me/history?month=YYYY-MM` | `hoondok_token` | W0-B |
| `API-HD-011` | DELETE | `/hoondok/auth/me` | `hoondok_token` + `X-Requested-With` | W0-B |
| `API-HD-012` | ~~GET~~ | ~~`/admin/hoondok/daily-readings/candidates`~~ — 제거(2026-12-02, `DEC-PWA-030` 후속) | — | HD-003 |
| `API-HD-019` | GET | `/hoondok/push/config` | 없음(공개) | HD-006 |
| `API-HD-020` | GET · PUT | `/hoondok/me/notifications` | `hoondok_token` (PUT 은 `X-Requested-With`) | HD-006 |
| `API-HD-021` | POST | `/hoondok/me/push` | `hoondok_token` + `X-Requested-With` | HD-006 |
| `API-HD-022` | DELETE | `/hoondok/me/push?endpoint=` | `hoondok_token` + `X-Requested-With` | HD-006 |
| `API-HD-023` | GET | `/hoondok/library/{series}` | 없음(공개) | HD-007 |
| `API-HD-024` | GET | `/hoondok/sections/{volume}` | 없음(공개) | HD-007 |
| `API-HD-025` | GET · PUT | `/hoondok/me/reading-positions` · `/hoondok/me/reading-position/{volume}` | `hoondok_token` (PUT 은 `X-Requested-With`) | HD-007 |
| `API-HD-026` | ~~GET · PUT · DELETE~~ | ~~`/hoondok/me/marks`~~ — 제거(2026-11-02) | — | HD-007 |
| `API-HD-027` | POST | `/admin/hoondok/content-rights/bulk` | `admin_token` + 게이트 + `X-Requested-With` | HD-007 |
| `API-HD-028` | GET | `/admin/hoondok/content-rights/series` | `admin_token` + `require_admin_gate` | HD-007 |
| `API-HD-029` | GET | `/hoondok/today/together` | 없음(공개) | HD-009 |
| `API-HD-030` | ~~GET~~ | ~~`/hoondok/me/groups`~~ — 제거(2026-11-04, `DEC-PWA-027`) | — | HD-010 |
| `API-HD-031` | ~~POST~~ | ~~`/hoondok/groups`~~ — 제거(2026-11-04, `DEC-PWA-027`) | — | HD-010 |
| `API-HD-032` | ~~GET~~ | ~~`/hoondok/groups/{group_id}`~~ — 제거(2026-11-04, `DEC-PWA-027`) | — | HD-010 |
| `API-HD-033` | ~~PATCH · DELETE~~ | ~~`/hoondok/groups/{group_id}`~~ — 제거(2026-11-04, `DEC-PWA-027`) | — | HD-010 |
| `API-HD-034` | ~~POST~~ | ~~`/hoondok/groups/{group_id}/invite`~~ — 제거(2026-11-04, `DEC-PWA-027`) | — | HD-010 |
| `API-HD-035` | ~~GET~~ | ~~`/hoondok/invites/{code}`~~ — 제거(2026-11-04, `DEC-PWA-027`) | — | HD-010 |
| `API-HD-036` | ~~POST~~ | ~~`/hoondok/invites/{code}/join`~~ — 제거(2026-11-04, `DEC-PWA-027`) | — | HD-010 |
| `API-HD-037` | ~~PATCH · DELETE~~ | ~~`/hoondok/groups/{group_id}/me`~~ — 제거(2026-11-04, `DEC-PWA-027`) | — | HD-010 |
| `API-HD-038` | ~~GET · DELETE~~ | ~~`/hoondok/groups/{group_id}/members` · `/hoondok/groups/{group_id}/members/{member_id}`~~ — 제거(2026-11-04, `DEC-PWA-027`) | — | HD-010 |
| `API-HD-039` | ~~POST · DELETE~~ | ~~`/hoondok/groups/{group_id}/jeongseongs` · `/hoondok/groups/{group_id}/jeongseongs/{jeongseong_id}`~~ — 제거(2026-11-04, `DEC-PWA-027`) | — | HD-010 |
| `API-HD-040` | ~~PUT · DELETE~~ | ~~`/hoondok/groups/{group_id}/shares/today` · `/hoondok/groups/{group_id}/shares/{share_id}`~~ — 제거(2026-11-04, `DEC-PWA-027`) | — | HD-010 |
| `API-HD-041` | ~~PUT · DELETE~~ | ~~`/hoondok/groups/{group_id}/shares/{share_id}/reaction`~~ — 제거(2026-11-04, `DEC-PWA-027`) | — | HD-010 |
| `API-HD-042` | ~~GET · POST · PUT · DELETE~~ | ~~`/admin/hoondok/jeongseongs` · `/admin/hoondok/jeongseongs/{jeongseong_id}`~~ — 제거(2026-11-04, `DEC-PWA-027`) | — | HD-010 |
| `API-HD-043` | ~~GET · DELETE~~ | ~~`/admin/hoondok/groups` · `/admin/hoondok/groups/{group_id}`~~ — 제거(2026-11-04, `DEC-PWA-027`) | — | HD-010 |
| `API-HD-044` | GET | `/hoondok/tts/voices` | 공개 | HD-011 |
| `API-HD-045` | GET | `/hoondok/tts/chunks/{chunk_id}?voice=` | `hoondok_token` + limiter | HD-011 |
| `API-HD-072` | GET | `/hoondok/tts/chunks/{chunk_id}/sentences/{index}?voice=` | `hoondok_token` + limiter | HD-011 |
| `API-HD-046` | ~~GET~~ | ~~`/hoondok/tts/readings/{reading_id}/{paragraph}`~~ — 제거(2026-11-02) | — | HD-011 |
| `API-HD-047` | GET | `/hoondok/cards/today` | 없음(공개) | HD-012 |
| `API-HD-048` | GET | `/hoondok/cards/{card_id}` | 없음(공개) | HD-012 |
| `API-HD-049` | POST | `/hoondok/me/cards/{card_id}/receive` | `hoondok_token` + `X-Requested-With` | HD-012 |
| `API-HD-050` | POST | `/hoondok/me/cards/{card_id}/shared` | `hoondok_token` + `X-Requested-With` | HD-012 |
| `API-HD-051` | GET | `/hoondok/me/cards?filter=shared` | `hoondok_token` | HD-012 |
| `API-HD-052` | GET · POST · PATCH | `/admin/hoondok/cards` · `/admin/hoondok/cards/{card_id}` | `admin_token` + 게이트 (쓰기는 `X-Requested-With`) | HD-012 |
| `API-HD-053` | GET · POST · PATCH · DELETE | `/hoondok/me/highlights` · `/hoondok/me/highlights/{highlight_id}` | `hoondok_token` (쓰기는 `X-Requested-With`) | HD-007 |
| `API-HD-054` | GET | `/hoondok/cards` | 없음(공개) | HD-012 |
| `API-HD-055` | POST · GET | `/hoondok/me/questions` | `hoondok_token` (쓰기는 `X-Requested-With`) | DEC-PWA-025 |
| `API-HD-056` | DELETE | `/hoondok/me/questions/{question_id}` | `hoondok_token` + `X-Requested-With` | DEC-PWA-025 |
| `API-HD-057` | GET | `/hoondok/questions?q=&cursor=&limit=` · `/hoondok/questions/{question_id}` | 없음(공개, 로그인했으면 `bookmarked` 를 채움) | DEC-PWA-025 |
| `API-HD-058` | GET · PATCH | `/admin/hoondok/questions?status=&sort=&q=` · `/admin/hoondok/questions/{question_id}` | `admin_token` + 게이트 (쓰기는 `X-Requested-With`) | DEC-PWA-025 |
| `API-HD-059` | POST | `/hoondok/ask/stream` (SSE) | `hoondok_token` + `X-Requested-With` + 하루 횟수 | DEC-PWA-025 |
| `API-HD-060` | GET · PATCH · DELETE | `/hoondok/me/asks` · `/hoondok/me/asks/{session_id}` | `hoondok_token` (쓰기는 `X-Requested-With`) | DEC-PWA-025 |
| `API-HD-061` | GET | `/hoondok/me/asks/quota` | `hoondok_token` | DEC-PWA-025 |
| `API-HD-062` | ~~GET~~ | ~~`/hoondok/paths`~~ — 제거(2026-12-14, 쓰지 않는 기능) | — | 7일 정성 1a |
| `API-HD-063` | ~~POST · GET · DELETE~~ | ~~`/hoondok/me/path-runs` · `/hoondok/me/path-runs/current`~~ — 제거(2026-12-14, 쓰지 않는 기능) | — | 7일 정성 1a |
| `API-HD-064` | ~~GET · POST~~ | ~~`/hoondok/me/path-runs/current/steps/{day_index}` · `…/steps/{day_index}/complete`~~ — 제거(2026-12-14, 쓰지 않는 기능) | — | 7일 정성 1a |
| `API-HD-065` | ~~POST~~ | ~~`/hoondok/me/path-runs/current/finish`~~ — 제거(2026-12-14, 쓰지 않는 기능) | — | 7일 정성 1a |
| `API-HD-066` | POST · GET | `/hoondok/auth/oauth/{provider}/start` · `/hoondok/auth/oauth/{provider}/callback` | start 는 없음(연결은 `hoondok_token`) + `X-Requested-With` / callback 은 흐름 쿠키 `hoondok_oauth` + `state` | 구글 로그인 |
| `API-HD-067` | DELETE | `/hoondok/auth/identities/{identity_id}` | `hoondok_token` + `X-Requested-With` | 구글 로그인 |
| `API-HD-068` | PATCH | `/hoondok/auth/me` | `hoondok_token` + `X-Requested-With` | 구글 로그인 |
| `API-HD-069` | POST | `/hoondok/questions/{question_id}/views` | 없음(로그인했으면 계정 우선) + `X-Requested-With` + 조회 전용 IP 한도(분당 60회, 채팅 한도와 별도) | DEC-PWA-025 |
| `API-HD-070` | PUT · DELETE · GET | `/hoondok/questions/{question_id}/bookmark` · `/hoondok/me/question-bookmarks?limit=` | `hoondok_token` (쓰기는 `X-Requested-With`) | DEC-PWA-025 |
| `API-HD-071` | GET · PUT | `/admin/hoondok/questions/pins` | `admin_token` + 게이트 (쓰기는 `X-Requested-With`) | DEC-PWA-025 |
| `API-HD-073` | GET | `/admin/hoondok/stats/today` | `admin_token` + 게이트 | 관리자 오늘 운영 |
| `API-HD-074` | GET · PUT · DELETE | `/admin/hoondok/ai-daily/schedule?start=&end=` · `/admin/hoondok/ai-daily/schedule` · `/admin/hoondok/ai-daily/schedule?days=` | `admin_token` + 게이트 (쓰기는 `X-Requested-With`) | AI 훈독 편성표 |
| `API-HD-075` | GET | `/admin/hoondok/ai-daily/schedule/fill-suggestions?days=` | `admin_token` + 게이트 | AI 훈독 편성표 |
| `API-HD-076` | POST | `/admin/hoondok/ai-daily/batch` | `admin_token` + 게이트 + `X-Requested-With` | AI 훈독 대량 생성 |
| `API-HD-077` | POST | `/admin/hoondok/ai-daily/prompt/batch` · `/admin/hoondok/ai-daily/import/batch/check` · `/admin/hoondok/ai-daily/import/batch` | `admin_token` + 게이트 + `X-Requested-With` | AI 훈독 대량 생성(외부 AI) |
| `API-HD-094` | GET · PUT | `/hoondok/me/meditate/record` | `hoondok_token` (PUT 은 `X-Requested-With`) | 네 단계 훈독 기록 |
| `API-HD-095` | GET | `/hoondok/me/meditate/records` | `hoondok_token` | 지난 네 단계 훈독 목록 |
| `API-HD-096` | GET | `/hoondok/me/meditate/records/{open_date}` | `hoondok_token` | 지난 네 단계 훈독 하루 |
| `API-HD-097` | PUT | `/hoondok/me/jeongseong/closings/{period_id}` | `hoondok_token` + `X-Requested-With` | 정성 맺기 저장 |
| `API-HD-098` | GET | `/hoondok/me/jeongseong/closings` | `hoondok_token` | 맺은 정성 목록 |
| `API-HD-099` | GET | `/hoondok/me/jeongseong/closings/{period_id}` | `hoondok_token` | 맺은 정성 하나 |
| `API-HD-100` | GET | `/hoondok/me/collections` | `hoondok_token` | 나만의 모음 목록 |
| `API-HD-101` | POST | `/hoondok/me/collections` | `hoondok_token` + `X-Requested-With` | 모음 만들기 |
| `API-HD-102` | GET | `/hoondok/me/collections/{collection_id}` | `hoondok_token` | 모음 하나 |
| `API-HD-103` | PATCH | `/hoondok/me/collections/{collection_id}` | `hoondok_token` + `X-Requested-With` | 모음 이름 바꾸기 |
| `API-HD-104` | DELETE | `/hoondok/me/collections/{collection_id}` | `hoondok_token` + `X-Requested-With` | 모음 지우기 |
| `API-HD-105` | PUT | `/hoondok/me/cards/{card_id}/collections` | `hoondok_token` + `X-Requested-With` | 책갈피를 담을 모음 정하기 |
| `API-HD-106` | DELETE | `/hoondok/me/collections/{collection_id}/items/{card_id}` | `hoondok_token` + `X-Requested-With` | 모음에서 한 장 빼기 |
| `API-HD-107` | PUT | `/hoondok/me/meditate/record/card` | `hoondok_token` + `X-Requested-With` | 오늘 훈독 카드 남기기·고치기 |
| `API-HD-108` | GET | `/hoondok/me/meditate/record/cards` | `hoondok_token` | 내가 남긴 카드 목록 |
| `API-HD-109` | DELETE | `/hoondok/me/meditate/record/cards/{record_id}` | `hoondok_token` + `X-Requested-With` | 카드 남기지 않기 |
| `API-HD-110` | POST | `/hoondok/me/meditate/record/cards/{record_id}/shared` | `hoondok_token` + `X-Requested-With` | 카드 건넴 표시 |
| `API-HD-111` | PUT | `/hoondok/me/meditate/record/cards/{record_id}/collections` | `hoondok_token` + `X-Requested-With` | 훈독 카드를 담을 모음 정하기 |
| `API-HD-112` | DELETE | `/hoondok/me/collections/{collection_id}/meditation-items/{record_id}` | `hoondok_token` + `X-Requested-With` | 모음에서 훈독 카드 빼기 |
| `API-HD-113` | PUT | `/hoondok/me/notes/daily/{note_date}` | `hoondok_token` + `X-Requested-With` | 그날 오늘의 한 줄 저장·지우기 |
| `API-HD-114` | GET | `/hoondok/me/notes/daily` | `hoondok_token` | 내 오늘의 한 줄 목록 |
| `API-HD-115` | POST | `/hoondok/me/notes/pray` | `hoondok_token` + `X-Requested-With` | 마음 한 장 한 줄 남기기 |
| `API-HD-116` | GET | `/hoondok/me/notes/pray` | `hoondok_token` | 내 마음 한 장 한 줄 목록 |
| `API-HD-117` | DELETE | `/hoondok/me/notes/{note_id}` | `hoondok_token` + `X-Requested-With` | 한 줄 지우기 |
| `API-HD-118` | GET | `/hoondok/me/read-ranges?volume=` | `hoondok_token` | 한 권의 읽음 표시 |
| `API-HD-119` | POST | `/hoondok/me/read-ranges` | `hoondok_token` + `X-Requested-With` | 읽음 표시 합쳐 넣기 |
| `API-HD-120` | GET | `/hoondok/me/prefs` | `hoondok_token` | 내 화면 설정 |
| `API-HD-121` | PATCH | `/hoondok/me/prefs` | `hoondok_token` + `X-Requested-With` | 화면 설정 바꾸기·기기 값 합치기 |
| `API-HD-152` | GET | `/hoondok/me/card-photos` | `hoondok_token` | 내 사진 카드 바탕 최대 2장 |
| `API-HD-153` | POST | `/hoondok/me/card-photos` | `hoondok_token` + `X-Requested-With` | 내 바탕 사진 추가 |
| `API-HD-154` | DELETE | `/hoondok/me/card-photos/{photo_id}` | `hoondok_token` + `X-Requested-With` | 내 바탕 사진 삭제 |
| `API-HD-155` | GET·POST·DELETE | `/hoondok/me/bookmarks[/{bookmark_id}]` | `hoondok_token`(쓰기는 + `X-Requested-With`) | 말씀 북마크 목록·남기기·빼기 |
| `API-HD-122` | GET | `/hoondok/me/recent-searches` | `hoondok_token` | 내 최근 검색 |
| `API-HD-123` | POST | `/hoondok/me/recent-searches` | `hoondok_token` + `X-Requested-With` | 최근 검색 더하기 |
| `API-HD-124` | DELETE | `/hoondok/me/recent-searches/{search_id}` | `hoondok_token` + `X-Requested-With` | 최근 검색 한 개 지우기 |
| `API-HD-125` | DELETE | `/hoondok/me/recent-searches` | `hoondok_token` + `X-Requested-With` | 최근 검색 모두 지우기 |
| `API-HD-126` | GET | `/hoondok/me/personal` | `hoondok_token` | 내 맞춤 첫 말씀 답 |
| `API-HD-127` | PUT | `/hoondok/me/personal` | `hoondok_token` + `X-Requested-With` | 맞춤 첫 말씀 답 저장·기기 답 올리기 |
| `API-HD-128` | DELETE | `/hoondok/me/personal` | `hoondok_token` + `X-Requested-With` | 맞춤 첫 말씀 답 지우기 |
| `API-HD-129` | GET | `/admin/hoondok/official-jeongseongs` | `admin_token` + 게이트(`viewer` 이상) | 공식 정성 목록 — 확정 · 구현(미머지), `DEC-PWA-038` |
| `API-HD-130` | POST | `/admin/hoondok/official-jeongseongs` | `admin_token` + 게이트(`admin` 이상) + `X-Requested-With` | 공식 정성 등록 — 확정 · 구현(미머지) |
| `API-HD-131` | PATCH | `/admin/hoondok/official-jeongseongs/{id}` | `admin_token` + 게이트(`admin` 이상) + `X-Requested-With` | 공식 정성 수정 — 확정 · 구현(미머지) |
| `API-HD-132` | GET | `/hoondok/official-jeongseong` | 없음(공개) | 지금 공식 정성·익명 참여 수 — 확정 · 구현(미머지) |
| `API-HD-133` | POST | `/hoondok/me/official-jeongseong` | `hoondok_token` + `X-Requested-With` | 공식 정성 함께하기 — 확정 · 구현(미머지) |
| `API-HD-134` | GET | `/hoondok/me/weekly-bookmark` | `hoondok_token` | 이번 주·지난주 책갈피(카드·이유 종류·엮인 줄·별 켠 날·꽂음 여부), `DEC-PWA-035` |
| `API-HD-135` | PUT | `/hoondok/me/weekly-bookmark` | `hoondok_token` + `X-Requested-With` | 이번 주 카드 넣기(없을 때만, 멱등) |
| `API-HD-136` | POST | `/hoondok/me/weekly-bookmark/pin` | `hoondok_token` + `X-Requested-With` | 지난주 책갈피를 정원에 꽂아 두기(멱등) |
| `API-HD-137` | GET | `/hoondok/me/weekly-bookmarks` | `hoondok_token` | 꽂아 둔 지난 주들(정원), 최근 주부터 |
| `API-HD-156` | POST | `/hoondok/me/weekly-bookmark/open` | `hoondok_token` + `X-Requested-With` | 이번 주 봉투를 열었다고 남기기(멱등) |
| `API-HD-138` | DELETE | `/hoondok/me/official-jeongseong` | `hoondok_token` + `X-Requested-With` | 공식 정성 그만하기 — 확정 · 구현(미머지) |
| `API-HD-139` | PUT | `/admin/hoondok/ai-daily/schedule/topic` | `admin_token` + `X-Requested-With` | AI 훈독 편성 날들의 주제 정하기·비우기(QD) — 확정 · 구현(미머지), `DEC-PWA-035` |
| `API-HD-140` | GET | `/hoondok/hero/today` | 공개 | KST 05시 기준 하루의 서울 일출·일몰과 새벽·낮·저녁·밤 편성 |
| `API-HD-141` | GET | `/hoondok/hero/images/{key}` | 공개 | 기본 또는 편성에 등록된 그림 WebP. 미등록 업로드는 404 |
| `API-HD-142` | GET | `/admin/hoondok/hero/calendar?year=&month=` | viewer 이상 | 한 달의 날짜별 시간대와 주차 기본 편성 |
| `API-HD-143` | PUT | `/admin/hoondok/hero/calendar` | admin 이상 + `X-Requested-With` | `{day, scope, slot, image}` 한 칸 지정. null로 해제 |
| `API-HD-144` | GET | `/admin/hoondok/hero/images` 및 `/images/{key}` | viewer 이상 | 보관함 목록과 개별 미리보기 |
| `API-HD-145` | POST | `/admin/hoondok/hero/images` | admin 이상 + `X-Requested-With` | multipart `title, category, file` PNG·JPEG·WebP 10MB 이하. 저장 후 별도 편성 |
| `API-HD-166` | PUT | `/admin/hoondok/hero/focus` | admin 이상 + `X-Requested-With` | `{changes: [{image, y}]}` 그림 1~4장의 넓은 화면 자리. 모두 성공해야 저장 |
| `API-HD-146` | PUT | `/hoondok/me/notes/meditate` | `hoondok_token` + `X-Requested-With` | AI 요약 묵상 질문의 답 저장·지우기 |
| `API-HD-147` | GET | `/hoondok/me/notes/meditate?volume=&summary_id=` | `hoondok_token` | 내 묵상 답 목록 |
| `API-HD-148` | GET | `/admin/hoondok/library-categories` | `admin_token` + 게이트(`viewer` 이상) | 서고 분류 목록(숨김 포함)과 넣을 수 있는 시리즈 |
| `API-HD-149` | POST | `/admin/hoondok/library-categories` | `admin_token` + 게이트(`admin` 이상) + `X-Requested-With` | 서고 분류 만들기 |
| `API-HD-150` | PATCH | `/admin/hoondok/library-categories/{id}` | `admin_token` + 게이트(`admin` 이상) + `X-Requested-With` | 서고 분류 이름·보이기·순서·시리즈 바꾸기 |
| `API-HD-151` | DELETE | `/admin/hoondok/library-categories/{id}` | `admin_token` + 게이트(`admin` 이상) + `X-Requested-With` | 서고 분류 지우기(시리즈는 분류 없음으로) |
| `API-HD-157` | GET | `/admin/hoondok/voice-skip` | `admin_token` + 게이트 | 낭독 제외 항목 전부와 원문을 공개한 책의 설정 |
| `API-HD-158` | GET | `/admin/hoondok/voice-skip/counts` | `admin_token` + 게이트 | 항목마다 공개한 책 전체에서 찾은 곳 |
| `API-HD-159` | GET | `/admin/hoondok/voice-skip/book?volume=` | `admin_token` + 게이트 | 책 한 권에서 항목마다 찾은 곳과 예문 |
| `API-HD-160` | PUT | `/admin/hoondok/voice-skip/book` | `admin_token` + 게이트 + `X-Requested-With` | 책이 읽지 않는 항목을 통째로 바꾸기 |
| `API-HD-161` | POST | `/admin/hoondok/voice-skip/items` | `admin_token` + 게이트 + `X-Requested-With` | 항목 추가 |
| `API-HD-162` | PUT | `/admin/hoondok/voice-skip/items/{id}` | `admin_token` + 게이트 + `X-Requested-With` | 항목 이름·정규식 바꾸기(모든 책에 반영) |
| `API-HD-163` | DELETE | `/admin/hoondok/voice-skip/items/{id}` | `admin_token` + 게이트 + `X-Requested-With` | 추가한 항목 지우기 |
| `API-HD-164` | POST | `/admin/hoondok/voice-skip/preview` | `admin_token` + 게이트 + `X-Requested-With` | 저장하기 전에 달라지는 곳 세기 |
| `API-HD-165` | GET | `/hoondok/tts/ai-daily/{content_id}/paragraphs/{paragraph}/sentences/{index}?voice=` | `hoondok_token` + limiter | HD-011 |

공통 규칙:

- 라우터 prefix `/hoondok`, tag `hoondok`. `apps/api/app/main.py` 의 **공개 라우터 블록**에 등록한다(`require_admin_gate` 미적용).
- 인증 쿠키는 `hoondok_token`(HttpOnly, `COOKIE_SECURE` 준수). `admin_token` 은 어떤 훈독 엔드포인트에서도 읽지 않는다.
- 날짜(`date`)는 `YYYY-MM-DD`, 서버가 KST 로 계산한다. 하루는 KST 05:00 에 넘어간다(00:00~04:59 는 전날, `clock.today_kst`). 클라이언트가 날짜를 보내는 파라미터는 없다.
- 오류 본문은 기존 FastAPI 규약(`{"detail": ...}`)을 따른다. 예외: 로그인 수단 오류(API-HD-002 의 410 `PASSWORD_SIGNUP_CLOSED`, API-HD-066·067 의 `OAUTH_PROVIDER_UNAVAILABLE`·`REAUTH_REQUIRED`·`IDENTITY_NOT_FOUND`·`LAST_LOGIN_METHOD`)는 중앙 핸들러의 `ErrorResponse{ error_code, message, request_id }` 형식이다.
- Phase 2 항목은 2026-09-16 sub-PR A(002·003)·B(004·005)에서 확정했다.
- `/admin/hoondok/*`(예: `API-HD-013`)는 예외로 **관리자 블록**이다: `main.py` 에 `_ADMIN_GATE` 로 등록, 상태 변경은 `verify_csrf`. 훈독 사용자 쿠키(`hoondok_token`)로는 호출할 수 없다. 편성 관리자 API(`API-HD-006~008`·`012`)는 2026-12-02 제거했다.
- `API-HD-019~022` 는 PLAN-HD-006(Web Push)이며 라우터는 `apps/api/app/modules/hoondok/notify/notifications_router.py` 다. `API-HD-021` 의 409 `PUSH_DISABLED` 도 `ErrorResponse` 형식이다.
- `API-HD-009~011` 은 2026-09-19 PLAN-HD-002 W0-B 에서 확정했다(정성 기간·월 기록·계정 삭제). 모두 `hoondok_token` 이며 상태 변경(POST·DELETE)은 `X-Requested-With` 가 없으면 403.

---

## API-HD-001 `GET /hoondok/today` (Phase 1)

오늘(KST) 편성된 말씀 1건을 돌려준다. 없거나 철회됐으면 대체 콘텐츠를 만들지 않고 상태만 알린다(AC-016-04).

### 요청

```
GET /hoondok/today
```

파라미터 없음.

### 응답 (200 OK) — 항상 200

```json
{
  "date": "2026-09-17",
  "status": "available",
  "reading": {
    "id": "6f1c…",
    "reading_date": "2026-09-17",
    "title": "참사랑은 직단거리를 갑니다",
    "body": "…",
    "speaker": "참아버님",
    "spoken_on": "1987-03-01",
    "work_title": "천성경",
    "edition": "최종본 2012년~",
    "authority_grade": "O1",
    "review_status": "reviewed",
    "estimated_minutes": 3
  }
}
```

| 필드 | 타입 | 설명 |
|---|---|---|
| `date` | string | 서버가 계산한 KST 오늘 |
| `status` | `"available"` \| `"none"` \| `"withdrawn"` | `none` = 편성 없음, `withdrawn` = `review_status=withdrawn` |
| `reading` | object \| null | `status=available` 일 때만 non-null. `source_note`·`chunk_id`·타임스탬프는 노출하지 않는다 |

`reading` 필드는 `ENT-HD-002` 의 공개 컬럼과 같다.

### 오류

- 없음(DB 장애는 500).

### 화면 규칙

- `available`: 홈 말씀 카드 + 훈독하기 본문·출처 줄(화자·날짜·저작물·판본·등급 배지). `unverified` 검수 상태는 배지로 그리지 않는다(2026-12-13 — 등급 배지 옆 "확인되지 않음" 이 모순으로 읽혔다).
- `none` · `withdrawn`: 대체 말씀 없이 "오늘은 정해진 말씀이 없어요"(철회는 "오늘 말씀이 철회됐어요") 상태만 말하고, 이어 읽을 기록이 있으면 이어 읽기, 없으면 말씀 서고를 첫 행동으로 둔다. 홈은 함께 읽기 카드를 그리지 않는다.

---

## API-HD-002 `POST /hoondok/auth/signup` (Phase 2) — 종료

**2026-11-13 이메일·비밀번호 가입을 닫았다.** 요청 본문과 무관하게 항상 **410** `{ error_code: "PASSWORD_SIGNUP_CLOSED", message, request_id }`(`ErrorResponse`)이며 계정·쿠키를 만들지 않는다. 계약 호환을 위해 기존 요청 스키마(`{ email, password, display_name }`)와 201 응답 선언은 OpenAPI 에 `deprecated` 로 남는다. 새 계정은 구글 로그인(API-HD-066)으로만 만든다.

**제한 베타 게이트 — 제거(2026-12-18):** 초대 코드 게이트(`HOONDOK_INVITE_CODE`, `invite_code` 필드, 403 `INVITE_REQUIRED`, 콜백 `error=invite_required`)를 지웠다. 운영에서는 꺼져 있었다. 구글 신규 가입은 초대 코드 없이 된다.

상태 변경 요청(login·logout·start·수단 해제)은 `X-Requested-With: XMLHttpRequest` 헤더가 없으면 403(CSRF). 생성 SDK 가 POST·DELETE 에 자동 부착한다. 예외로 GET 콜백은 이 헤더를 요구하지 않고 `state` 로 CSRF 를 막는다(API-HD-066).

## API-HD-003 `POST /hoondok/auth/login` · `logout` · `GET /hoondok/auth/me` (Phase 2)

- login — **deprecated**: 구글 로그인 도입 전에 이메일·비밀번호로 가입한 기존 계정이 구글을 연결하기 위한 임시 경로다. `{ email, password }` → 200 `{ user }` + 쿠키. 401 자격 불일치(이메일 존재 여부·소프트 삭제 여부·비밀번호 없는 계정을 구분하지 않는다). 비밀번호가 없는 계정(구글 전용·연결 후 비밀번호가 지워진 계정)은 항상 401 이다. 제거는 카카오 로그인 도입 뒤 별도 변경이다.
- logout: 204 + 쿠키 만료. 만료·무효 토큰으로도 로그아웃할 수 있게 인증을 요구하지 않는다.
- me: 200 `{ user }`, 401 미인증(쿠키 없음·무효·`aud≠hoondok`·`sv` 불일치·미존재·삭제 계정). 웹 `features/identity/` 게이트가 401 을 받으면 웹 화면 `/onboarding?returnTo=` 로 보낸다(웹 루트 = 훈독, `DEC-PWA-026`).
- `user` 는 `{ id, email, display_name, login_methods }` 다(login·me 공통). `login_methods` 는 `[{ provider, identity_id, email, linked_at }]` 이며 비밀번호가 있으면 `provider="password"`(`identity_id`·`linked_at` 은 null)가 맨 앞에 오고, 이어서 연결된 제공자 계정이 온다.
- 토큰: JWT `aud="hoondok"`, 서명 키는 `ADMIN_JWT_SECRET` 공유. 클레임 `sv` 는 `users.session_version` 이며 DB 값과 다르면 401 이다(없으면 0 — 이 변경 이전 발급 토큰 호환). 로그인 수단을 연결·해제하면 값이 올라 다른 기기·옛 토큰이 끊기고, 그 응답이 새 `hoondok_token` 쿠키를 재발급해 현재 브라우저만 로그인이 유지된다. `admin_token`(aud 없음)은 훈독 디코더가 aud 를 명시 검사해 거부하고, 훈독 토큰은 admin 디코더가 `Invalid audience` 로 거부한다.

## API-HD-004 `GET /hoondok/me/summary` (Phase 2)

200 `{ today: { read, pray, study, meditate }, streak_days, best_streak_days, total_days, week: [{ date, done }] × 7 }`. 401 미인증.

- `today.*` 는 오늘(KST) 종류별 완료 여부. `streak_days`·`best_streak_days`·`total_days`·`week[].done` 은 **별이 켜진 날 기준**이다. 별 기준(`practice/stars.py` `star_condition()`): `meditate`(네 단계 훈독, 새김+기도를 마친 날만 기록)와 `study`(말씀 읽음)는 같은 날 한 번만 세고, `read`(훈독하기)는 날짜가 전환일(ENT-HD-040 `star_meditate_only`) 이하일 때만 센다. 전환일 행이 없으면 세 종류 모두 센다(2026-12-17, 이전 2026-12-03~ 세 종류 중 하나, 그 전 `read` 만). 값은 `mission_logs` 에서 매번 계산하고 저장하지 않는다(`hoondok/streak.py`).
- `streak_days`: 오늘 완료면 오늘부터, 아니면 어제부터 거슬러 센다(오늘 아직 안 읽었다고 연속이 끊기지 않는다). 편성이 있는데 읽지 않은 날에서 끊긴다.
- 편성 없는 날(`daily_readings` 행 없음·`withdrawn`)은 `streak_days`·`best_streak_days` 에서 건너뛴다 — 읽지 않았어도 끊지 않고 늘리지도 않는다. 읽은 날은 편성 여부와 상관없이 센다(정성 진행자는 빈 날에도 정성 말씀을 읽는다) `[가정]`.
- `week`: 일요일 시작 7칸(2026-12-17, 이전 월요일 시작 — `clock.week_start`), 홈 요일 스트립과 같은 순서.

## API-HD-005 `POST /hoondok/missions/{kind}/complete` (Phase 2)

`kind ∈ {read, pray, study, meditate}`(경로 파라미터 Literal). 201 `{ mission_date, kind, completed_at }`. 409 같은 날 같은 kind 재요청(unique 제약, 본문 `"오늘은 이미 완료했어요"`). 401 미인증(`admin_token` 만 있는 브라우저도 401, 회귀 테스트). 422 알 수 없는 kind. 403 `X-Requested-With` 헤더 없음.

날짜 파라미터가 없고 서버가 `today_kst()` 로 `mission_date` 를 정하므로, 비로그인 체크의 소급 기록(AC-016-02)은 구조상 **당일만** 가능하다. 로그인 사용자의 `meditate` 는 진행 전체(단계·밑줄·고른 답·적은 글·마침)를 서버에 둔다(`API-HD-094`, 웹 전환은 후속 PR). 마친 진행을 저장하면 서버가 같은 트랜잭션에서 오늘 `meditate` 완료를 남긴다.

---

## API-HD-006~008 · API-HD-012 편성 관리자 — 제거

2026-12-02 관리자 훈독 편성 화면과 함께 제거했다. 홈 편성 보드는 `DEC-PWA-030`(2026-11-25)에서 이미 내렸다.
`daily_readings` 테이블과 공개 `API-HD-001`은 남아 있다. read 미션·연속일 skip 이 아직 이 테이블을 읽기 때문이다(`/read` 화면은 2026-12-17 홈으로 합쳤다). 편성 행은 로컬·E2E 시드(`seed_daily_readings.py`)로만 만든다. 후보 추출 순수 로직(`content_admin/candidates.py`)은 정성 본문이 계속 쓴다.

---

## API-HD-009 `GET · POST · DELETE /hoondok/me/jeongseong` (W0-B)

정성 기간(1~365일, 웹 프리셋 7·21·40일) — 사용자당 진행 중(`active`) 1건. 진행률은 저장하지 않고 `mission_logs` 의 `read` 완료일에서 매번 계산한다(`hoondok/jeongseong.py`, [ENT-HD-004](../domain/hoondok-entities.md)). 인증 `hoondok_token`, POST·DELETE 는 `X-Requested-With: XMLHttpRequest` 없으면 403.

### GET — 진행 중인 기간 + 진행률

```
GET /hoondok/me/jeongseong
```

응답 200 `{ period: JeongseongPeriodResponse | null, last_ended: JeongseongLastEnded | null }`.

```json
{
  "period": {
    "id": "6f1c…",
    "topic": "감사",
    "resolution": "날마다 감사로 시작하기",
    "duration_days": 21,
    "started_on": "2026-09-19",
    "reminder_time": "06:00:00",
    "status": "active",
    "progress": {
      "end_on": "2026-10-09",
      "done_days": 1,
      "missed_days": 0,
      "remaining_days": 20,
      "percent": 5,
      "state": "active"
    }
  },
  "last_ended": null
}
```

| 필드 | 설명 |
|---|---|
| `resolution` | 나의 각오. 없으면 null. **본인 응답에만** 담는다 — 모임·가족·관리자 응답에는 없다 |
| `status` | DB 저장 상태 `active` (응답에 나오는 기간은 항상 active) |
| `progress.end_on` | `started_on + (duration_days - 1)`, 양끝 포함 |
| `progress.state` | 오늘(KST) 기준 `upcoming`(시작 전) · `active` · `completed`(계산값, 저장 안 함) |
| `progress.done_days` | `[started_on, min(today, end_on)]` 중 별이 켜진 날 수(API-HD-004 와 같은 별 기준, 2026-12-17 이전 `read` 완료일) |
| `progress.missed_days` | `[started_on, min(today-1, end_on)]` 중 미완료일 수 — **오늘은 밀린 날이 아니다** |
| `progress.remaining_days` | `max(end_on - today, 0)` |
| `progress.percent` | `done_days / duration_days × 100` 정수 반올림(half-up) |

`active` 인데 `end_on < today` 면 이 요청이 `status=completed` · `ended_at` 을 기록하고 `period: null` 을 돌려준다(별도 배치 없음). 진행 중인 기간이 없으면 `period: null`. 401 미인증.

`last_ended` `{id, topic, resolution, duration_days, started_on, end_on}` 은 마무리 카드용이다. `period` 가 null 일 때만 채운다. 가장 최근에 끝난 기간(`ended_at` 순)이 `completed` 이고 그 `end_on` 이 `오늘(KST) - 7` 이후일 때만 주고, 가장 최근에 끝난 기간이 `abandoned`(그만두기)면 null 이다. 진행 중·예정 기간이 있어도 null 이다. 완료한 날 수·진행률은 보내지 않는다 — 빠진 날을 계산할 수 없게 한다.

### POST — 시작

본문 `JeongseongCreate`:

| 필드 | 규칙 |
|---|---|
| `topic` | 1~40자, 앞뒤 공백 제거 후 검사 |
| `duration_days` | `1`~`365` 정수(웹은 프리셋 7·21·40 + 접힌 "직접 정하기"). 범위 밖·소수는 422 |
| `started_on` | 선택. 생략 시 오늘(KST). **오늘 ~ 오늘+30** 밖이면 422. 오늘보다 늦으면 `progress.state=upcoming` 이고 웹은 "예정"으로 보인다 |
| `reminder_time` | 선택 `HH:MM[:SS]`. 표시용 — 푸시는 Phase 4 |
| `resolution` | 선택. 앞뒤 공백 제거 후 0~50자, 비면 null 로 저장. 51자면 422. 수정 API 는 없다 |

201 `JeongseongPeriodResponse`(위 `period` 와 같은 형태). 409 이미 진행 중(`"이미 진행 중인 정성 기간이 있어요"`, 선조회 + 부분 unique IntegrityError 폴백) · 422 검증 · 403 CSRF · 401 미인증. 끝난 기간이 남아 있으면 GET 과 같이 `completed` 로 정리한 뒤 새로 만든다.

### DELETE — 그만두기

204, 진행 중인 기간을 `status=abandoned` · `ended_at` 으로 바꾼다(행은 남는다). 404 진행 중인 기간 없음(끝난 기간은 `completed` 로 정리되므로 404) · 403 CSRF · 401 미인증.

## API-HD-010 `GET /hoondok/me/history?month=YYYY-MM` (W0-B)

한 달의 날마다 `read` 완료 여부. 나의 정원 월 캘린더용.

```
GET /hoondok/me/history?month=2026-09
```

| 파라미터 | 기본 | 규칙 |
|---|---|---|
| `month` | 오늘(KST)의 월 | `^\d{4}-(0[1-9]\|1[0-2])$`. 형식 위반 422, 연도 `2020` ~ 올해+1 밖 422 |

응답 200 `{ month: "2026-09", days: [{ date, done }] × 그 달의 일수 }`(`calendar.monthrange`, 윤년 반영). `done` 은 API-HD-004 와 같은 별 기준(`star_condition()`)이며 미래 날은 항상 `false`. `days[].date`·`done` 은 API-HD-004 `week[]` 와 같은 `WeekDay` 스키마다. 401 미인증.

## API-HD-011 `DELETE /hoondok/auth/me` (W0-B)

"내 데이터 삭제 — 기록을 모두 지워요". 인증 `hoondok_token` + `X-Requested-With`. 사용자 웹에는 이 API 를 부르는 화면이 없다 — 삭제 요청은 개인정보 처리방침의 이메일로 받아 운영자가 처리한다.

```
DELETE /hoondok/auth/me
```

204 + `Set-Cookie: hoondok_token=; Max-Age=0`. 서버는 한 트랜잭션으로:

1. 본인 `mission_logs` · `jeongseong_periods` **하드 삭제**
2. `users.deleted_at = now`, `users.email = "deleted:{id}"` 로 익명화 — 같은 주소로 다시 가입할 수 있다(unique 인덱스 충돌 없음). `display_name` 은 빈 문자열로 비운다
3. 본인 `user_identities` **하드 삭제**, `users.password_hash = NULL` — 같은 구글 계정으로 다시 가입할 수 있고 비밀번호 해시가 남지 않는다

이후 `GET /hoondok/auth/me` 는 401(`get_optional_user` 가 `deleted_at` 사용자를 거른다), 이미 발급된 토큰도 같은 이유로 무효다. 로그인은 익명화된 이메일로 찾을 수 없어 401. 401 미인증 · 403 CSRF. 물리 삭제 주기(`[가정: 30일]`)는 비범위.

레이어: identity **service** 는 hoondok 을 import 하지 않는다(의존 주입은 `identity/dependencies.py` 의 `get_user_data_purgers` 한 곳). `IdentityService.delete_account(user, purgers)` 가 `UserDataPurger` Protocol(`delete_for_user`) 목록을 받고, `identity/dependencies.py get_user_data_purgers` 가 `MissionLogRepository`·`JeongseongRepository` 를 같은 세션으로 주입한다. purger 는 커밋하지 않고 `UserRepository.save` 의 커밋에 묶인다.

## API-HD-066 구글 로그인 시작과 콜백 — `POST · GET /hoondok/auth/oauth/{provider}/…` (구글 로그인)

`provider` 는 `google`·`kakao` 다(OIDC Authorization Code + PKCE S256). 구글 범위는 `openid email profile` 이고, 카카오는 콘솔의 동의항목을 따르며 이메일 인증 여부를 userinfo 로 확인한다. 두 제공자의 계정은 합치지 않는다. 제공자별 client id·secret(`HOONDOK_GOOGLE_CLIENT_ID`·`HOONDOK_GOOGLE_CLIENT_SECRET`, `HOONDOK_KAKAO_CLIENT_ID`·`HOONDOK_KAKAO_CLIENT_SECRET`)이 **둘 다** 설정돼야 켜지고, 아니면 start 는 404 `OAUTH_PROVIDER_UNAVAILABLE`, callback 은 302 `error=failed` 이다. 운영(`ENVIRONMENT=production`)에서 하나라도 켜져 있으면 `WEB_FRONTEND_URL` 은 `https://` 여야 기동한다. `redirect_uri` 는 `{WEB_FRONTEND_URL}/api/backend/hoondok/auth/oauth/{provider}/callback` 로 고정이다.

### `POST /hoondok/auth/oauth/{provider}/start`

요청 `{ intent: "login" | "link", return_to?, password? }` + `X-Requested-With`. 응답 200 `{ authorization_url }` + `Set-Cookie: hoondok_oauth`(아래) + `Cache-Control: no-store`. 브라우저는 `authorization_url` 로 이동한다.

- `intent=login`: 세션이 없어도 된다. `intent=link`: 로그인 세션이 필요하며 흐름이 그 사용자에 묶인다.
- `return_to`: 서버가 검증한다. 같은 origin 의 절대 경로만 허용하고(512자 초과·제어 문자·`//`·`\` 시작·`/onboarding*` 는 `/`), 옛 `/hoondok` 접두는 뗀다.
- `password`: `intent=link` 이고 계정에 비밀번호가 있을 때만 쓴다(재확인). 구글 전용 계정은 보내지 않는다.
- 오류: 404 `OAUTH_PROVIDER_UNAVAILABLE` · 401 `{ detail }`(`intent=link` 인데 세션 없음) · 401 `REAUTH_REQUIRED`(비밀번호 계정의 link 에서 `password` 없음·불일치) · 403 CSRF · 429(로그인과 같은 요율 제한, 재확인 실패도 센다). `OAUTH_PROVIDER_UNAVAILABLE`·`REAUTH_REQUIRED` 는 `ErrorResponse{ error_code, message, request_id }` 이고 세션 없는 401 은 기존 `{ detail }` 이다.

### `GET /hoondok/auth/oauth/{provider}/callback`

제공자가 브라우저를 돌려보내는 곳이다. **항상 302** 이며 본문·JSON 오류를 내지 않는다. 위치는 `{WEB_FRONTEND_URL}/onboarding/done?status=<값>[&returnTo=<경로>]` 또는 `…/onboarding/done?error=<값>` 이다. 응답은 흐름 쿠키를 지우고 `Cache-Control: no-store`·`Referrer-Policy: no-referrer` 를 싣는다. 접근 로그에는 `code`·`state` 쿼리를 남기지 않는다(API·web 모두).

| 결과 | 값 | 뜻 |
|---|---|---|
| `status` | `signed_in` | 이미 연결된 구글 계정으로 로그인. 세션 쿠키 발급 |
| `status` | `created` | 새 계정 생성. 세션 쿠키 발급 |
| `status` | `linked` | 로그인 계정에 구글 연결. 새로 연결했을 때 `session_version` 을 올리고 세션 쿠키를 재발급한다. 이미 같은 계정에 연결된 구글이면 변경 없이 `linked` |
| `error` | `failed` | 흐름 쿠키 없음·위조·만료, 제공자 불일치, `state` 불일치, `code` 없음, 코드 교환·ID token 검증 실패, 요율 제한 등 그 밖의 모든 실패. 흐름 검증에서 걸러지면 제공자를 호출하지 않는다 |
| `error` | `cancelled` | 제공자가 `error` 를 돌려줌(사용자가 동의 화면에서 취소) |
| `error` | `email_unverified` | 구글이 이메일을 인증됨으로 보증하지 않음 |
| `error` | `email_exists` | 같은 이메일의 기존 계정이 있어 새 계정을 만들지 않음. 이메일로 병합하지 않는다 |
| `error` | `already_linked` | 그 구글 계정이 다른 훈독 계정에 연결돼 있음. 수단을 옮기지 않는다 |
| `error` | `provider_linked` | 이 계정에 이미 다른 구글 계정이 연결돼 있음 |
| `error` | `session_mismatch` | link 흐름에서 지금 세션이 start 때의 사용자와 다르거나 세션이 없음 |

판정 순서: 이미 연결된 신원이면 로그인(link 흐름이면 같은 계정인지 확인) → 아니면 link 흐름은 현재 계정에 연결, login 흐름은 새 계정(초대 게이트 → 이메일 중복 순). 연결하면 `users.password_hash` 를 NULL 로 지우고 `session_version` 을 올린다. 구글이 확인한 이메일이 계정 `email` 과 같고 권위 있는 주소(`gmail.com` 또는 이메일 도메인과 같은 Workspace `hd`)일 때만 `users.email_verified_at`·`email_verified_by` 를 기록한다.

### 쿠키·CSRF 규칙

- 흐름 쿠키 `hoondok_oauth`: HttpOnly, `SameSite=Lax`(구글에서 돌아오는 최상위 GET 에 실려야 한다), `Path=/`, `Secure` 는 `COOKIE_SECURE`, 수명 10분. 값은 `ADMIN_JWT_SECRET` 로 서명한 JWT(`aud="hoondok-oauth"`)이며 `state`·`nonce`·PKCE verifier·제공자·`intent`·`return_to`·link 대상 사용자·초대 통과 여부를 담는다. `hoondok_token`·`admin_token` 과 서로 통용되지 않는다.
- GET 콜백은 `X-Requested-With` 헤더를 보낼 수 없으므로 헤더 대신 **`state` 쿼리와 흐름 쿠키의 `state` 를 상수 시간 비교**해 CSRF 를 막는다. link 는 start 때의 세션 사용자와 콜백 때의 세션 사용자가 같아야 한다(`session_mismatch`).
- 세션 쿠키 `hoondok_token` 은 `sv` 클레임으로 `users.session_version` 과 대조한다([API-HD-003](#api-hd-003-post-hoondokauthlogin--logout--get-hoondokauthme-phase-2)). 연결·해제는 값을 올려 다른 기기·옛 토큰을 끊고, 같은 응답에서 쿠키를 재발급한다.
- 비밀번호 계정이 구글을 연결하려면 start 에서 비밀번호를 다시 확인한다(`REAUTH_REQUIRED`). 탈취된 세션으로 구글을 붙여 계정을 가로채지 못하게 하는 장치다.

## API-HD-067 `DELETE /hoondok/auth/identities/{identity_id}` (구글 로그인)

로그인 수단 해제. 인증 `hoondok_token` + `X-Requested-With`. 204 + 새 `hoondok_token` 쿠키(`session_version` 이 올라가므로 다른 기기·옛 토큰은 끊기고 현재 브라우저만 유지). 404 `IDENTITY_NOT_FOUND`(없거나 남의 로그인 수단 — 구분하지 않는다) · 409 `LAST_LOGIN_METHOD`(해제하면 남는 수단이 없음. 비밀번호도 수단으로 센다) · 401 미인증 · 403 CSRF. 사용자 행을 잠근 뒤 판정해 동시 해제로 계정이 잠기지 않는다. 비밀번호 수단(`provider="password"`)은 이 API 로 해제할 수 없다.

---

## API-HD-068 `PATCH /hoondok/auth/me` (구글 로그인)

표시 이름 변경. 구글 가입은 구글 계정 이름을 `display_name` 에 넣으므로, 웹은 가입 직후 `/onboarding/name` 에서 이 이름을 확인·수정하게 하고 설정에서도 바꿀 수 있게 한다. 인증 `hoondok_token` + `X-Requested-With`.

```
PATCH /hoondok/auth/me
{ "display_name": "..." }
```

200 `{ user }`(API-HD-003 과 같은 `UserEnvelope`). `display_name` 은 앞뒤 공백을 지운 뒤 1~64자이며 아니면 422. 로그인 수단 변경이 아니므로 `session_version` 을 올리지 않고 쿠키도 다시 발급하지 않는다. 401 미인증(인증 뒤 삭제된 계정 포함) · 403 CSRF.

## 훈독 AI 질문 — `POST /hoondok/ask/stream` · `/hoondok/me/asks*` (API-HD-059~061, DEC-PWA-025)

AI 질문 화면은 로그인 필수다. 답은 훈독 전용 SSE `POST /hoondok/ask/stream` 으로 받고, 질문·답은 **계정에만** 보관한다(기기 `localStorage` 기록은 쓰지 않는다). 라우터는 `apps/api/app/modules/hoondok/ask/asks_router.py`, 호출부는 `apps/web/src/features/hoondok/ask/ask-stream.ts`·`asks-api.ts` 다.

### API-HD-059 `POST /hoondok/ask/stream`

- 요청 `{ query, session_id?, answer_mode?, public_question_id? }`. 봇(`chatbot_id`)은 서버가 정한다(`HOONDOK_ASK_CHATBOT_ID = "all"`). `session_id` 가 있으면 이어 묻기이며, 이 계정의 AI 질문 대화가 아니면(남의 것·시연 챗 세션·없는 id) 403 `SESSION_FORBIDDEN`. `answer_mode` 가 없으면 서버가 자동으로 고른다.
- 응답은 `/chat/stream` 과 같은 SSE 이벤트 계약(`chunk` → `sources` → `done`)이다. 답은 기존 RAG·safety·출력 필터 파이프라인을 그대로 지난다. `sources` 이벤트의 `answer_mode` 는 실제 적용된 모드다.
- **하루 횟수**: KST 05시 기준 하루 5회(`HOONDOK_ASK_DAILY_LIMIT`, 기본 5), 이어 묻기도 1회로 센다. 초과는 429 `ASK_DAILY_LIMIT` — `ErrorResponse.details{limit, used, remaining, resets_at}` + `Retry-After` 헤더. 빈 질문·1000자 초과·차단 패턴(400 `INPUT_BLOCKED`)은 차감 전에 거절하고, 첫 이벤트 전에 실패하면(4xx·5xx) 차감을 되돌린다.
- `public_question_id`(공개 질문 slug, 16자 이하): 새 대화(`session_id` 없음)의 답이 계정에 기록되면 그 공개 질문의 `ask_count` 를 계정당 1회 올린다. 클라이언트가 보낸 id 는 질문 문장과 대조하지 않는다(다른 질문 문장으로 올려도 세어지므로 하루 질문 한도가 상한이다). 이어 묻기·답 전 실패·기록 실패(차감 취소)·없는/비공개 id 는 세지 않고 질문 흐름도 막지 않는다.
- **공유 캐시 미사용**: 비공개 질문이라 공유 시맨틱 캐시에 저장·조회하지 않는다. 로그에는 질문 원문 대신 지문만 남긴다.
- `sources` 가 0건이면 서버가 `sources` 이벤트의 `unsourced` 로 답의 종류를 알린다: `doctrine`(해설 기준으로 답함 — 웹은 "해설 기준으로 답했어요" 를 표시), `notice`(AI 소개 고정 안내·마음 돌봄 답 — 표시 없이 보임), `null`(답을 찾지 못함·거절, 이 값이 생기기 전 기록). 웹은 `sources` 가 0건이고 `null` 이면 답을 보이지 않고 "확인할 수 없음" 으로 끝낸다(AC-017-01·04). 출처 0건 답은 공개 신청할 수 없다. `sources` 항목은 표시명·권·본문만 주고 화자·판본·권위 등급은 주지 않는다(AC-017-02). `sources` 는 답이 인용한 문단만 담고 `citation_number` 가 답 본문의 `[n]` 이다(유효한 인용이 없으면 앞 3개, 번호 도입 전 기록은 null = 배열 순서). 웹은 번호가 건너뛰어 보이지 않게 본문의 `[n]` 과 카드 번호를 카드 순서(1부터)로 바꿔 보인다.
- 오류: 401 미인증 · 400 `INPUT_BLOCKED` · 403 `SESSION_FORBIDDEN` · 429 `ASK_DAILY_LIMIT`·`RATE_LIMIT_EXCEEDED`.

### API-HD-060 `GET · PATCH · DELETE /hoondok/me/asks*`

- `GET /hoondok/me/asks?limit=`(기본 50·최대 100) → `{items[{id, question, answer_mode, turn_count, saved, public_id, public_status, created_at, last_at}]}` 최근 활동순. `id` 는 `session_id` 다(이어 묻기에 그대로 보낸다).
- `GET /hoondok/me/asks/{session_id}` → `{id, saved, created_at, turns[{message_id, question, answer_md, answer_mode, sources, suggested_followups, unsourced, public_id, public_status, created_at}]}`. `message_id` 로 공개 신청(API-HD-055)한다.
- `PATCH` `{saved}` 저장 표시. `DELETE` 는 대화와 그 질문·답 기록을 지운다(204). 공개 신청 복사본은 남으므로 API-HD-056 으로 따로 내린다.
- 본인 것만 다룬다. 남의 것·없는 것은 구분 없이 404.

### API-HD-061 `GET /hoondok/me/asks/quota`

- `{limit, used, remaining, resets_at}` — 오늘(KST) 남은 횟수. `resets_at` 은 다음 KST 05:00(+09:00).

---

## 결정 기록

| 날짜 | 결정 | 상태 |
|---|---|---|
| 2026-09-16 | 5 API 로 축소. `today` 는 항상 200 + `status` 로 부재를 표현 | 확정 · 계획 §1-8 |
| 2026-09-16 | 훈독 인증 쿠키 `hoondok_token`, `aud="hoondok"`. `admin_token` 미사용 | 확정 · 계획 §1-4 |
| 2026-09-16 | API-HD-002·003 확정: `consent_version` 미수집, 만료 7일, CSRF 헤더, logout 무인증, 401 문구 단일 | 확정 · Phase 2 sub-PR A |
| 2026-09-16 | API-HD-004·005 확정: 연속일·week 는 `read` 기준, 오늘 미완료 시 어제부터 집계, 소급은 당일만 | 확정 · Phase 2 sub-PR B |
| 2026-09-19 | API-HD-006~008 신설(편성 admin). 관리자 블록·CSRF, DELETE 없음(철회 = `withdrawn`), 기본 범위 오늘~+14일, `seed_daily_readings.py` 는 로컬·E2E 한정 | 확정 · Phase 3 sub-PR A |
| 2026-09-19 | API-HD-002 제한 베타 게이트: `invite_code` 선택 필드 + `HOONDOK_INVITE_CODE` 설정 시 403 `INVITE_REQUIRED`(ErrorResponse, 409 보다 먼저), 미설정이면 무시. 계약은 선택 필드 추가만(하위 호환) | 확정 · Phase 3 sub-PR F |
| 2026-09-19 | API-HD-009~011 신설: 정성 기간(사용자당 active 1건·진행률 계산·끝난 기간은 읽는 시점에 completed·DELETE 는 abandoned), 월 기록(`month` 패턴·2020~올해+1), 계정 삭제(훈독 기록 하드 삭제 + `deleted_at` + 이메일 익명화·재가입 허용). `percent` 는 half-up 반올림 | 확정 · PLAN-HD-002 W0-B |
| 2026-09-19 | 훈독 AI 질문은 **신규 엔드포인트 없이** `POST /chat/stream` 재사용. 백엔드·스키마 무변경이며 무기억(`session_id` 미전송)과 근거 게이트만 클라이언트에 둔다 | 확정 · PLAN-HD-002 W2 |
| 2026-09-19 | 질문 봇은 슬러그 `all` 고정(`HOONDOK_ASK_CHATBOT_ID`). 전용 봇·프롬프트 미정이라 상수 1줄로 교체 가능한 형태로 둔다 | `[확인 필요]` · PLAN-HD-002 W2 |
| 2026-09-20 | API-HD-012 신설(편성 후보 검색). **추출형 채택 · 생성형 초안 기각** — 병목은 본문 생산이 아니라 코퍼스에서 고르는 일이고, 생성형은 결정 5(대체 생성 없음)를 뒤집는 데다 교리 recall 이 42~56%로 낮다. 본문 원문 유지·`chunk_id` 기록·등급 `R` 기본 | 확정 · PLAN-HD-003 |
| 2026-09-23 | API-HD-023~028 신설(말씀 서고 3계층·읽기 기록). 목차 경로는 `/hoondok/sections/{volume}` — `/hoondok/words/{volume:path}` 가 greedy 라 하위 경로를 쓸 수 없다. `API-HD-014` 에 `works[]`, `API-HD-016` 에 `section` 파라미터·필드, `content_rights` 에 `chunk_count` 를 **추가만** 했다(하위 호환). 기록은 로그인 필수, 읽기는 공개 | 확정 · PLAN-HD-007 트랙 A |
| 2026-09-23 | API-HD-015·016 항목에 `display_text` 추가(하위 호환). 원본 `text` 는 유지하고 표시할 때만 정리한다 — Qdrant 재적재·재임베딩 없음 | 확정 · PLAN-HD-008 트랙 A |
| 2026-09-22 | API-HD-019~022 신설(Web Push). VAPID 미설정이면 구독 자체를 409 `PUSH_DISABLED` 로 거절(조용히 저장하지 않음), `endpoint` unique + 소유 이전, `read_time` 은 `HH:MM` 문자열·KST 고정, 설정 PUT 은 전체 교체. 발송기는 sub-PR B | 확정 · PLAN-HD-006 sub-PR A |
| 2026-09-28 | API-HD-020 에서 알림 문구 수준 필드(중립·신앙) 제거 — 오버 스펙, 알림 문구는 중립 문구 하나. PUT 에 옛 필드가 오면 422 대신 버린다 | 확정 · PLAN-HD-006 §8 |
| 2026-09-29 | API-HD-004 연속일은 편성 없는 날(행 없음·철회)을 건너뛴다(S1) — 운영 공백이 사용자 연속을 0 으로 만들지 않게. 응답 스키마 변경 없음 | 확정 · C3 편성 공백 |
| 2026-09-29 | API-HD-009 GET 에 `last_ended` 추가(하위 호환). 마친 정성은 주제·각오·기간만 돌려주고 완료한 날 수는 보내지 않는다 — 빠진 날을 드러내지 않는다. 가장 최근에 끝난 기간이 그만둔 기간이면 마무리 카드가 없다 | 확정 |
| 2026-09-29 | API-HD-009 에 `resolution`(나의 각오, 선택 50자) 추가 — 새 자유 텍스트라 본인 응답에만 담고 모임·가족·관리자 응답에는 넣지 않는다. 수정 API 없음, 계정 삭제 시 기간과 함께 삭제 | 확정(사용자 승인) |
| 2026-09-29 | C1 기록 화면(정원 '나의 기록'·`/hoondok/records`)은 형광펜·노트를 API-HD-053 에서 읽는다(북마크는 API-HD-026 `excerpt=true`). 수의 상한은 목록마다 따로(형광펜 500·북마크 200)라 한쪽이 차도 다른 쪽 수는 그대로다. 원문이 막힌 권을 가리려고 API-HD-053 에 `readable` 을 추가했다(하위 호환) | 확정 · `readable` 기준 `[가정]` |
| 2026-11-02 | 호출처가 없는 API-HD-026(단락 표시)·API-HD-046(오늘 훈독 단락 낭독)을 제거. `passage_marks` 테이블·행은 삭제 결정 전까지 보존 | 확정 |
| 2026-11-04 | 모임 API-HD-030~043(공식 정성 042 포함)과 가입의 모임 코드 대체 통과를 제거하고 모임 테이블 5개를 drop(`DEC-PWA-027`). 익명 함께 읽기 숫자 API-HD-029 는 유지 | 확정(사용자 요청) |
| 2026-11-04 | 원문 뷰 "AI 설명"도 `POST /hoondok/ask/stream` 으로 옮겨 로그인·하루 횟수에 넣는다. 익명 `POST /chat`·`/chat/stream` 은 그 비용 상한을 우회하므로 관리자 게이트(`require_admin_gate`) 뒤로 닫았다(보안 점검) | 확정 |
| 2026-11-13 | 구글 로그인 도입(DEC-PWA-028): API-HD-002 가입은 410 `PASSWORD_SIGNUP_CLOSED`, API-HD-003 비밀번호 로그인은 기존 가입자의 구글 연결용 deprecated 임시 경로, `login_methods`·세션 버전 `sv` 추가, API-HD-066(start·callback)·067(수단 해제) 신설. 콜백은 항상 302·GET 은 `state` 로 CSRF 방어, 비밀번호 계정의 연결은 비밀번호 재확인. 초대 코드 게이트는 구글 신규 가입에 적용 | 확정 |
| 2026-11-14 | API-HD-068 표시 이름 변경 신설. 구글 가입 직후 이름 확인 화면과 설정의 이름 항목이 쓴다. 계약은 추가만(하위 호환) | 확정 |
| 2026-12-02 | API-HD-006~008·012 제거(관리자 편성 화면과 함께). `daily_readings`·API-HD-001 은 `/read`·연속일·푸시 대체가 정해질 때까지 유지 `[확인 필요]` | 확정 |
| 2026-12-03 | API-HD-073 관리자 오늘 운영 요약 신설. 관리자 `/dashboard` 를 챗봇 요약에서 훈독 송출 점검으로 바꾼다. 개수만 내보내고 송출 판정은 사용자 화면 규칙을 그대로 따른다. 계약은 추가만 | 확정 |
| 2026-12-09 | API-HD-074~077 신설. AI 훈독을 보관함(날짜 없는 콘텐츠)과 편성표(날짜마다 1건, 같은 글 반복 가능)로 나눈다. 콘텐츠의 공개/공개 내리기 API·`open_date`·`published` 응답 필드 제거(하위 호환 깨짐, 관리자 화면 함께 변경). API-HD-073 의 `unpublished`·`draft`·`ai_daily_unpublished` 를 없애고 `ai_daily_empty_days` 를 넣는다 | 확정 |
| 2026-12-11 | API-HD-016 구간을 20청크 고정에서 목차 칸 경계 기준 3청크 이하(약 5분)로 바꿨다. 칸 첫·마지막 구간은 `view_start`·`view_end` 로 목차 제목 줄에 맞춘다. `at`(청크 번호 → 구간)·`section_part`·`section_parts`·`next_page_size` 추가(하위 호환). `page` 번호가 가리키는 곳은 바뀐다. 표시 텍스트는 구간 첫 청크도 앞 청크와의 겹침을 자른다. API-HD-053 형광펜은 같은 구간 대신 4청크 이하 길이만 검사한다 | 확정 |
| 2026-12-11 | API-HD-016 `chunks[].hidden_starts` 추가(하위 호환) — 책 안 차례 쪽·찌꺼기·구분선 문단을 화면에서 감춘다. 장 제목 줄이 빠진 칸은 첫 "1절" 줄·차례 표지에서 시작한다 | 확정 |
| 2026-12-12 | API-HD-029 `missions`(미션별 익명 완료자 수) 추가(하위 호환). 기존 `count` 는 그대로 `read` 기준 | 확정(사용자 요청) |
| 2026-12-15 | API-HD-029 `any_count`·`any_is_shown`(STAR_KINDS 합집합 익명 수) 추가(하위 호환). `HOONDOK_TOGETHER_MIN_COUNT` 기본 10 → 3 | 확정(사용자 요청) |
| 2026-12-12 | API-HD-083~086 훈독 배경음 신설(공통 목록·관리자 업로드). 네 단계 훈독 화면에 배경음 설정을 둔다(이전 "배경음은 두지 않는다"를 바꾼다) | 확정(사용자 요청) |
| 2026-12-12 | API-HD-087~090 훈독 나눔 신설 — 네 단계 훈독을 마친 사용자가 고른 항목만 나누고, 같은 날 마친 로그인 사용자에게만 보인다(`DEC-PWA-031`) | 확정(사용자 요청) |
| 2026-12-13 | API-HD-091·092 저작물 표지 그림 신설. 관리자가 시리즈마다 1장 올리고, `API-HD-014` `works[].cover_url`·`API-HD-028` `items[].cover_url` 을 추가했다(하위 호환). 없으면 `null` 이고 화면은 글자 표지를 그린다 | 확정(사용자 요청) |
| 2026-12-14 | 7일 정성 1a API-HD-062~065 제거(쓰지 않는 기능, 운영 OFF·진행 기록 0건). `HOONDOK_PATHS_ENABLED` 삭제, 정성 기간 시작의 409 `PATH_RUN_ACTIVE` 삭제. 테이블 drop 은 별도 마이그레이션 | 확정(소유자 결정) |
| 2026-12-14 | API-HD-094 네 단계 훈독 기록 신설. 로그인 사용자의 진행 원본을 서버에 둔다(이전 "meditate 는 마친 사실만 보내고 고른 답·적은 글은 기기에만 둔다"를 바꾼다). 날짜는 서버가 정하고 오늘 편성 글만 받는다. 비로그인 진행은 로그인 직후 `source=guest` 로 한 번 올리고, 오늘 이미 마친 기록이 있으면 덮어쓰지 않는다. 마친 진행은 오늘 `meditate` 완료(API-HD-005 와 같은 행)를 함께 남긴다. 관리자 API 없음. API-HD-093 은 닫힌 PR(#522)이 먼저 쓴 번호라 건너뛴다 | 확정(사용자 요청) |
| 2026-12-15 | API-HD-095·096 지난 네 단계 훈독 목록·하루 보기 신설(읽기만, 테이블 변경 없음). 마친 기록만 보이고 본인 것만 준다 | 확정(사용자 요청) |
| 2026-12-15 | API-HD-097~099 정성 맺기 신설(ENT-HD-030). 기기에만 두던 맺기(한 줄·고른 책갈피·건네기/간직하기)를 계정에 둔다. 계약은 추가만 | 확정(사용자 요청) |
| 2026-12-15 | API-HD-100~106 나만의 모음 신설(ENT-HD-031·032). 받은 책갈피를 이름 붙인 모음에 담는다. 본인만 보고 공유·공개 없음, 개수 합계·순위 없음. API-HD-051 한 줄에 `collection_ids` 추가(계약은 추가만) | 확정(사용자 요청) |
| 2026-12-15 | API-HD-107~112 내 카드 신설(ENT-HD-029 칼럼 추가·ENT-HD-032 `meditation_record_id`). 네 단계 훈독 마침 화면에서 만든 카드(고른 문장·다짐 포함 여부)를 계정에 남기고 모음에 담는다. 본인만 보고 공유·공개 없음, 개수 합계 없음. API-HD-100 `covers[].kind`, API-HD-102 `items[].kind·added_at`·`meditation_items` 추가(계약은 추가만) | 확정(사용자 요청) |
| 2026-12-15 | API-HD-113~117 한 줄 기록 신설(ENT-HD-033). 오늘의 한 줄·마음 한 장 한 줄의 원본을 기기에서 계정으로 옮긴다(이전 "오늘의 한 줄은 서버로 보내지 않는다"를 바꾼다). 비로그인 탭 임시본·예전 기기 값은 로그인 뒤 `keep_existing` 으로 한 번 올려 서버 값을 덮지 않는다. 본인만 보고 관리자 API 없음 | 확정(사용자 요청) |
| 2026-12-15 | API-HD-118·119 읽음 표시 신설(ENT-HD-034). 목차 칸 읽음 표시(끝까지 읽은 단락 범위)의 원본을 기기에서 계정으로 옮긴다. 서버가 겹치거나 이어진 범위를 합치고 권마다 400개·사용자마다 최근 40권을 둔다. 웹은 모았다가 한 번에 보내고(2초 조용하면·페이지를 떠날 때), 실패해도 읽기를 막지 않고 다음에 다시 보낸다. 이어 읽기는 새 테이블 없이 기존 API-HD-025(`reading_positions`)를 원본으로 쓴다 — 이미 사용자·권마다 한 행이고 탈퇴 삭제에 들어 있으며 로그인 웹이 쓰고 있어서다. 비로그인 기기 값은 로그인 뒤 한 번 올리고(읽음 표시는 합집합, 이어 읽기는 더 최근 것) 지운다. 본인만 보고 관리자 API 없음 | 확정(사용자 요청) |
| 2026-12-15 | API-HD-120·121 화면 설정(ENT-HD-035)·API-HD-122~125 최근 검색(ENT-HD-036) 신설. 메뉴 즐겨찾기·사진 카드 모양·형광펜 마지막 색·최근 검색의 원본을 기기에서 계정으로 옮긴다 — 여러 기기에서 같게 보이고 여럿이 쓰는 기기에 남지 않게 한다. 설정은 사용자당 한 행(JSON), 최근 검색은 별도 표 — 한 개 지우기를 행 id 로 받아 검색어가 주소(접근 로그)에 실리지 않게 하고 중복을 unique 로 막는다. 최근 검색은 화면에만 쓰고 통계·추천에 쓰지 않으며 로그·오류 수집에 싣지 않는다. 비로그인 설정은 기기, 비로그인 최근 검색은 그 탭(sessionStorage)에만 두고 로그인 뒤 한 번 올려 지운다. 본인만 보고 관리자 API 없음 | 확정(사용자 요청) |
| 2026-12-15 | API-HD-126~128 맞춤 첫 말씀 답 신설(ENT-HD-037). 관심 주제·요즘 마음·읽는 때·분량의 원본을 기기에서 계정으로 옮긴다(이전 "맞춤 첫 말씀 답은 서버로 보내지 않는다"를 바꾼다) — PC·모바일에서 같은 맞춤이 보이게 한다. 신앙·마음은 민감해 화면 설정(ENT-HD-035)과 다른 표에 두고, 본인 화면의 맞춤에만 쓰며 로그·오류 수집·분석·통계·관리자 화면에 싣지 않는다. 책갈피 고르기 계산은 기기에 둔다. 비로그인 답은 기기에 두고 로그인 뒤 `source=device` 로 한 번 올린다(계정에 답이 있으면 계정 값 우선) | 확정(사용자 요청) |
| 2026-12-17 | 훈독 UX 결정(`DEC-PWA-032`~`041`) 반영. API-HD-129~133 공식 정성(ENT-HD-038)·API-HD-134 이번 주 책갈피 신설 — 확정 · 미구현(계획), 경로는 `[가정]`. 바뀔 기존 API: API-HD-009(사람당 진행 중 1건 → 종류별, 기간 7·21·40 + 직접 정하기 1~365일 `[가정]`, 공식 정성 연결), API-HD-029(`HOONDOK_TOGETHER_MIN_COUNT` 기본 3 → 10, `DEC-PWA-040`), API-HD-004 주 계산(월요일 → 일요일 시작), API-HD-047~051 하루 카드 → 주 1장(`card_receipts` 이관 `[확인 필요]`), API-HD-097~099 정성 맺기(`SCR-PWA-031·032` 대체 예정). 아침 알림 링크 `/read` → 홈 | 확정 · 미구현 |
| 2026-12-17 | 홈 훈독 판·`/read` 합침 구현(미머지, `DEC-PWA-032`·`034`). 별·연속일·이번 주·정성 일차(API-HD-004·API-HD-009 `done_days`·달력)·함께 읽기(API-HD-029 `count`=`any_count`)·관리자 훈독 완료 수·아침 알림 대상이 한 별 기준(`star_condition()`)을 쓴다 — `meditate` 는 언제나, `read`·`study` 는 전환일(ENT-HD-040) 이하만. 네 단계 훈독 기록(API-HD-094)은 새김(건너뜀 아님)+기도일 때만 `meditate` 미션을 남긴다. 아침 알림 링크 `/`. 응답 모양·엔드포인트는 그대로(`missions/read` 유지) | 확정 · 구현(미머지) |
| 2026-12-17 | API-HD-134 경로 확정, API-HD-135~137 신설(ENT-HD-039). 이번 주 책갈피 넣기·꽂기·지난 주들. 받은 기록(ENT-HD-020)은 그대로 두고 주 고정은 새 표에, 엮인 줄은 계산. 주 경계를 일요일 시작으로(API-HD-004). 계약은 추가만 | 확정 · 구현(미머지) |
| 2026-12-17 | 보내기 인사는 계기 순간의 한 문장(`DEC-PWA-042`). API 와 사진 카드 이미지 라우트, 받는 화면 `/c/{id}` 는 바뀌지 않는다 — 정성 마친 날·주일 접기 계기 버튼이 인사 문장을 클립보드에 복사하고 보내기 시트를 열 뿐이며 인사는 서버에 보내거나 저장하지 않는다 | 확정 · 구현(미머지) |
| 2026-12-17 | 정성 모델 정리(`DEC-PWA-037` D13·D13-1·D13-2). API-HD-009 `duration_days` 를 7·21·40 고정값에서 `1`~`365` 정수로 넓힌다(받던 값은 모두 범위 안, oasdiff allowlist 에 근거). 시작일 범위(오늘~+30)는 그대로이고 미래 시작은 `upcoming`(예정). 웹은 API-HD-017 을 부르지 않고, API-HD-097 에 `card_id` 없이 `way: "keep"` 만 보내며 099 의 `card`·`received` 를 그리지 않는다 — 서버·필드·컬럼은 남기고 다음 배포에서 정리 후보 | 확정 · 구현(미머지) |
| 2026-12-17 | 공식 정성(`DEC-PWA-038`)·편성 주제(QD, `DEC-PWA-035`) 구현. API-HD-129~133 경로 확정(`[가정]` 해제), API-HD-138 공식 정성 그만하기·API-HD-139 편성 주제 신설. API-HD-009 GET 에 `official` 추가(하위 호환), API-HD-134 `last_week_topics` 를 편성 주제 → 그날 정성 주제로 채운다. 사용자 AI 훈독 오늘 응답에 `topic` 추가. 아침 알림 일차 접두는 공식 정성 먼저, 시작일 알림은 본문 끝 한 줄 | 확정 · 구현(미머지) |
| 2026-12-17 | `HOONDOK_TOGETHER_MIN_COUNT` 기본 3 → 10(`DEC-PWA-040`). API-HD-029 `count`·`missions`·`any_count` 와 API-HD-132 공식 정성 참여 수가 같은 설정을 쓴다(공식 정성 쪽 따로 두던 10 상수 삭제). 응답 모양은 그대로 | 확정 · 구현(미머지) |
| 2026-12-18 | 초대 코드 가입 게이트 제거: API-HD-002·066 요청의 `invite_code`, 403 `INVITE_REQUIRED`, 콜백 `error=invite_required`, env `HOONDOK_INVITE_CODE` 삭제(운영에서 꺼져 있었음) | 확정(사용자 요청) |
| 2026-12-20 | API-HD-146·147 묵상 답 신설(ENT-HD-033 `kind = 'meditate'`). AI 요약 묵상 질문에 적은 답을 계정에 둔다 — (요약, 질문 번호)마다 한 건을 덮어쓰고 빈 글이면 지운다 `[가정]`. 날짜는 서버가 정한다(마지막으로 저장한 서비스 하루). 질문·권·장 위치는 클라이언트가 보낸 화면 값을 스냅숏으로 둔다. 삭제는 API-HD-117. daily·pray 응답(`Note`)은 바뀌지 않는다(계약은 추가만). 본인만 보고 관리자 API 없음 | 확정 · 구현(미머지) |
| 2026-12-20 | 서고 분류 API-HD-148~151 신설(ENT-HD-041·042). API-HD-014 응답에 `categories[]`(보이는 분류만)와 `works[].category` 추가(기본값이 있어 하위 호환). 분류는 비어서 시작한다(시드 없음) | 확정 · 구현(미머지) |
| 2026-12-26 | 낭독 제외 항목 API-HD-157~164 신설(ENT-HD-043·044). API-HD-016 `chunks[].skip_ranges` 추가(기본 빈 목록, 하위 호환). API-HD-045·072 는 그 글자를 빼고 합성한다. 모든 책이 "읽기"로 시작해 배포만으로 소리가 바뀌지 않는다 | 확정 · 구현(미머지) |
| 2026-12-29 | API-HD-066 에 `provider=kakao` 추가. 이메일 인증 여부는 userinfo 로 확인하고 구글 계정과 합치지 않는다. 요청·응답 형식은 그대로 | 확정 |

---

## PLAN-HD-006 — 알림 설정과 Web Push 구독 (API-HD-019~022)

발송은 별도 스크립트(sub-PR B)가 맡는다. 여기서는 **구독 보관과 설정**만 정의한다.

서버 VAPID 3값(`HOONDOK_VAPID_PUBLIC_KEY`·`HOONDOK_VAPID_PRIVATE_KEY`·`HOONDOK_VAPID_SUBJECT`)이
모두 설정되어야 기능이 열린다. 하나라도 비면 `API-HD-019` 가 `enabled=false` 를 내고
`API-HD-021` 은 409 `PUSH_DISABLED` 로 거절한다 — 보낼 수 없는 구독을 조용히 쌓아 두지 않는다.

### `API-HD-019 GET /hoondok/push/config` (공개)

`{"enabled": bool, "public_key": string|null}`. 비밀 키·subject 는 어떤 응답에도 넣지 않는다.

### `API-HD-020 GET · PUT /hoondok/me/notifications`

`{"read_enabled": bool, "read_time": "HH:MM", "subscription_count": int}`.

- 저장된 행이 없으면 GET 은 기본값(`false` · `"06:00"`)을 돌려주고 행을 만들지 않는다.
- PUT 은 **전체 교체** upsert 다. 생략한 필드는 기본값으로 되돌아간다(부분 수정 아님).
- `read_time` 은 항상 `HH:MM` 문자열이다. `"6:00"`·`"25:00"`·`"06:00:00"` 은 422. 발송 기준 시간대는 KST 고정이라 오프셋을 받지 않는다.
- 모르는 필드는 422 다. 단, 2026-09-28 에 없앤 문구 수준 필드는 이전 화면이 보내도 받아서 버린다.
- `subscription_count` 는 본인 구독 수다 — 웹이 "알림 켬 + 기기 0대" 상태를 안내하는 데 쓴다.

### `API-HD-021 POST /hoondok/me/push`

요청 `{"endpoint": str(1..2048), "keys": {"p256dh": str, "auth": str}, "user_agent": str|null}`,
응답 201 `{"id", "endpoint", "created_at"}`.

`endpoint` 는 브라우저가 발급한 전역 식별자라 unique 다. 같은 endpoint 를 다시 보내면 행이 늘지 않고
키·`user_agent` 가 갱신되며 `failed_count` 가 0으로 돌아간다. 다른 계정이 같은 기기를 구독하면
소유(`user_id`)가 옮겨간다 — 한 기기의 알림이 이전 사용자에게 가지 않게 하려는 것이다.
`user_agent` 는 장애 분류용이며 200자로 잘라 저장한다(400자 초과 요청은 422).
`endpoint` 는 https·443 의 브라우저 푸시 서비스 호스트(FCM·Mozilla·Apple·WNS, `PUSH_SERVICE_HOSTS`)만 받고 그 밖은 422 다 —
발송기가 VM 안에서 이 주소로 POST 하므로 내부 주소로 쓰이지 않게 허용 목록으로 묶는다.

### `API-HD-022 DELETE /hoondok/me/push?endpoint=`

본인 구독만 지우고 없어도 204 다(멱등). 남의 endpoint 를 넣어도 204 지만 그 행은 남는다 —
존재 여부를 알려주지 않기 위해서다.

`POST /hoondok/client-errors`(API-HD-018)의 `kind` 에 `push_subscribe`(알림 구독 실패)를 추가했다.

---

## PLAN-HD-005 — 권리·말씀·정성·오류 수집

`API-HD-014~017`의 본문 조회는 신규 기능의 권리 게이트를 적용한다. 기존 AI 답변·전체 오늘 편성의 전면 권리 전환은 이 변경에 포함하지 않는다.

| ID | Method · Path | 인증 | 동작 |
|---|---|---|---|
| `API-HD-013` | GET·POST `/admin/hoondok/content-rights`, PUT `/admin/hoondok/content-rights/{id}` | admin + 게이트 + 변경 시 CSRF | 저작물 권리 목록·등록·수정. 삭제 대신 withdrawn |
| `API-HD-014` | GET `/hoondok/library` | 공개 | allowed AND (scope_search OR scope_full_text) 저작물 목록. 정성 전용은 제외, 빈 목록은 200 |
| `API-HD-015` | GET `/hoondok/search?q=&limit=` | 공개 | 검색 허용 volume을 Qdrant dense/sparse 양쪽에 적용. 빈 허용 목록은 검색 없이 빈 결과 |
| `API-HD-016` | GET `/hoondok/words/{volume}?page=&chunk_id=&section=&at=` | 공개 | full_text 허용 저작물의 한 구간(목차 칸 안 3청크 이하). chunk_id·at은 그 청크를 품는 구간으로 직접 이동 |
| `API-HD-017` | GET `/hoondok/me/jeongseong/today` | hoondok_token | 오늘 정성 추출 말씀을 lazy 생성·저장·재사용. 2026-12-17(`DEC-PWA-037`)부터 웹은 부르지 않는다 — 서버는 남기고 다음 배포에서 정리 후보 |
| `API-HD-018` | POST `/hoondok/client-errors` | 익명 허용 | 안전한 오류 종류·경로만 수집, IP당 20회/분 제한 |

### 응답과 접근 경계

- 서고는 `{items}`이며 항목에 `volume`, `work_title`, 권위·출처 정보, `scope_search`, `scope_full_text`를 제공한다.
- 검색은 `{results}`이며 항목에 `chunk_id`, `chunk_index`, `text`, `volume`, `score`, `can_read_full_text`를 제공한다. 검색어 원문은 저장하지 않는다. 0건은 200, 검색 장애는 공통 `SEARCH_FAILED` **503**이다.
- 원문은 `volume`, `work_title`, `page`, `page_size`(구간 최대 청크 수 5), `total_chunks`, `total_pages`, `chunks`, `body`, `section_part`, `section_parts`, `next_page_size`를 제공한다. `chunk_index` 범위로 조회 후 정렬한다. 구간 나누기는 아래 "구간 경계"를 따른다. 미허용·다른 volume의 chunk_id·삭제된 청크는 404이다. 실제 장·절 메타데이터를 만들지 않는다.
- 정성은 `date`, `status`, `reason`, `period_id`, `reading`을 제공한다. `reason`은 `no_period`, `upcoming`, `no_candidates`, `rights_withdrawn` 또는 null이다. `reading`은 `DailyReadingPublic`과 같다. `scope_jeongseong`은 검색·원문 권한과 독립적이다. 저장 후에도 매 조회 현재 권리를 확인한다.
- 정성 후보 없음·오류는 웹에서 이유와 함께 일반 편성을 사용한다. 정성 기간 종료일과 기존 `read` 완료 진도는 유지한다. 완료 후 같은 날 조회해도 같은 말씀이다. 추출은 검수 완료가 아니며 생성 LLM을 사용하지 않는다.

오류 수집 요청은 `{kind,path}`이며 성공은 204다. 익명도 CSRF 헤더가 필요하며 전용 IP당 20회/분 제한을 적용한다. 원본 예외 메시지·질문·검색어·토큰·URL 쿼리를 보내거나 저장하지 않는다. 종류에 대응하는 안전한 문구와 정규화된 경로만 저장하며 보고 실패는 재보고하지 않는다. 계정 삭제 시 정성 말씀과 사용자 연결 오류 기록도 삭제한다.


말씀 검색의 웹 경로 `/api/backend/hoondok/search`와 공개 질문 목록 `/api/backend/hoondok/questions`는 전용 Route Handler를 사용한다.
백엔드 `GET /hoondok/search`·`GET /hoondok/questions` 계약은 유지한다. 연결 실패는 안전한 503(`SEARCH_FAILED`·`QUESTIONS_FAILED`)으로 바꾸며,
Next catch-all rewrite의 실패 로그에 검색어가 포함된 upstream URL이 출력되지 않도록 한다.
쿠키는 `bookmarked` 를 채워야 하는 공개 질문 목록만 전달하고 말씀 검색에는 전달하지 않는다.


---

## PLAN-HD-007 — 말씀 서고 3계층과 읽기 기록 (API-HD-023~028·053)

저작물(`book_series`) → 권(`volume`) → 장(`volume_sections`) 3계층과 사용자 읽기 기록을 추가한다.
서고·목차 조회는 공개이고 기록(`/hoondok/me/*`)은 `hoondok_token` 이 필요하다(PLAN-HD-007 §2-6).
단락의 단위는 Qdrant 청크(`chunk_index`·`chunk_id`)다. 청크 안 부분 선택은 단락 표시(API-HD-026)가 아니라
구절 형광펜(API-HD-053)이 맡는다.

### API-HD-014 확장 `GET /hoondok/library`

`items[]` 는 그대로 두고 `works[]` 를 더한다. 항목은
`{ series, title, volume_count, allowed_count, authority_grade, scope_search, scope_full_text, cover_url }` 다.
`book_series` 로 묶으며 **허용(`allowed` AND (`scope_search` OR `scope_full_text`)) 권이 1건 이상인 시리즈만** 오른다.
`volume_count` 는 원장에 등록된 전체 권 수(`status` 무관), `allowed_count` 는 지금 열려 있는 권 수다.
`authority_grade` 는 허용 권의 최빈 등급이고 동률이면 가장 보수적인 `R` 이다. `scope_*` 는 허용 권의 OR 다.
`book_series` 가 비어 있는 행은 저작물로 묶을 수 없어 `works` 에서 빠진다(`items` 에는 남는다). 정렬은 제목순.
`cover_url` 은 관리자가 올린 표지 그림 주소(`API-HD-091`)이고 없으면 `null` 이다 — 화면은 글자 표지를 그리고, 그림을 불러오지 못해도 글자 표지로 돌아간다.
`categories[]` 는 보이는(`is_visible`) 서고 분류(ENT-HD-041)만 순서 → 이름순으로 담고, 항목은 `{ id, name, series[] }`(분류 안 순서대로 넣어 둔 시리즈 키)다.
`works[].category` 는 그 시리즈가 든 보이는 분류 `{ id, name }` 이고, 넣지 않았거나 숨긴 분류에 있으면 `null` 이다 — 화면은 "기타"로 묶는다 `[가정]`.
분류가 하나도 없으면 `categories` 는 빈 목록이고 화면은 분류 줄을 숨긴다.

### API-HD-023 `GET /hoondok/library/{series}` (공개)

응답 `{ series, title, authority_grade, volumes[] }`, 항목은
`{ volume, label, total_chunks, section_count, scope_full_text }` 다.
`label` 은 말씀선집만 앞 0 없는 권 번호(`"1권"`, 원본 `"001권.pdf"`)로 정규화하고 나머지는 원장의 `work_title` 이며,
정렬은 라벨의 숫자 우선이다(`1권` < `10권` < `100권`). `total_chunks` 는 `content_rights.chunk_count`
라 시드 전에는 `null` 이다. `section_count` 는 `volume_sections` 집계다.
미등록 시리즈이거나 허용 권이 0건이면 404 — 존재 여부를 알리지 않는다.

### API-HD-024 `GET /hoondok/sections/{volume}` (공개)

응답 `{ volume, sections[] }`, 항목은
`{ position, level, title, start_chunk_index, end_chunk_index, spoken_on, place }` 다.
권리 게이트는 `API-HD-016` 과 같다(`allowed` + `scope_full_text`, 아니면 404). 0건이면 빈 배열 200이고
웹은 "구간 N" 폴백을 쓴다. 경로가 `/hoondok/words/{volume}/sections` 가 **아닌** 이유는
`/hoondok/words/{volume:path}` 가 greedy 라 하위 경로를 volume 으로 삼키기 때문이다.
원문과 같은 IP당 120회/분 예산을 쓴다.

### API-HD-016 구간 경계

구간은 목차(API-HD-024)의 칸 경계에서 나뉜다. 모든 편·장의 시작과 끝 다음 청크가 경계이고, 경계 사이 칸이
3청크(`PAGE_MAX_CHUNKS`, 운영 청크 평균 670자라 약 5분)를 넘으면 고르게 나눈다(12청크 → 3·3·3·3,
7청크 → 3·2·2). 목차 밖 앞뒤도 같은 규칙이다. 목차가 없는 권은 앞에서부터 3청크씩 자른다. `page` 는 이렇게 나눈 구간의 순번(1부터)이라 **목차가 바뀌면 같은
번호가 다른 곳을 가리킨다** — 오래 남는 링크는 `chunk_id`·`section`·`at` 을 쓴다.
`section_part`·`section_parts` 는 이 구간이 그 칸의 몇 번째인지와 칸을 나눈 구간 수, `next_page_size` 는
다음 구간의 청크 수(마지막이면 `null`)다. `at`(0 이상 `chunk_index`)은 그 청크를 품는 구간을 낸다 —
이어 읽기처럼 청크 번호만 아는 곳이 쓴다. 위치 지정 우선순위는 `chunk_id` > `section` > `at` > `page` 다.
예전 고정 구간(20청크)에서 바뀌었다(2026-12-11).

청크는 검색용으로 700자씩 잘라 넣은 것이라 목차 제목 줄이 청크 중간에 걸린다. 그래서 칸 경계 구간은
`chunks[]` 항목의 `view_start`·`view_end`(`display_text` 안 문단 경계 위치, 끝 배타, 없으면 전부)로 보일 범위를
알린다(`section_view`). 글자는 바꾸지 않는다 — 형광펜 오프셋이 `display_text` 기준이다.

- 칸의 첫 구간: 첫 청크에서 그 칸(또는 같은 청크에서 시작하는 칸) 제목 줄 앞(앞 칸 꼬리, PDF 찌꺼기 "back")을 감춘다.
- 칸의 마지막 구간: 다음 칸 첫 청크가 제목 줄 앞에 이 칸의 글을 품고 있으면 그 청크를 `view_end` 와 함께
  `chunks[]` 끝에 하나 더 넣는다. 화면은 그 조각을 앞 단락에 잇고 단락 수·듣기에서 뺀다.
- 제목 줄은 번호 머리("제1장", "제3절", "Ⅰ.") 뒤에 제목이 오는 문단이다. 책 안 차례 줄은 제목 줄로 보지 않는다.
  장 제목 줄이 원문 데이터에서 빠졌으면(천성경 PDF) 첫 "1절 …" 줄이나 편 첫머리 차례 표지("| 차 례 |")에서
  시작한다. 그래도 못 찾으면 범위를 두지 않는다.
- `hidden_starts`(문단 시작 위치 목록, 없으면 빈 목록): 화면에서 감출 문단이다. 책 안 차례 쪽
  (제목 + 쪽 번호 줄이 셋 이상 잇닿거나 차례 표지가 붙은 묶음), 쪽 이동 찌꺼기("back"), 구분선("-----")이다.
  원리강론 본문 제목처럼 쪽 번호가 붙은 제목이 한두 줄 이어지는 것은 감추지 않는다. 듣기·구간 분량도 감춘 문단을 뺀다.
  구간 전체가 차례뿐이면(편 첫머리) 빈 화면이 되지 않게 차례 줄은 그대로 두고 찌꺼기·표지만 감춘다.
- `skip_ranges`(`{start, end}` 목록, `display_text` 글자 위치, 끝 배타, 겹치지 않는 앞에서부터의 순서, 없으면 빈 목록):
  이 책이 소리로 읽지 않는 글자다(낭독 제외 항목, API-HD-157~164). 화면은 글자를 그대로 두고 흐리게만 하며,
  기기 음성은 웹이, AI 목소리는 서버(API-HD-045·072)가 같은 범위를 빼고 읽는다. 뺀 자리 앞이 문장 부호로 끝나면
  한 칸을 띄운다. 읽을 말이 남지 않은 단락은 듣기에서 건너뛴다.

### API-HD-016 확장 `GET /hoondok/words/{volume}?section=`

`section`(= `position`, 1 이상)을 주고 `chunk_id` 를 주지 않으면
그 장의 첫 청크를 품는 구간(= 장의 첫 구간)을 낸다. 없는 `position` 은 404다. `chunk_id` 가 우선한다 —
검색 결과 진입이 목차 선택보다 구체적이다. 응답에 `section`(`{ position, level, title }` 또는 `null`)이
더해진다. `section=` 으로 들어온 요청은 **요청한 그 장**을 그대로 돌려준다 — 장 시작이 페이지 경계와
어긋나도 앞 장을 현재 장으로 보이지 않는다. `chunk_id` 또는 `page` 만 준 요청은 **반환 페이지의 첫 청크를
품는 구간**이다(편과 장이 겹치면 더 좁은 `level` 2). 기존 필드는 그대로다.

### API-HD-015·016 확장 `display_text` (PLAN-HD-008)

`chunks[]`(016)와 `results[]`(015) 항목에 `display_text: string` 이 **추가만** 된다(하위 호환). `text` 는
Qdrant 원본 그대로이고 AI 설명·인용은 계속 `text` 를 쓴다. `display_text` 는 화면 표시용이다 — 앞 청크와
겹치는 머리(~150자) 제거(권의 첫 청크만 앞이 없다 — 구간 첫 청크도 앞 청크를 읽어 자른다. 015 는 앞이 없다), 페이지 번호 줄(`- 2 -`) 제거,
한 글자씩 띄운 제목(`머 리 말`) 붙이기, PDF 줄바꿈 합치기, 문단 경계는 `"\n\n"`.
규칙은 `app/modules/hoondok/reading/display_text.py` 순수 함수가 소유하고 Qdrant 데이터·임베딩은 바꾸지 않는다.

### API-HD-025 이어 읽기 (`hoondok_token`)

- `GET /hoondok/me/reading-positions?limit=5&volume=` — 최신순. 항목은
  `{ volume, chunk_index, updated_at, work_title, series, label }`. `volume` 을 주면 그 권만 — 원문 화면의
  복귀 조회를 위해 단건 경로 대신 필터를 둔다. `limit` 은 1~50.
- `PUT /hoondok/me/reading-position/{volume}` body `{ chunk_index }` (0 이상, `X-Requested-With` 필요)
  — `(user_id, volume)` upsert, 200으로 갱신된 항목을 낸다. 원문이 허용되지 않은 권은 404.

로그인하면 서버 값이 원본이고 웹은 기기에 이어 읽기를 남기지 않는다. 비로그인은 기기 값만 쓰고, 로그인 뒤 계정이 비었거나 기기 값(`at`)이 계정 최신 `updated_at` 보다 나중일 때만 한 번 올린 다음 기기 값을 지운다(2026-12-15).

### API-HD-026 단락 표시 — 제거됨

2026-11-02 엔드포인트를 없앴다. 웹은 2026-09-29 북마크 화면을 없앤 뒤 부르지 않았다. `passage_marks`
테이블과 기존 행은 그대로 두었고, 2026-12-22 `API-HD-155` 가 이어서 쓴다(ID 재사용 금지).

계정 하드 삭제(`API-HD-011`)는 `reading_positions`·`passage_marks`·`passage_highlights` 를 함께 지운다.

### API-HD-155 북마크 (`hoondok_token`)

원문의 한 구간을 표시해 두고 다시 찾아간다. 이어 읽기(API-HD-025, 권마다 한 자리·자동)와 별개로 여러 개를 남긴다.
구간 경계는 목차에 따라 바뀔 수 있어 구간 번호가 아니라 **구간 첫 단락**(`chunk_id`·`chunk_index`)을 저장한다.
화면은 지금 구간의 단락 범위에 든 북마크가 하나라도 있으면 켜진 것으로 보고, 끄면 그 범위의 것을 모두 지운다.

- `GET /hoondok/me/bookmarks?volume=&limit=500` — 최신순. 항목은
  `{ id, volume, chunk_id, chunk_index, excerpt, section_title, created_at, work_title, label, readable }`.
  `section_title` 은 단락을 품는 가장 좁은 목차 칸이다. 원문이 닫힌 권은 `readable: false` 이고 `excerpt`·`section_title` 이 null 이다.
- `POST` body `{ volume, chunk_id, chunk_index, excerpt }` — `excerpt` 는 화면에 보인 본문 앞부분(1~300자).
  같은 단락을 다시 보내면 있던 것을 201로 돌려준다. 원문이 허용되지 않은 권은 404.
- `DELETE /hoondok/me/bookmarks/{bookmark_id}` — 본인 것만 지우고, 없거나 남의 것이어도 204.

### API-HD-053 구절 형광펜 (`hoondok_token`)

원문 뷰에서 사용자가 고른 글자 범위에 색(1~3)과 메모를 둔다. 한 단락에 여러 개를 둘 수 있다.
위치는 `(start_chunk_index, start_offset)` ~ `(end_chunk_index, end_offset)` 이고, 오프셋은 원문 뷰(API-HD-016)
청크 `display_text` 의 글자 위치다(끝은 배타). 여러 단락에 걸칠 수 있지만 두 끝이 **같은 페이지**
(`chunk_index // 20`)에 있어야 한다 — 한 화면에서만 고를 수 있기 때문이다. `chunk_id` 는 시작 단락이며
원문 링크(`?chunk_id=`)에 쓴다. `quote`(1~4000자)는 고른 글 그대로이고, 목록 표시와 `display_text` 규칙이
바뀌어 오프셋이 어긋났을 때 다시 고정(re-anchor)하는 데 쓴다.

- `GET /hoondok/me/highlights?volume=&limit=` — `updated_at` 최신순, 본인 것만. `limit` 은 1~500, 기본 500.
  항목은 `{ id, volume, chunk_id, start_chunk_index, start_offset, end_chunk_index, end_offset, quote,
  color, note, created_at, updated_at, work_title, label }`.
- 항목에 `readable: bool` 이 **추가만** 된다(하위 호환, POST·PATCH 응답도 같다) — 원문(`scope_full_text`)이 열린 권이면 `true`. 닫힌 권의 형광펜도 목록에 그대로 나오고 `quote` 도 바뀌지 않으며, 나의 기록은 `false` 면 `quote`·원문 링크 대신 "원문 공개 확인 중" 만 보인다.
- `POST /hoondok/me/highlights` body `{ volume, chunk_id, start_chunk_index, start_offset, end_chunk_index,
  end_offset, quote, color, note? }` — 201로 만든 항목을 낸다. 끝이 시작보다 앞이거나 같음·다른 페이지·
  색 범위 밖·빈 `quote` 는 422, 원문이 허용되지 않은 권은 404.
- `PATCH /hoondok/me/highlights/{highlight_id}` body `{ color?, note? }` — 보낸 필드만 바꾸고 `updated_at` 을
  갱신한다. `color: null` 은 422, `note` 에 `null`·빈 문자열을 보내면 메모를 지운다. 범위·`quote` 는 바꾸지
  않는다(다시 칠하려면 지우고 새로 만든다). 없는 것·남의 것은 404.
- `DELETE /hoondok/me/highlights/{highlight_id}` — 204(메모 포함). 없는 것도 204이며 남의 것은 지워지지 않는다.

`note` 는 2000자까지이고 앞뒤 공백을 걷어 비면 `null` 로 저장한다. 쓰기는 모두 `X-Requested-With` 가
없으면 403, 미인증 401.

### API-HD-027 `POST /admin/hoondok/content-rights/bulk`

body `{ book_series, status, scope_search, scope_full_text, scope_jeongseong, authority_grade? }`,
응답 `{ book_series, updated }`. 그 시리즈의 **모든** 행을 갱신하며 `authority_grade` 는 준 경우에만 바꾼다
(미지정이면 기존 등급 보존). 행이 0건이면 404. 감사 로그는 정확히 1건(`content_right.bulk`,
`target_table="content_rights"`)이고 `target_id` 는 시리즈 대표 행이며 실제 범위는 `changes` 의
`book_series`·`updated` 가 갖는다. 관리자 게이트 + `X-Requested-With` 가 필요하다.

### API-HD-028 `GET /admin/hoondok/content-rights/series`

응답 `{ items: [{ series, title, registered, allowed, pending, withdrawn, chunk_count }] }` — 원장에
있는 모든 시리즈(제목 미등록 키는 키 그대로). `chunk_count` 는 합이며 전부 미집계면 `null` 이라
0 과 구분된다. `book_series` 가 빈 행은 집계에서 빠진다. 조회라 감사 로그를 남기지 않는다.
`cover_url` 은 표지 그림의 관리자 미리보기 주소(`API-HD-092`)이고 없으면 `null` 이다.

### API-HD-091·092 저작물 표지 그림 (ENT-HD-027)

- `API-HD-091` `GET /hoondok/library/{series}/cover` (공개) — 표지 파일. 서고에 보이는 시리즈(허용 권 1건 이상)만 주고, 표지가 없거나 숨은 시리즈는 404. 주소 끝 `?v=` 는 파일이 바뀔 때마다 달라지므로 `Cache-Control: public, max-age=604800`.
- `API-HD-092` `/admin/hoondok/content-rights/series/{series}/cover` — `PUT` multipart `file` → `{ series, cover_url }`(올리기·바꾸기, 옛 파일은 커밋 뒤 지운다), `DELETE` → `{ series, cover_url: null }`(없어도 같은 응답), `GET` 미리보기(`no-store`, 공개 여부 무관). 그림 검사는 AI 훈독 그림·배경음 그림과 같다(PNG·JPEG·WebP, 10MB, 3,600만 화소) — 형식 422, 크기 413. 원장에 없는 시리즈는 404. 감사 로그 `series_cover.replace`·`series_cover.delete`(`target_table="hoondok_series_covers"`, `target_id` 는 시리즈 대표 권리 행, 실제 대상은 `changes.book_series`). 쓰기는 `X-Requested-With`.

### `content_rights.chunk_count`

권의 Qdrant 청크 수를 담는 nullable 열이다. 시드 스크립트(트랙 D)가 채우며 `API-HD-013` 의
입력 스키마에는 없어 admin 개별 저장이 값을 덮지 않는다. 조회 응답(`ContentRightResponse`)에는 나온다.

---

## API-HD-029 `GET /hoondok/today/together`

> 추가일: 2026-09-23 (`PLAN-HD-009` 함께 읽는 사람들 1단계)

오늘(KST) 별이 켜진(API-HD-004 와 같은 별 기준) **서로 다른 사용자 수**(2026-12-17, 이전 `kind="read"` 완료자). 익명 전체 집계만 내며
사람 정보(이름·ID·모임)는 없다. 인증이 필요 없고 항상 200 이다. 라우터는 `app/modules/hoondok/practice/router.py`.

응답 `TogetherTodayResponse`:

```json
{ "date": "2026-09-23", "count": 1284, "is_shown": true, "threshold": 10 }
{ "date": "2026-09-23", "count": null, "is_shown": false, "threshold": 10 }
```

- 완료자가 `threshold`(`HOONDOK_TOGETHER_MIN_COUNT`, 기본 10. 2026-12-15 3으로 낮췄다가 2026-12-17 `DEC-PWA-040` 으로 10으로 되돌림 — 숫자가 작으면 "나 혼자"가 드러나 숨긴다. API-HD-132 공식 정성 참여 수도 같은 설정) 미만이면 `count=null`, `is_shown=false` — 숫자 자체를 내려보내지 않는다.
- 집계는 `mission_logs` 의 `mission_date = 오늘(KST)` · `star_condition()` 의 `COUNT(DISTINCT user_id)` 이고 `users.deleted_at` 이 있는 사용자는 뺀다. 인덱스 `ix_mission_logs_date_kind(mission_date, kind)`.
- 원시 수를 프로세스 메모리에 `HOONDOK_TOGETHER_CACHE_SECONDS`(기본 60초) 동안 둔다. 워커별 캐시라 워커 사이 값이 잠시 다를 수 있고, 방금 완료한 사용자가 아직 빠진 값일 수 있다. 0 이면 매 요청 집계한다.
- 이 숫자는 푸시 알림에 넣지 않는다.
- `missions`(2026-12-12 추가, 하위 호환): 미션마다 같은 규칙(같은 threshold·탈퇴자 제외·같은 캐시)으로 센 수 — `[{ "kind": "meditate", "count": 4748, "is_shown": true }, …]`, 순서 `meditate`·`read`·`study`·`pray`. 홈 실천 카드의 "오늘 N명" 에 쓴다. 교회·모임 단위 수는 내지 않는다(`DEC-PWA-023` ⑧).
- `any_count`·`any_is_shown`(2026-12-15 추가, 하위 호환): 별이 켜진 **서로 다른** 사용자 수 — 2026-12-17 부터 `count` 와 같은 값이다. 같은 threshold·탈퇴자 제외·같은 캐시이며 기준 미만이면 `any_count=null`. 홈 실천 카드 아래 "오늘 식구 N명이 말씀과 함께했어요" 한 줄에 쓴다. 기도(`pray`)는 세지 않는다.

---

## PLAN-HD-010 — 함께 읽는 모임 (API-HD-030~043) — 제거

2026-11-04 `DEC-PWA-027` 로 모임 기능 전체(API-HD-030~043, 모임 상세에만 보이던 공식 정성 API-HD-042 포함)를 지웠다. 테이블 `reading_groups`·`group_members`·`shared_jeongseongs`·`group_shares`·`share_reactions` 는 alembic `zb2c3d4e5f6a` 가 drop 한다. 가입(API-HD-002)의 모임 코드 대체 통과(D4)도 함께 없앴다 (전역 초대 코드 게이트도 2026-12-18 제거). 익명 숫자 API-HD-029 는 그대로다. 옛 명세는 git 이력에 있다.

## PLAN-HD-011 — AI 낭독 목소리 (API-HD-044·045)

[계획](../../plans/active/2026-09-25-hoondok-ai-voice.md). Google Cloud Text-to-Speech Chirp 3 HD, 목소리 4종(`sulafat` 기본·`aoede`·`algieba`·`iapetus`) 모두 `speakingRate 0.9`. **임의 텍스트 합성은 없다** — 클라이언트는 식별자만 보내고 서버가 본문을 조회한다. `GOOGLE_TTS_API_KEY` 가 없으면 기능 OFF.

### API-HD-044 `GET /hoondok/tts/voices`

항상 200, 인증 없음. `{enabled, limit_reached, default_voice, voices[{id, label, description}]}`. `enabled` = 키가 있고 캐시 디렉터리에 쓸 수 있음(못 쓰면 `false` — 매 청취가 새 합성으로 세어지지 않게 닫는다). `limit_reached` = 이번 달(America/Los_Angeles, Google 청구 달) 새 합성 글자 합계 ≥ `HOONDOK_TTS_MONTHLY_CHAR_LIMIT`(기본 900,000). 둘 중 하나라도 AI 를 못 쓰면 웹은 브라우저 음성으로 읽는다.

### API-HD-045 `GET /hoondok/tts/chunks/{chunk_id}?voice=`

200 `audio/mpeg` 단락 mp3, `Cache-Control: private, max-age=2592000`, `ETag`, `X-Tts-Cache: hit|miss`. 합성 원문은 원문 뷰(`API-HD-016`)가 그 단락에 보이는 `display_text`(페이지 첫 청크는 앞 청크 겹침을 자르지 않는 같은 규칙)에서 `skip_ranges` 를 뺀 글 — `scope_full_text` 허용 저작물만. **옛 앱 호환용** — 웹은 API-HD-072 를 쓴다. 설치된 옛 앱이 새 버전으로 바뀐 뒤 제거한다(ID 재사용 금지).

### API-HD-072 `GET /hoondok/tts/chunks/{chunk_id}/sentences/{index}?voice=`

045 와 같은 단락 본문을 공백 정규화한 뒤 서버가 문장으로 잘라 `index`(0부터) 번째 문장 하나의 mp3 를 준다. 첫 소리까지의 대기를 문장 하나 합성 시간으로 줄이기 위해서다. 응답 헤더는 `Cache-Control: private, no-cache`, `ETag: "{문장 캐시 키}.{문장 수}"`, `X-Tts-Cache`, `X-Tts-Sentence-Count`(그 단락의 문장 수)다 — 클라이언트는 문장 수로 다음 문장·다음 단락을 정한다. 같은 주소의 문장·문장 수가 자르기 규칙이나 본문 변경으로 바뀔 수 있어 30일 캐시 대신 매번 확인한다: `If-None-Match` 가 지금 ETag 와 맞으면 voice·켜짐·본문(권리)·번호 확인 뒤 음원을 읽거나 합성하지 않고 304(본문 없음, ETag·`Cache-Control`·`X-Tts-Sentence-Count` 포함)를 준다. 문장 자르기 규칙은 서버만 가진다(마침표·물음표·느낌표·`。` 뒤 공백, 200자 넘는 문장은 쉼표 → 글자 수로 나눔). `index` 가 문장 수 이상이면 404 `TTS_SOURCE_NOT_FOUND`, 음수는 422. 캐시 키·사용량·한도·오류·limiter 는 아래 045 규칙과 같고 본문 자리에 문장이 들어간다.

### API-HD-165 `GET /hoondok/tts/ai-daily/{content_id}/paragraphs/{paragraph}/sentences/{index}?voice=`

네 단계 훈독의 새김에서 오늘 말씀을 읽는다. 응답·캐시 헤더는 072 와 같다. `paragraph` 는 오늘 응답 `source_paragraphs` 의 순번(0부터)이고, 본문은 그 단락에서 이 책의 낭독 제외 글자를 뺀 글이다. 오늘(KST)이나 그 전에 편성된 콘텐츠이고 `scope_full_text` 가 허용될 때만 준다. 캐시 키가 목소리와 문장이라 원문 뷰(072)에서 만든 같은 문장은 파일을 함께 쓴다. 원문 청크 id 를 쓰지 않는 까닭은 청크 경계가 편성 범위와 어긋나 앞뒤 말씀까지 읽기 때문이다.

### API-HD-046 오늘 훈독 단락 낭독 — 제거됨

2026-09-26 오늘 훈독 듣기 바를 뺀 뒤 부르는 화면이 없어 2026-11-02 엔드포인트를 없앴다(ID 재사용 금지).

API-HD-045·072·165 규칙:

- 캐시 키 `sha256(voice|0.9|공백 정규화한 본문)`, 저장 `HOONDOK_TTS_CACHE_DIR/{key[:2]}/{key}.mp3`(임시 파일 → `os.replace`). 적중이면 합성·상한 검사 없이 준다. 같은 키 동시 요청은 프로세스 락으로 1회만 합성한다.
- 새 합성만 `hoondok_tts_usage`(ENT-HD-018) 에 글자 수를 남긴다. 월 상한(`HOONDOK_TTS_MONTHLY_CHAR_LIMIT`)과 사용자 최근 24시간 한도(`HOONDOK_TTS_USER_DAILY_CHAR_LIMIT`, 기본 30,000)를 검사하고 **합성 전에 글자 수를 예약·커밋**한다(전역 락 — 동시 요청이 상한을 넘지 않고, Google 호출 동안 DB 커넥션을 쥐지 않는다). 합성이 실패하면 Google 이 과금했을 수 있는 글자 수(성공한 조각 + 결과를 모르는 조각)로 줄이거나 지우고, 시간 초과는 예약을 그대로 둔다. 캐시 파일은 사용량 커밋 뒤에 쓴다.
- Google 호출 재시도(1회)는 5xx·연결 실패만. 읽기 타임아웃은 이미 과금됐을 수 있어 재시도하지 않는다. 요청 전체 상한 45초.
- 오류(`ErrorResponse.error_code`): 401 미인증 · 404 `TTS_SOURCE_NOT_FOUND`(본문 없음·권리 없음) · 422 `TTS_INVALID_VOICE` · 429 `TTS_QUOTA_EXCEEDED`(월 상한) · 429 `TTS_USER_LIMIT_EXCEEDED`(사용자 24시간 한도) · 429 `RATE_LIMIT_EXCEEDED`(요청 빈도 — 웹은 짧게 재시도하는 일시적 오류로 본다) · 502 `TTS_UPSTREAM_FAILED` · 503 `TTS_DISABLED`(키 없음 또는 캐시 디렉터리 쓰기 불가) · 504 `TTS_TIMEOUT`. 검사 순서는 voice → 켜짐 → 본문 → 캐시 → 상한.
- limiter: 계정 `RateLimiter(60, 60)` + IP `RateLimiter(600, 60)`(모임이 한 IP 를 함께 쓰는 경우). 비용은 요청 수가 아니라 글자 한도가 막는다.

## DEC-PWA-025 — 공개 질문 (API-HD-055~058·069~071)

- `API-HD-055` POST `{message_id}` → 201 `MyPublicQuestionItem`(status `pending`). 질문·답·근거(답이 인용한 문단)는 서버가 `session_messages`·`answer_citations` 에서 복사한다. 409: 마음 돌봄(pastoral)·모드 미기록(meta·캐시 답)·`persona_overridden`·`crisis_trigger`·근거 0건(`NO_EVIDENCE`)·세션 첫 답이 아님(`NOT_FIRST_ANSWER`)·다른 사용자가 이미 신청. 본인 재신청은 기존 항목을 201로 돌려준다(멱등). GET 은 내 신청 목록(최근순).
- `API-HD-056` 본인 것만 실제 삭제(남의 것·없음 404). 같은 답을 다시 신청할 수 있다.
- `API-HD-057` published 만. 목록은 `{items[{id, question, preview, answer_mode, published_at, pinned, view_count, bookmarked}], next_cursor}`. **정렬**: 고정(`pin_order` 작은 순) → 인기도(`view_count + 3 × ask_count`, 북마크는 반영하지 않음) → 공개 시각 최신 → id 내림차순. `next_cursor` 는 불투명 문자열(offset)이며 숫자가 아닌 cursor(예전 질문 id 포함)는 422. `q` 는 질문 부분 일치(100자 이하), `limit` 기본 20·최대 50. 상세는 `answer_md`·`sources[{source, volume, text, citation_number}]`·`bookmarked` 포함, 아니면 404. `bookmarked` 는 로그인한 내가 담았는가(익명 false, 목록은 페이지당 1쿼리). 작성자 정보는 어떤 응답에도 없다.
- `API-HD-058` 목록(`status`·`q`(100자 이하)·`sort=oldest|newest|popular`·`page`·`page_size`, 기본 oldest = 신청 오래된 순, popular = 인기도 → 신청 최신순). 항목은 `view_count`·`ask_count`·`score`·`pin_order`(null = 고정 안 함) 포함. PATCH `{status?: published|hidden, pinned?: bool}`(둘 중 하나 이상, 다른 필드 422): 상태를 먼저 적용하고 숨기면 고정이 풀린다. 고정은 최종 상태가 published 일 때만, 최대 10개(`MAX_PINNED`)이며 어기면 409. 새 고정은 `max(pin_order)+1`, 해제하면 남은 고정을 0..n-1 로 다시 매긴다. 변경마다 `log_audit`(changes 에 slug·바뀐 필드). 계정 삭제·본인 삭제 시 공개 질문의 조회·질문·북마크 자식 행을 먼저 지운다(FK 는 `ON DELETE CASCADE` 도 걸려 있어 동시 요청과 겹쳐도 안전). 고정 변경·삭제 뒤에는 고정 순서를 0..n-1 로 다시 매기며, 같은 상태를 다시 보내면 `reviewed_at`·감사 기록을 바꾸지 않는다. 목록 cursor 는 9자·100000 초과면 422.
- `API-HD-069` POST, **본문 없음** → 204. 질문·조회자·KST 날짜당 1회만 `view_count` 를 올린다(동시 요청도 한 번). 조회자는 서버가 정한다: 로그인 계정이면 계정, 익명이면 클라이언트 IP(같은 IP 는 하루 1회, 다른 IP 는 따로). 클라이언트가 보내는 식별자는 없어 조회 수를 임의로 부풀릴 수 없다. 조회자 키는 `HMAC-SHA256(서버 비밀, "u:{user_id}" | "ip:{client_ip}")` 만 저장하고 원본 IP·id 는 저장하지 않으며, 오늘 − 2일보다 오래된 행은 새 행을 넣을 때 지운다. 조회 전용 IP 한도(분당 60회)를 따로 써 채팅 질문 한도를 소모하지 않는다(429). published 가 아니면 404.
- `API-HD-070` `PUT …/bookmark` 204(멱등, published 아니면 404)·`DELETE …/bookmark` 204(멱등, 공개가 내려갔거나 없어도 204)·`GET /hoondok/me/question-bookmarks?limit=`(1~100, 기본 100) `{items[PublicQuestionSummary]}` 아직 published 인 것만 최근에 담은 순, 모두 `bookmarked=true`. 401 미인증 · 403 CSRF.
- `API-HD-071` `GET /admin/hoondok/questions/pins` `{items[PublicQuestionAdminItem]}`(`pin_order` 순). `PUT` `{ids: string[≤10]}` 은 현재 고정 집합과 정확히 같아야 하며(중복·누락·추가 422) 순서대로 `pin_order = 0..n-1`, 감사 기록 1건(`public_question.reorder_pins`, target = 맨 위 질문의 message_id, changes `{ids}`).
- 신청자는 답이 달린 대화의 소유자(API-HD-059 로 계정에 묶인 세션)여야 한다. 남의 답·익명·시연 챗 답은 없는 답과 같은 404.

## PLAN-HD-012 — 오늘의 책갈피 (API-HD-047~052)

계획은 `PLAN-HD-012`. 공개 범위는 `status=active` 카드뿐이고 외부 공유 권리 게이트는 없다(`DEC-PWA-024`). 카드 응답에는 원문 연결용 `volume`·`chunk_id`·`chunk_index` 가 있다.

- `API-HD-047` 항상 200 `{date, card}` — 그날 고정 카드, 없으면 active 풀 `(created_at, id)` 정렬 후 `date.toordinal() % n`, 풀이 비면 `card: null`. `API-HD-048` active 가 아니면 404.
- 사진 카드 이미지는 API 가 아니라 웹 라우트 `/c/{id}/image?f=feed|story&bg=&src=` 가 그린다. `DEC-PWA-042`(확정 · 구현(미머지))의 보내기 인사는 이 이미지·받는 화면 링크·API 어디에도 싣지 않는다(쿼리 추가 없음). 인사는 계기 화면에서 클립보드로만 복사되고, 건넴 표시(API-HD-050)에도 싣지 않는다.
- `API-HD-049·050` 멱등 upsert(`received_on` 은 처음 받은 KST 날짜, `shared_at` 은 처음 건넨 시각). 050 은 받지 않은 카드면 받기도 함께 기록한다. 비공개 카드 404.
- `API-HD-051` `{shelves[{work_title, count}], items[{card, received_on, shared_at, collection_ids[]}]}` — 책장은 개수 내림차순, 목록은 받은 날 최신순, active 카드만. `collection_ids` 는 그 책갈피가 담긴 나만의 모음(API-HD-100~106) id 이고 없으면 빈 배열이다.
- `API-HD-054` `{items[CardPublic]}` — active 카드 전부, `(created_at, id)` 순, 쿼리 파라미터 없음. 맞춤 첫 말씀은 웹이 기기 안에서 고른다 — 관심 주제·마음 선택값은 이 요청에 싣지 않는다(로그인 계정의 답 저장은 API-HD-127).
- `API-HD-052` 목록(`status`·`page`·`page_size`)·등록(기본 draft)·PATCH(`status`·`pinned_on` 만, 그 밖의 필드는 422 — 본문 불변). 같은 날짜 고정은 409. 변경마다 `log_audit`.

## 서고 분류 (API-HD-148~151)

말씀 서고의 저작물(시리즈)을 관리자가 만든 분류로 묶는다. 시리즈 키·제목·분류 밖 순서는 코드 상수(`BOOK_SERIES_TITLES`)이고, 관리자는 분류 이름·보이기·분류 순서·분류 안 시리즈와 그 순서만 정한다. 시리즈는 분류 하나에만 든다.

- `API-HD-148` `GET /admin/hoondok/library-categories` → `{items[{id, name, sort_order, is_visible, series_keys[], created_at, updated_at}], series_options[{series_key, title}]}`. 숨긴 분류 포함, 순서 → 이름순. `series_options` 는 넣을 수 있는 시리즈 전부다.
- `API-HD-149` `POST {name≤20, is_visible=true, series_keys=[]}` → 201, 맨 뒤 순서. `series_keys` 의 순서가 분류 안 순서다. 다른 분류에 있던 시리즈는 이 분류로 옮긴다 `[가정]`.
- `API-HD-150` `PATCH /{id}` `{name?, is_visible?, sort_order?(0~10000), series_keys?}` — 보낸 필드만, `series_keys` 는 통째로 바꾼다. 필수 값을 `null` 로 보내거나 모르는 필드를 보내면 422.
- `API-HD-151` `DELETE /{id}` → 204. 넣어 둔 시리즈는 분류 없음("기타")으로 돌아간다.
- 같은 이름 409, 동시 편집으로 같은 시리즈가 두 분류에 겹치면 409(다시 시도), 없는 분류 404, 코드에 없는 시리즈 키·같은 키 두 번은 422. 목록은 `viewer` 이상, 쓰기는 `admin` 이상(403)과 CSRF. 변경마다 `log_audit`(`library_category.create`·`update`·`delete`).

## 낭독 제외 항목 (API-HD-157~164)

책 본문의 출처 괄호·쪽 번호처럼 소리로 읽지 않을 글자를 항목(이름 + 정규식)으로 두고, 읽을지 말지는 책마다 정한다. 권한은 `/hoondok/rights` 의 다른 API 와 같다(로그인한 관리자 + 게이트). 다루는 책은 `allowed` + `scope_full_text` 뿐이고, 그 밖의 `volume` 은 404. 변경 4개는 감사 로그를 남긴다(항목 수정은 앞뒤 정규식 포함).

- `API-HD-157` `{items[{id, name, patterns[], is_builtin}], books[{volume, title, series, skip_item_ids[]}]}`. 정규식을 돌리지 않는다.
- `API-HD-158` `{items[{item_id, count}]}` · `API-HD-159` `{items[{item_id, count, example{before, skipped, after}|null}]}`. 본문은 서버 메모리에 10분 둔다.
- `API-HD-160` `{volume, skip_item_ids[]}` — 보낸 목록이 그 책의 설정 전부다(빈 목록 = 모두 읽기). 없는 항목은 422.
- `API-HD-161`·`162` `{name(1~20자), patterns[1~20개, 각 500자 이하]}`. 같은 이름 409, 쓸 수 없는 정규식 422. 새 항목은 모든 책에서 "읽기"로 시작하고, 고친 정규식은 그 항목을 안 읽는 책에 바로 적용된다.
- `API-HD-163` 추가한 항목만 지운다. 처음부터 있던 8개(`is_builtin`)는 409 `[가정]`.
- `API-HD-164` `{item_id?, patterns[]}` → `{patterns[{count, example, error: invalid|too_broad|null}], books[{volume, title, is_skipping, added, removed, added_percent, added_examples[], removed_examples[]}]}`. 저장된 정규식과 견줘 달라지는 책만 준다. 아무것도 저장하지 않는다.
- 정규식은 문단마다 따로 돈다(`^`·`$` = 문단 처음·끝). 소괄호 묶음이 있으면 첫 묶음의 글자만 뺀다. 700자 청크 경계에서 잘린 괄호는 이웃 청크와 이어 찾는다. 문단 하나에 0.2초를 넘기면 끊고, 낭독 중이면 그 단락을 빼지 않고 전부 읽는다.

## 공지 게시판 (API-HD-078~082)

운영팀이 모두에게 알리는 글이다. 알림센터의 공지 탭에 게시판으로 보인다. 분류는 관리자가 만들고 지운다(고정 목록을 코드에 두지 않는다). 공개 범위는 `status=published` 글뿐이고 1단계에서는 푸시를 보내지 않는다.

- `API-HD-078` `GET /hoondok/notices?category=&page=&page_size=`(≤50, 기본 20) → `{items[{id, title, category{id, name}|null, pinned, published_at, excerpt}], total, page, page_size, categories[{id, name}]}`. 고정 글 먼저, 그다음 게시 최신순. `excerpt` 는 공백을 줄인 본문 앞 80자. `categories` 는 게시 글이 있는 분류만(순서 → 이름순)이고 필터와 상관없이 같다. 인증 없음.
- `API-HD-079` `GET /hoondok/notices/{id}` → 위 필드 + `body` · `prev`(바로 전에 게시된 글) · `next`(바로 뒤에 게시된 글) `{id, title}|null`. 이전·다음은 분류·고정과 상관없이 게시 순서다. 초안·없음은 404.
- `API-HD-080` `/admin/hoondok/notice-categories` — `GET` 목록(`notice_count`·`published_count` 포함), `POST {name≤20}` 201(맨 뒤 순서), `PATCH {name?, position?}`, `DELETE` 204. 같은 이름 409. 분류를 지우면 글은 남고 분류만 빈다.
- `API-HD-081` `/admin/hoondok/notices` — `GET ?status=&category=&page=&page_size=`(초안 포함, 최근 수정순), `POST {title≤120, body, category_id?, status=draft, pinned=false}` 201. 없는 분류 422.
- `API-HD-082` `/admin/hoondok/notices/{id}` — `GET`, `PATCH`(보낸 필드만, 그 밖의 필드 422), `DELETE` 204. `published_at` 은 처음 게시할 때만 정하고 내렸다 다시 게시해도 유지한다.
- 쓰기는 CSRF, 변경마다 `log_audit`(`notice_category.*`·`notice.*`). 감사 기록에 본문 원문은 싣지 않는다.

## 훈독 배경음 (API-HD-083~086)

네 단계 훈독(`/meditate`) 동안 반복해서 트는 음악이다. 말씀마다 따로 두지 않고 모든 훈독이 같은 목록을 쓴다(2026-12-12 사용자 결정). 켬·고른 곡은 사용자 기기 `localStorage`(`hoondok:bgm`)에만 두고 서버로 보내지 않는다. 처음에는 켜져 있고 소리는 사용자가 튼 순간(시작·이어하기·곡 고르기·켜기)부터 2초에 걸쳐 커진다. 한 번 틀면 표지·단계·설정 시트를 오가도 이어지고, 끄거나 단계에서 마침·나중에 이어하기로 나가면 잦아든다(2026-12-13 사용자 요청). 표지·단계·마침 머리 오른쪽에 켜짐/꺼짐을 보이는 음악 버튼을 두고 누르면 설정 시트가 올라온다.

- `API-HD-083` `GET /hoondok/bgm/tracks` → `{items[{id, title, description, image_url, audio_url}]}`. `is_active` 곡만 `position` → 만든 순. 인증 없음. 목록이 비면 화면은 배경음 자리를 숨긴다.
- `API-HD-084` `GET /hoondok/bgm/tracks/{id}/{image|audio}` — 파일. 꺼진 곡·없는 파일 404. 음원은 Range(206)를 받는다. 주소 끝 `?v=` 는 파일이 바뀔 때마다 달라지므로 `Cache-Control: public, max-age=604800`.
- `API-HD-085` `/admin/hoondok/bgm/tracks` — `GET` 전체(꺼진 곡 포함, `is_active`·`position`·`audio_mime`·`audio_bytes`), `POST` multipart `{title≤40, description≤120, is_active=true, image, audio}` 201(맨 뒤 순서). 그림은 PNG·JPEG·WebP 10MB(AI 훈독 그림과 같은 검사), 음원은 앞 바이트로 MP3·M4A·OGG·WAV 만 받고 20MB. 형식 422, 크기 413.
- `API-HD-086` `/admin/hoondok/bgm/tracks/{id}` — `PATCH {title?, description?, is_active?, position?}`, `PUT …/{image|audio}` multipart `file`(파일만 바꾸고 옛 파일은 커밋 뒤 지운다), `GET …/{image|audio}`(꺼진 곡 미리보기, `no-store`), `DELETE` 204(레코드와 파일).
- 쓰기는 CSRF, 변경마다 `log_audit`(`bgm_track.*`). 파일은 `HOONDOK_BGM_MEDIA_DIR`(운영 `/data/summary-media/bgm`, 백업 범위 — `infra/oracle-vm/README.md`).
- 시연용 자작(CC0) 음원 4곡과 그림은 `apps/api/scripts/assets/hoondok-bgm/`, 로컬 시드는 `scripts/seed_hoondok_bgm.py`. 정식 음원은 권리를 확인한 뒤 관리자 화면에서 바꾼다.

## 훈독 나눔 (API-HD-087~090)

네 단계 훈독 마침 화면 아래의 "훈독 나눔"이다(`DEC-PWA-031`). 나눔은 본인이 고를 때만 하고, 밑줄·발견·실천 중 켠 항목만 보낸다. 이름도 켤 때만 보이며 기본은 "익명의 식구"다. 날짜·글은 오늘(KST) 편성된 AI 훈독(`AiDailySchedule`) 하나에만 묶는다. 반응·댓글은 없다.

- `API-HD-087` `GET /hoondok/meditate/shares?before=` — 인증 선택, `no-store`. `{date, content_id, is_unlocked, count, items[{id, author, is_mine, created_at, marked[], find_text, act_text}], next_before}`. **오늘 `meditate` 완료 기록(서버)이 있는 로그인 사용자에게만** `is_unlocked=true` 로 글을 준다. 그 밖에는 `items=[]`·`count` 만 준다(화면이 가리는 것이 아니라 서버가 내주지 않는다). 숨긴 글은 빠진다. 최신순 20개, `before` 는 앞 쪽의 `next_before`.
- `API-HD-088` `/hoondok/me/meditate/share` — 로그인 필수. `GET` → `{share|null, show_name, is_hidden}`. `PUT {content_id, marked≤5개·각≤200자, find_text≤500, act_text≤500, show_name=false}` → 같은 응답. 셋 다 비면 422. `content_id` 가 오늘 편성이 아니거나 오늘 완료 기록이 없으면 409. 같은 날 다시 보내면 덮어쓴다(관리자가 숨긴 상태는 유지). `DELETE` 204(없어도 204, 행을 지운다. 관리자가 숨긴 글이면 본문만 비우고 숨김은 남긴다 — 다시 나눠도 숨김 유지). 쓰기는 CSRF.
- `API-HD-089` `GET /admin/hoondok/meditate-shares?date=&status=&page=&page_size=` — 숨긴 글 포함 최신순 `{items[{id, open_date, display_name, show_name, status, created_at, marked, find_text, act_text}], total}`. 익명 글도 운영자에게는 표시 이름이 보인다(숨김 판단용).
- `API-HD-090` `PATCH /admin/hoondok/meditate-shares/{id}` `{status: visible|hidden}` — 운영자는 고치거나 지우지 않고 숨기기만 한다. 감사 `meditation_share.hide|show`(본문은 싣지 않는다).
- 탈퇴하면 그 사용자의 나눔을 모두 지운다(`UserDataPurger`).

## API-HD-094 네 단계 훈독 기록 `/hoondok/me/meditate/record` (ENT-HD-029)

로그인 사용자의 네 단계 훈독(`/meditate`) 진행 원본이다. 이전에는 웹 `localStorage` 에만 두고 마친 사실(`mission_logs`)만 보냈다. 웹은 로그인하면 이 기록만 원본으로 쓰고 진행을 기기에 남기지 않는다(저장 실패분만 보낼 대기열 `localStorage` `hoondok:outbox:meditate` 한 건에 두었다가 다시 보낸다). 비로그인 진행은 화면 상태와 탭 `sessionStorage`(`hoondok:guest:meditate`)에만 두었다가, 간직하기 버튼(첫 마침 시트 "적은 글을 간직하려면"·마친 화면의 간직하기 줄)으로 시작한 로그인인 경우에만(탭 `sessionStorage` 간직 표시 `hoondok:guest:meditate-keep`) 로그인 직후 레이아웃(`prefs/prefs-sync.tsx`)에서 한 번, 임시본의 `open_date` 가 오늘 훈독 날짜(KST 05시 경계)와 같고 같은 글이면 `source=guest` 로 올린다(DEC-PWA-039 QE). 날짜가 다른 임시본은 올리지 않는다. 라우터는 `apps/api/app/modules/hoondok/meditate_record/record_router.py` 다.

- 로그인 필수(없으면 401), 응답은 `Cache-Control: private, no-store`. 날짜는 서버 훈독 날짜(`today_kst`, KST 05시 기준)이고 클라이언트 날짜는 받지 않는다. 오늘 편성된 AI 훈독(`AiDailySchedule`) 하나에만 묶는다(훈독 나눔과 같은 판정).
- `GET` → `{ record: MeditationRecord | null }`. 오늘 편성이 없거나 기록이 없으면 `null`.
- `PUT` `{ content_id, progress, source: "user" | "guest" }` → `{ record, kept_existing, completion_recorded }`. 쓰기는 `X-Requested-With`(없으면 403).
  - `content_id` 가 오늘 편성 글이 아니면 409 `{"detail": "오늘 훈독만 저장할 수 있어요"}`.
  - `source=user` 는 덮어쓴다(같은 요청을 반복해도 결과가 같다). `source=guest` 는 오늘 기록이 이미 있고 `progress.finished=true` 면 덮어쓰지 않고 기존 기록을 돌려주며 `kept_existing=true`. 기록이 없거나 마치지 않았으면 손님 진행으로 저장한다.
  - 저장된 기록이 `finished=true` 이고 새김(1)을 건너뛰지 않고 마쳤으며 `prayed=true` 이고(2026-12-17, 웹 `isHoondokDone` 과 같은 규칙 — 조건에 못 미치는 옛 클라이언트의 `finished=true` 는 저장하되 미션은 남기지 않는다) 오늘 `meditate` 완료가 없으면 같은 트랜잭션에서 `mission_logs` 에 남긴다. 이미 있으면 그대로 두고 409 를 내지 않는다. `completion_recorded` 는 이 요청 뒤 오늘 `meditate` 완료가 서버에 있으면 `true` 다(API-HD-004 `today.meditate` 와 같다).
  - 다시 하기로 `finished=false` 를 저장해도 된다. 이때 마침 기록과 `finished_at`(처음 마친 시각)은 지우지 않는다.
- `MeditationRecord` = `{ content_id, open_date, progress, finished_at | null, updated_at }`.
- `progress`(`MeditationProgress`)는 웹 `features/hoondok/meditate/progress.ts` 의 Progress v2 모양이다: `{ v: 2, at: 0~4, short, completed: Step[], skipped: Step[], choice: { find, act }, lines: { find, act }, prayed, finished, marks: string[] }`. `Step` 은 정수 1~4 이고 중복을 지워 정렬한다. `choice.*` 는 `null` 또는 정수 0~3(3 = 내 말로 적기). `lines.*` 는 500자 이하. `marks` 는 50개 이하이고 각 항목은 `"단락순번:시작-끝"`(예전 `"단락순번-문장순번"` 도 허용) 형식이며 중복을 지운다(순서 유지). 불리언은 JSON 불리언만 받는다. 범위·길이·형식을 벗어나면 422 다(웹 parseProgress 와 달리 잘라 저장하지 않는다). 알 수 없는 키는 버린다.
- 관리자 API 는 없다. 진행 본문은 로그·감사 기록에 싣지 않고, Sentry 는 요청 본문을 보내지 않는다(`app/core/sentry.py`). 탈퇴하면 행을 모두 지운다(`UserDataPurger`).
- `API-HD-095` `GET /hoondok/me/meditate/records?before=YYYY-MM-DD&limit=30` — 로그인 필수, `no-store`. `{ items[{ open_date, headline, kinds[] }], next_before }`. 마친 기록(`finished_at` 있음)만 `open_date` 내림차순, `before` 는 그 날짜보다 이전, `limit` 1~60(기본 30). 같은 날 기록이 둘이면 나중에 마친 것. `headline` 은 글의 핵심 문장(`draft.key_sentence`)이고 원문 인용 검사(`quote_ok`)를 넘지 못했거나 글이 지워졌거나 권리가 없으면 `null`. `kinds` 는 실제로 있는 것만 `underline`(원문에서 찾은 밑줄)·`note`(고른 발견 보기나 내 말로 적은 발견)·`practice`(고른 실천 보기나 내 말로 적은 실천)·`prayer`. 보기는 글에서 오므로 글이 없으면 보기로 고른 발견·실천은 빠진다. 개수·연속 일수는 주지 않는다.
- `API-HD-096` `GET /hoondok/me/meditate/records/{open_date}` — 로그인 필수, `no-store`. `{ open_date, headline, source_label, underlines[], choice_label, note, practice, practice_note, prayed, reread_href }`. 기록이 없거나 마치지 않았으면 404. `underlines` 는 `marks` 를 원문 단락에서 잘라낸 문장(웹 밑줄 규칙과 같다), `choice_label` 은 고른 발견 보기, `note` 는 내 말로 적은 발견이나 보기를 고르고 덧붙인 글(둘 다 값이 있을 수 있다), `practice` 는 고른 실천 보기 또는 내 말로 적은 실천, `practice_note` 는 실천 보기를 고르고 덧붙인 글이다. 남긴 카드의 다짐에는 덧붙인 글을 넣지 않는다. `reread_href` 는 그 글이 있는 장의 원문 보기(`/words/{volume}?section=`, 접두 없음)이고 찾지 못하면 `null`. 글이 없으면 글에서 오는 값(`headline`·`source_label`·`underlines`·`choice_label`·`reread_href`)은 비고 적은 글과 기도 여부만 남는다.

## API-HD-097~099 정성 맺기 `/hoondok/me/jeongseong/closings` (ENT-HD-030)

정성 기간(API-HD-009)을 마무리하며 남긴 한 줄·고른 책갈피·고른 길(건네기/간직하기)이다. 기간마다 한 건이다. 로그인 필수(없으면 401), 응답은 `Cache-Control: private, no-store`. 남의 기간이나 없는 기간은 404 다. 개수·연속 일수는 주지 않는다. `note` 는 본인 응답에만 담고 로그·관리자 API·감사 기록에 싣지 않는다. 탈퇴하면 행을 모두 지운다(`UserDataPurger`, 기간보다 먼저).

- `API-HD-097` `PUT /hoondok/me/jeongseong/closings/{period_id}` `{ note: string ≤40(앞뒤 공백 제거, 빈 값 허용), card_id: uuid | null, way: "share" | "keep", closed_on?: YYYY-MM-DD }` → `{ period_id, topic, duration_days, started_on, ended_on, closed_on, note, card_id, way }`. 쓰기는 `X-Requested-With`(없으면 403). 다시 보내면 덮어쓴다.
  - 마친(`completed`)·그만둔(`abandoned`) 기간이거나 오늘이 기간 끝날 이후인 기간만 맺는다. 그 밖(아직 진행 중)은 409. 웹의 이른 맺기는 먼저 그만두기(`DELETE /hoondok/me/jeongseong`)를 한 뒤 맺는다.
  - `closed_on` 을 빼면 서버 훈독 날짜(KST) 오늘이고, 이미 맺은 기간이면 처음 맺은 날을 그대로 둔다. 기간 시작일보다 이르거나 오늘보다 늦으면 422.
  - `card_id` 는 본인이 받은 책갈피(ENT-HD-020)여야 한다. 아니면 422. `note` 41자 이상·알 수 없는 `way` 도 422.
  - `ended_on` 은 기간 끝날과 `closed_on` 중 이른 날이다(이른 맺기면 맺은 날).
  - 2026-12-17(`DEC-PWA-037` D13, 구현 · 미머지): 웹은 "맺기"를 "마치기"로 부르고 `card_id` 없이 `way: "keep"` 만 보낸다. 099 의 `card`·`received` 도 그리지 않는다. 필드와 `jeongseong_closings.card_id`·`way` 는 남긴다 — 새 화면은 쓰지 않음, 다음 배포에서 정리 후보.
- `API-HD-098` `GET /hoondok/me/jeongseong/closings` → `{ items[{ period_id, topic, duration_days, started_on, ended_on, closed_on, note }] }`. 맺은 정성 전부를 `closed_on` 내림차순(같으면 나중에 저장한 것 먼저)으로 준다.
- `API-HD-099` `GET /hoondok/me/jeongseong/closings/{period_id}` → 098 한 줄 + `{ resolution, way, card, received[] }`. 맺지 않은 기간도 404. `card` 는 고른 책갈피(`CardReceiptItem` — API-HD-051 한 줄과 같은 모양, 권리에 따른 `can_read_full_text` 포함)이고 고르지 않았거나 공개가 내려간 카드면 `null`. `received` 는 `started_on`~`ended_on` 에 받은 책갈피를 받은 날 오름차순으로 준다(같은 카드는 한 번, 공개 중인 카드만).

## API-HD-100~106 나만의 모음 `/hoondok/me/collections` (ENT-HD-031·032)

받은 책갈피(ENT-HD-020)를 사용자가 이름 붙인 모음에 담는다. 모음은 본인만 본다 — 공유·공개 없음. 로그인 필수(없으면 401), 쓰기는 `X-Requested-With`(없으면 403), 응답은 `Cache-Control: private, no-store`. 남의 모음이나 없는 모음은 404 다. 모음 이름은 본인 응답에만 담고 로그·관리자 API 에 싣지 않는다. 담긴 책갈피는 API-HD-051 처럼 공개 중인 카드만 보이고 `card_count` 도 그것만 센다. 모음 전체 합계·순위는 주지 않는다. 탈퇴하면 모음과 항목을 모두 지운다(`UserDataPurger`).

- `API-HD-100` `GET /hoondok/me/collections` → `{ items[{ id, name, is_default, card_count, covers[{ card_id, work_title, kind }] }] }`. 기본 모음("다시 읽고 싶은 말씀")이 없으면 이때 만든다(동시 요청에도 한 개). 기본 모음이 맨 위, 나머지는 최근 만든 것 먼저. `card_count` 는 보이는 책갈피와 훈독 카드(API-HD-108 에 보이는 것)의 합이다. `covers` 는 두 종류를 섞어 최근 담은 것 최대 3장이고, `kind` 는 `bookmark`(`card_id` = 책갈피 id) 또는 `meditation`(`card_id` = 네 단계 훈독 기록 id)이다.
- `API-HD-101` `POST /hoondok/me/collections` `{ name }` → 201 + 100 한 줄. `name` 은 앞뒤 공백을 지운 뒤 1~20자, 아니면 422. 같은 이름도 허용한다.
- `API-HD-102` `GET /hoondok/me/collections/{collection_id}` → `{ id, name, is_default, card_count, items[CardReceiptItem + { kind: "bookmark", added_at }], meditation_items[{ kind: "meditation", added_at, card: MeditationCard }] }`. 두 목록 모두 최근 담은 것 먼저(`items` 한 줄은 API-HD-099 `card` 와 같은 모양). 섞어 보이려면 `added_at` 으로 합친다.
- `API-HD-103` `PATCH /hoondok/me/collections/{collection_id}` `{ name }` → 100 한 줄. 기본 모음도 이름을 바꿀 수 있다. 이름 규칙은 101 과 같다.
- `API-HD-104` `DELETE /hoondok/me/collections/{collection_id}` → 204. 담긴 항목도 함께 지우고 책갈피는 남는다. 기본 모음은 409.
- `API-HD-105` `PUT /hoondok/me/cards/{card_id}/collections` `{ collection_ids[] }` → `{ card_id, collection_ids[] }`. 이 책갈피가 속할 모음을 한 번에 정한다 — 빠진 모음에서는 빼고 이미 담긴 항목은 그대로 둔다(멱등, 중복 id 는 한 번). 받지 않은 책갈피면 422, 남의·없는 모음이 하나라도 있으면 404(422 를 먼저 본다). 기본 모음이 없으면 만든다.
- `API-HD-106` `DELETE /hoondok/me/collections/{collection_id}/items/{card_id}` → 204. 담겨 있지 않아도 204, 남의·없는 모음은 404.
- 훈독 카드를 담고 빼는 것은 API-HD-111·112 다.

## API-HD-107~112 내 카드 `/hoondok/me/meditate/record/card(s)` (ENT-HD-029·032)

네 단계 훈독 마침 화면에서 만든 카드(그날 말씀에서 고른 한 문장 + 다짐을 넣을지)를 계정에 남긴다. 네 단계 훈독 기록(ENT-HD-029) 한 건에 카드 하나이고, 카드는 그 기록 id(`record_id`)로 가리킨다. 로그인 필수(없으면 401), 쓰기는 `X-Requested-With`(없으면 403), 응답은 `Cache-Control: private, no-store`. 본인 것만 보이고 공유·공개 없음, 개수 합계·순위 없음. 고른 문장·다짐은 본인 응답에만 담고 로그·감사 기록·관리자 API 에 싣지 않는다. 탈퇴하면 기록 행과 함께 지운다(`UserDataPurger`, 모음 항목이 먼저).

- `MeditationCard` = `{ record_id, open_date, sentence, include_vow, vow | null, source_label, work_title, kept_at, shared_at | null, collection_ids[] }`. `vow` 는 `include_vow` 일 때만 적용 단계에서 고르거나 적은 실천(따로 저장하지 않고 기록에서 읽는다). `source_label` 은 글의 위치(`location_label`), `work_title` 은 `content_rights.work_title`. `collection_ids` 는 담은 모음(담은 순).
- `API-HD-107` `PUT /hoondok/me/meditate/record/card` `{ content_id, sentence ≤2000, include_vow=false }` → `MeditationCard`. 오늘(서버 훈독 날짜) 편성 글의 기록에만 남긴다.
  - `content_id` 가 오늘 편성이 아니면 409 `"오늘 훈독만 저장할 수 있어요"`, 기록이 없거나 마치지 않았으면(`finished_at` 없음) 409 `"마친 훈독에만 카드를 남길 수 있어요"`. 웹은 API-HD-094 로 마친 진행을 저장한 뒤 부른다.
  - `sentence` 는 앞뒤 공백을 지운 뒤 그날 말씀에 있는 문장이어야 한다 — 그은 밑줄 글귀(`marks` 를 원문에서 자른 것, API-HD-096 `underlines` 와 같다) 또는 원문 인용 검사(`quote_ok`)를 넘은 핵심 문장(`draft.key_sentence`). 아니면 422 `"그날 말씀에 있는 문장만 카드에 남길 수 있어요"`. 원문 권리가 없거나 글이 지워졌어도 422. 저장하는 값은 서버가 찾은 문장이다.
  - `include_vow=true` 인데 실천이 없으면 422.
  - 하루 한 장 — 편성이 바뀌어 같은 날 기록이 둘이면 다른 기록의 카드(와 그 모음 항목)는 같은 트랜잭션에서 내린다.
  - 다시 보내면 문장·다짐 포함 여부만 고친다(멱등). `kept_at`(처음 남긴 시각)·`shared_at` 은 그대로 둔다. API-HD-094 진행 저장은 카드 칼럼을 건드리지 않는다.
- `API-HD-108` `GET /hoondok/me/meditate/record/cards` → `{ items[MeditationCard] }`. `kept_at` 내림차순. 글이 지워졌거나 원문 권리(`allowed`·`scope_full_text`)가 빠진 글의 카드는 빠진다(모음 장수·미리보기·상세도 같은 거름).
- `API-HD-109` `DELETE /hoondok/me/meditate/record/cards/{record_id}` → 204. 남기지 않기 — 카드 칼럼(문장·다짐 포함 여부·남긴 시각·건넨 시각)을 비우고 담긴 모음 항목도 같은 트랜잭션에서 뺀다. 훈독 기록 자체는 남는다. 카드가 없어도 204, 남의·없는 기록은 404.
- `API-HD-110` `POST /hoondok/me/meditate/record/cards/{record_id}/shared` → `MeditationCard`. 건넴 표시 — 처음 건넨 시각만 남긴다(API-HD-050 과 같은 규칙). 남긴 카드가 아니거나 108 에 보이지 않는 카드는 404.
- `API-HD-111` `PUT /hoondok/me/meditate/record/cards/{record_id}/collections` `{ collection_ids[] }` → `{ record_id, collection_ids[] }`. API-HD-105 와 같은 규칙(멱등, 빠진 모음에서 뺀다, 중복 id 는 한 번, 기본 모음이 없으면 만든다). 108 에 보이는 내 카드가 아니면 422, 남의·없는 모음이 하나라도 있으면 404(422 를 먼저 본다).
- `API-HD-112` `DELETE /hoondok/me/collections/{collection_id}/meditation-items/{record_id}` → 204. 담겨 있지 않아도 204, 남의·없는 모음은 404. 카드는 남는다.

## API-HD-113~117·146·147 한 줄 기록·묵상 답 `/hoondok/me/notes` (ENT-HD-033)

로그인 필수(401), 쓰기는 `X-Requested-With`(403). 응답은 모두 `Cache-Control: private, no-store`. 본문은 본인에게만 돌려주고 로그·관리자 API 에 싣지 않는다. 날짜(`note_date`)는 서비스 하루(KST 05시 기준)이고 서비스 오늘보다 뒤이거나 2025-01-01 보다 앞이면 422.

- `API-HD-113` `PUT /hoondok/me/notes/daily/{note_date}` `{ text ≤200, keep_existing=false }` → `{ note: Note | null, kept_existing }`. 그날 한 줄을 덮어쓴다(멱등). 앞뒤 공백을 지운 글이 비면 지우고 `note: null`. `keep_existing=true` 는 그날 한 줄이 이미 있으면 그대로 두고 `kept_existing: true` — 비로그인 탭 임시본·예전 기기 값을 올릴 때 쓴다.
- `API-HD-114` `GET /hoondok/me/notes/daily?before=&limit=30(≤60)` → `{ items[Note], next_before }`. 날짜 내림차순, `before` 는 그 날짜 미만, `limit` 은 날짜 수.
- `API-HD-115` `POST /hoondok/me/notes/pray` `{ id, note_date, card_id?, text 1~100 }` → 201 `Note`. 쓸 때마다 한 건. `id` 는 클라이언트가 정하고 같은 id 로 다시 보내면 있는 한 줄을 돌려준다(재전송이 한 건). 남이 쓴 id 는 409.
- `API-HD-116` `GET /hoondok/me/notes/pray?before=&limit=` → API-HD-114 와 같은 모양. 같은 날은 최근에 쓴 순이고 한 날짜의 한 줄은 쪽을 나누지 않는다.
- `API-HD-117` `DELETE /hoondok/me/notes/{note_id}` → 204. 남의·없는 한 줄은 404.
- `API-HD-146` `PUT /hoondok/me/notes/meditate` `{ summary_id, question_index 0~4, question 1~200, volume 1~512, section_position?(≥0), text ≤500 }` → `{ note: MeditateNote | null }`. `(summary_id, question_index)` 마다 한 건을 덮어쓴다(멱등). 앞뒤 공백을 지운 글이 비면 지우고 `note: null` `[가정]`. `note_date` 는 서버가 정한 저장한 날(서비스 하루)이고 고칠 때마다 그날로 바뀐다. `question`·`volume`·`section_position` 은 보낸 값으로 덮어쓴다(요약을 다시 읽지 않는다). 날짜 422 는 없다.
- `API-HD-147` `GET /hoondok/me/notes/meditate?volume=&summary_id=&before=&limit=30(≤60)` → `{ items[MeditateNote], next_before }`. API-HD-114 와 같은 쪽 나누기(날짜 내림차순, 같은 날은 최근 순, `limit` 은 날짜 수). `volume`·`summary_id` 를 주면 그 권·요약의 답만 준다. daily·pray 목록에는 섞이지 않는다.
- `MeditateNote` = `{ id, note_date, summary_id, question_index, question, volume, section_position | null, text, created_at, updated_at }`. 지우기는 API-HD-117(`id`).

## API-HD-118~119 읽음 표시 `/hoondok/me/read-ranges` (ENT-HD-034)

로그인 필수(401), 본인 것만, 응답 `Cache-Control: private, no-store`. 범위는 원문 뷰 청크 번호 `[start, end]`(양끝 포함)이고 끝까지 읽은 구간만 담는다. 범위·권 이름은 로그에 남기지 않는다. 관리자 API 없음.

- `API-HD-118` `GET /hoondok/me/read-ranges?volume=` → `{ volume, ranges[[start, end]] }`. 기록이 없으면 `ranges: []`.
- `API-HD-119` `POST /hoondok/me/read-ranges` `{ items[1~40]: { volume ≤512, ranges[1~400]: [start, end] (0 ≤ start ≤ end ≤ 1,000,000) } }` → `{ items[{ volume, ranges }] }`(합친 뒤 값). 기존 범위와 합집합으로 합치고(겹치거나 바로 이어지면 하나로) 처음 번호 순으로 놓아 권마다 마지막 400개만 둔다(웹 `addRange` 와 같은 규칙). 사용자마다 최근에 쓴 40권만 남긴다. 같은 요청의 같은 권은 한 행으로 합친다. 다시 보내도 결과가 같다(멱등).
- `Note` = `{ id, kind: daily|pray, note_date, card_id(pray 에서 본 말씀 카드, daily 는 null), text, created_at, updated_at }`.

## API-HD-152~154 사진 카드 바탕

- 계정별로 최대 두 장을 저장한다. GET은 본인의 `{id, jpeg}` 목록만 반환한다. 사진 응답은 `private, no-store`다.
- POST는 `{owner, jpeg}`를 받는다. owner는 세션 전환 확인용이며 로그인 계정과 다르면 403이다. JPEG는 긴 변 1920px 이하, Base64 960000자 이하로 제한한다. 서버가 메타데이터를 제거하고 다시 인코딩한 결과를 201로 반환한다. 중복·한도 초과·자리 충돌은 409다.
- DELETE는 본인 소유 사진만 삭제하며 존재 여부와 관계없이 204를 반환한다. 로그아웃 시 유지하고 계정 탈퇴 시 삭제한다.

## API-HD-120~121 화면 설정 `/hoondok/me/prefs` (ENT-HD-035)

로그인 필수(401), 쓰기는 `X-Requested-With`(403), 본인 것만, 응답 `Cache-Control: private, no-store`. 값은 로그에 남기지 않는다. 관리자 API 없음. 모르는 키·목록 밖 값·넘치는 개수는 422(잘라 저장하지 않는다).

- `UserPrefs` = `{ favorites: { menu[≤40 메뉴 id `^[a-z0-9][a-z0-9-]{0,39}$`], works[≤60 { series 1~512, title 1~200 }] }, card_looks: { 카드 id(UUID): { format: feed|story, bg: field|sunlit|lake|orchard|book, src: full|book } }, highlight_color: 1|2|3|null, updated_at|null }`. 즐겨찾기 중복은 순서를 지키며 하나로 줄인다. 카드 모양은 오래전에 고른 것이 앞이고 최근 200장만 둔다.
- `API-HD-120` `GET /hoondok/me/prefs` → `UserPrefs`. 저장한 적이 없으면 빈 값·`highlight_color: null`·`updated_at: null`. 저장값에 모양이 틀린 칸이 있으면 그 칸만 버린다.
- `API-HD-121` `PATCH /hoondok/me/prefs` `{ favorites?, card_looks?(≤200), highlight_color?, source: user|device = user }` → `UserPrefs`. 보낸 칸만 바꾼다. `source=user`: 즐겨찾기는 통째로 바꾸고, 카드 모양은 보낸 카드만 바꿔 맨 뒤(최근)로 옮기고, 색은 바꾼다. `source=device`(로그인 전 기기 값 한 번 올리기): 즐겨찾기는 서버 값 뒤에 없는 것만 더하고(합집합, 서버 순서 우선), 카드 모양은 서버에 없는 카드만 더하고, 색은 서버에 없을 때만 넣는다.

## API-HD-122~125 최근 검색 `/hoondok/me/recent-searches` (ENT-HD-036)

로그인 필수(401), 쓰기는 `X-Requested-With`(403), 본인 것만, 응답 `Cache-Control: private, no-store`. 검색어는 화면의 "최근 검색" 에만 쓰고 통계·추천·분석에 쓰지 않는다. 로그·오류 수집·관리자 API 에 싣지 않는다. 검색어는 주소(쿼리·경로)에 싣지 않고 본문으로만 받는다. 말씀 검색(API-HD-015) 자체의 로그 정책은 그대로다.

- `RecentSearch` = `{ id, query, searched_at }`. 목록은 최근 것이 앞이고 사용자마다 10개까지 둔다.
- `API-HD-122` `GET /hoondok/me/recent-searches` → `{ items[RecentSearch] }`.
- `API-HD-123` `POST /hoondok/me/recent-searches` `{ queries[1~10]: 앞뒤 공백을 지운 1~200자 }` → `{ items[RecentSearch] }`(저장 뒤 목록). `queries` 앞쪽이 최근이다. 같은 말은 한 줄로 두고 맨 앞으로 옮긴다. 11번째부터 오래된 것을 지운다.
- `API-HD-124` `DELETE /hoondok/me/recent-searches/{search_id}` → 204. 남의·없는 id 는 404.
- `API-HD-125` `DELETE /hoondok/me/recent-searches` → 204. 내 최근 검색을 모두 지운다.

## API-HD-126~128 맞춤 첫 말씀 답 `/hoondok/me/personal` (ENT-HD-037)

로그인 필수(401), 쓰기는 `X-Requested-With`(403), 본인 것만, 응답 `Cache-Control: private, no-store`. 값은 본인 화면의 말씀 맞춤에만 쓰고 로그·오류 수집·분석·통계·관리자 API 에 싣지 않는다. 고르기 계산은 웹이 기기에서 한다. 자유 글은 받지 않고 웹의 고정 선택지 키만 받는다 — 모르는 키·목록 밖 값·넘치는 개수는 422.

- `PersonalAnswers` = `{ interests[≤22 관심 주제 id], moods[≤2 마음 id], reading_time: dawn|commute|noon|night|null, reading_length: short|long|null, updated_at|null }`. 중복은 순서를 지키며 하나로 줄인다.
- `API-HD-126` `GET /hoondok/me/personal` → `PersonalAnswers`. 저장한 적이 없으면 빈 값·`updated_at: null`. 저장값에 목록 밖 값이 있으면 그 값만 버린다.
- `API-HD-127` `PUT /hoondok/me/personal` `{ interests?, moods?, reading_time?, reading_length?, source: user|device = user }` → `PersonalAnswers`. 답 전체를 바꾼다. 모두 비우면 행을 지운다. `source=device`(로그인 전 기기 답 한 번 올리기): 계정에 답이 하나라도 있으면 바꾸지 않고 계정 값을 돌려준다.
- `API-HD-128` `DELETE /hoondok/me/personal` → 204. 없어도 204.

## API-HD-129~133·138 공식 정성 (ENT-HD-038) — 확정 · 구현(미머지)

`DEC-PWA-038`(결정 기록 D19~D24). 모임과 함께 지운 API-HD-042 를 되살리지 않고 새 ID 를 쓴다. 교회·모임 단위는 두지 않는다.

- 관리자(API-HD-129~131): `viewer` 는 목록만, 등록·수정은 `admin` 이상(아니면 403). 쓰기는 `X-Requested-With`·감사 기록(`official_jeongseong.create`·`official_jeongseong.update`). 입력은 이름(1~40)·소개 한 줄(1~80)·시작일·기간(1~365일)·협회 공지 링크(선택, `https://`). 목록은 시작일 최근 순이고 상태·오늘 일차·끝날·정확한 참여 수(그만두지 않은 서로 다른 사용자, 삭제 사용자 제외)를 함께 준다. 단건 조회는 없다.
- 상태는 저장하지 않고 날짜로 정한다: 시작 전 `upcoming` → 시작일~끝날 `ongoing` → 끝난 뒤 `completed`. 등록 시작일은 오늘 이후(지난 날 422). 진행이 시작되면 시작일·기간·공지 링크를 바꿀 수 없고(다른 값이면 409, 같은 값은 통과) 이름·소개만 고친다. 날짜가 겹치는 공식 정성은 409(동시 진행 1개). 이름을 바꾸면 참여 행의 정성 주제도 같은 이름으로 맞춘다.
- 공개 조회(API-HD-132, 인증 없음·항상 200): `{official}` — 진행 중인 것, 없으면 가장 가까운 예정 하나, 없으면 null. 이름·소개·시작일·기간·끝날·공지 링크·상태·오늘 공식 일차(시작 전 null)·익명 참여 수(`HOONDOK_TOGETHER_MIN_COUNT`(기본 10) 미만 null, `DEC-PWA-040`). 이름 목록·개인별 진행은 어느 응답에도 없다(비감시 원칙).
- 함께하기(API-HD-133, 201 `JeongseongOfficialPeriod`): 로그인 필수. 본문 `{official_id}`. 위 공개 조회가 돌려주는 공식 정성만 받는다(아니면 409, 없으면 404). 이미 함께하면 그 참여를 그대로 돌려준다. 공식 1개 + 개인 1개를 동시에 둔다(ENT-HD-004 부분 unique 종류별). 일차는 공식 시작일 기준이고 늦게 참여해도 놓친 앞날은 내지 않는다(`joined_on` 부터 센다).
- 그만하기(API-HD-138, 204): 진행 중인 공식 참여를 `abandoned` 로 바꾼다. 개인 정성은 그대로. 함께하지 않으면 404. API-HD-009 DELETE 는 개인 정성만 다룬다.
- API-HD-009 GET 에 `official`(진행 중인 공식 참여, 없으면 null)을 더했다. `period`·`last_ended` 는 개인 정성 그대로. 공식 기간이 끝나면 읽는 시점에 `completed` 로 바꾸고 마무리 카드 자리(정원)에 남긴다.
- 정성 말씀을 따로 편성하지 않는다 — 오늘의 공통 훈독 그대로(D22). 시작일 알림은 그날 아침 알림 본문 끝에 한 줄로 붙인다(알림 켠 사람에게 한 번, 그날 알림을 보낼 수 없으면 생략, D24). 알림 일차 접두는 공식 정성을 먼저 쓴다.

## API-HD-134~137 이번 주 책갈피 `/hoondok/me/weekly-bookmark(s)` (ENT-HD-039)

`DEC-PWA-035`(D6·D9~D12, QB). 책갈피는 주 1장이고 한 주는 일요일(KST 05시 서비스 하루)에 시작한다. 주는 언제나 서버 오늘로 정하고 클라이언트 날짜를 받지 않는다. 로그인 필수(없으면 401), 쓰기는 `X-Requested-With`(없으면 403). 비로그인은 서버를 부르지 않고 기기(localStorage)에 주 단위로 둔다.

- 카드는 기기가 고른다(진행 중 정성 주제 → 지난주 엮은 날들의 편성 주제 → 관심·마음·일반). 서버는 그 주에 처음 넣은 카드만 지키고 고른 이유는 종류(`basis`: `jeongseong`·`woven`·`general`, 이관분은 `legacy`)만 저장한다. 관심 주제·요즘 마음 값은 저장하지 않는다.
- 응답(API-HD-134~136·156 공통): `today` · `this_week` · `last_week` · `last_week_topics`(지난주 엮은 날마다 그날 AI 훈독 편성 주제(API-HD-139), 없으면 그날 진행 중이던 정성 주제가 책갈피 주제 태그일 때 그 값. 중복 없이 날짜순) · `has_pinned_week`(꽂아 둔 주가 하나라도 있음). 주는 `week_start` · `card`(넣지 않았거나 지금 공개되지 않은 카드면 null) · `basis`(null = 아직 넣지 않음) · `opened`(그 주 봉투를 열었음) · `pinned` · `pinned_on`(꽂힌 서비스 하루 — 누른 날, 누르지 않았으면 다음 주 월요일, 꽂히지 않았으면 null) · `lines`(엮인 줄 `{open_date, text, work_title}`, 날짜순) · `star_dates`(별이 켜진 날). `has_pinned_week` 는 API-HD-137 목록과 같은 기준(지금 공개된 카드)으로 센다.
- API-HD-135 `PUT` 본문 `{card_id, basis}`. 그 주에 이미 넣었으면 바꾸지 않고 그대로 돌려준다(동시 요청도 한 행). 처음 넣을 때 받은 기록(ENT-HD-020)도 남긴다. 공개 카드가 아니면 404, `basis` 가 목록 밖(`legacy` 포함)이면 422.
- API-HD-136 `POST …/pin` 은 지난주 행의 `pinned_at` 을 처음 누른 시각으로 남긴다(다시 눌러도 유지, 이미 자동으로 꽂힌 주는 바꾸지 않는다). 지난주 책갈피가 없으면 404. 누르지 않아도 다음 주 월요일 05시부터는 꽂힌 것으로 본다 — 조회할 때 날짜로 계산하고 따로 도는 작업은 없다(QB).
- API-HD-156 `POST …/open` 은 이번 주 행의 `opened_at` 을 처음 연 시각으로 남긴다(다시 열어도 유지). 이번 주 책갈피가 없으면 404. 봉투는 한 번 열면 그 주 내내 어느 기기에서나 열려 있다 — 받은 기록(ENT-HD-020)은 카드를 넣기만 해도 생기고 처음 받은 날을 지키므로 이 판정에 쓰지 않는다.
- 엮인 줄은 저장하지 않고 그 주 네 단계 훈독 기록(ENT-HD-029)에서 계산한다. 날마다 마친 기록 1건의 남긴 카드 문장, 없으면 첫 밑줄이다. 원문 권리가 없거나 밑줄이 없는 날은 줄이 없고 별만 켜진다. 별은 연속일·하늘과 같은 기준이다.
- API-HD-137 `GET ?before=&limit=`(기본 10, 1~30): 꽂아 둔 주(누른 주 + 자동으로 꽂힌 주)만 최근 주부터. `before` 는 그 `week_start` 미만이고, 더 있으면 `next_before` 로 이어 읽는다.
- 주 경계 계산(API-HD-004 `practice/streak.py`·`clock.week_start`)도 일요일 시작이다.

## API-HD-073 `GET /admin/hoondok/stats/today` — 관리자 오늘 운영

관리자 첫 화면(`/dashboard`)이 쓰는 읽기 전용 요약이다. 날짜는 KST 오늘이다. 응답에는 **개수와 상태만** 담고, 사용자 식별자·메모·질문 본문은 넣지 않는다. 읽기만 하므로 감사 기록은 남기지 않는다.

- `checks.ai_daily.status`: 사용자 화면(AI 훈독 오늘)과 같은 판정이다.
  - `published`: 오늘 편성된 글이 있고, 본문이 있고, `천성경.pdf` 권리가 `allowed` 이면서 `scope_full_text` 다.
  - `no_right`: 편성은 했지만 본문이 비었거나 권리 기준을 넘지 못해 사용자에게 숨겨진 상태다.
  - `missing`: 오늘 편성된 글이 없다.
  - 글이 있으면 `title`(`draft.title`)과 `location_label` 을 함께 보낸다.
- `checks.card`: `status` 는 `pick_today_card` 와 같은 규칙으로 `pinned` / `rotation` / `none` 중 하나이고, `active_count` 를 함께 보낸다.
- `checks.push`
  - `sent_today`: `last_sent_on` 이 오늘인 구독 수
  - `failing`: `failed_count > 0` 인 구독 수
  - `enabled_users`: 알림을 켠 사용자 수(삭제 사용자 제외)
  - 발송 로그가 없으므로 구독 단위로만 센다.
- `week[7]`: 오늘부터 7일. 날짜마다
  - `ai_daily`: `ready`(편성됨) / `empty`(편성 없음)
  - `card`: 위 `checks.card` 와 같은 판정
- `queue`: 처리를 기다리는 개수
  - `ai_daily_failed`: 생성 실패
  - `ai_daily_empty_days`: 오늘부터 7일 중 편성이 빈 날 수
  - `questions_pending`
  - `summaries_in_review`: draft + review
  - `rights_pending`
  - `ingest_failed`: 적재 현황 `failed_count` 와 같은 정의로, 실패 작업이 있는 서로 다른 파일명 수
- `today`: 모두 삭제 사용자를 뺀다.
  - `read_users{today, yesterday}`: read 미션을 완료한 서로 다른 사용자 수
  - `ai_questions{today, yesterday}`: `hoondok_ask_usage.used` 합. 환불된 질문은 빠진다.
  - `jeongseong{total, by_duration{"7","21","40"}}`: 진행 중인 정성 기간 수
- 오류: 401 미인증, 403 비관리자.

## AI 훈독 편성표·대량 생성 (API-HD-074~077)

콘텐츠는 날짜 없이 보관함에 쌓이고, 편성표(`hoondok_ai_daily_schedule`, 날짜 PK)가 KST 날짜마다 1건을 정한다. 같은 글을 여러 날에 다시 편성할 수 있다. 승인 단계는 없다. 쓰기마다 `log_audit`(`ai_daily.schedule`·`ai_daily.unschedule`).

- 사용자 화면(`/hoondok/ai-daily/today`)은 오늘 편성된 글을 보여 준다. 그림은 그 글의 편성일 중 하루라도 오늘 이전·오늘이면 공개된다. `work_title` 은 원문 책 이름(`content_rights.work_title`)이다. `paragraph_count` 는 그 절(`toc_slug`)의 전체 말씀 수(목차 값), `volume` 은 원문 권(`content_rights.volume`)이다. `prev_range`·`next_range`(`{paragraph_from, paragraph_to}` | null)는 같은 절의 준비된(`ready`) 글 가운데 오늘 구간과 겹치지 않고 바로 앞·뒤에 있는 구간 번호다 — 편성 여부와 무관하고(아직 편성 전인 구간도 번호만 나간다) 글은 싣지 않는다. 앞은 끝 번호가 가장 늦은 것, 뒤는 시작 번호가 가장 이른 것이며 같으면 짧은 쪽이다 `[가정]`. `start_chunk_index`(int | null)는 오늘 구간 첫 말씀이 들어 있는 원문 청크 번호로, 원문(Qdrant)에서 절 제목 뒤 첫 말씀을 찾아 만든다(새 DB 칼럼 없음) — 웹의 "책에서 읽기"가 이 값이 있으면 그 구간(`/words/{volume}?at=`)으로, 없으면(원문 저장소 오류·못 찾음) 권 처음으로 간다. 오늘은 서비스 하루(KST 05:00 시작)라 00:00~04:59 에는 전날 편성이 나간다.
- 콘텐츠 목록·상세 응답의 편성 집계: `air_count`(오늘까지 나간 날 수), `last_aired`(오늘 포함 마지막 날), `next_aired`(내일부터 가장 가까운 날).
- 오늘·앞으로 편성된 글은 다시 만들기·삭제가 409 다. 지난 편성만 있는 글을 지우면 그 편성 행도 함께 지운다 `[가정]`. 편성된 글을 원문과 다른 오늘의 문장으로 저장하면 400.
- `API-HD-074`
  - `GET ?start=&end=` → `AiDailyScheduleDay[]`(`{day, content{id, title, location_label, …}}`, 편성된 날만). `end < start` 422, 62일 초과 422.
  - `PUT {days[1..31], content_id}` → 그 날짜들을 이 글로 바꾼 결과 `AiDailyScheduleDay[]`. 지난 날짜 409, 글이 없으면 404, 준비되지 않은 글 409, 권리 없음 403, 오늘의 문장 원문 불일치 400.
  - `DELETE ?days=`(1~31개) 204. 지난 날짜 409.
- `API-HD-139` `PUT /schedule/topic {days[1..31], topic}` → `AiDailyScheduleDay[]`. 편성된 날들의 주제(책갈피 주제 태그 23개 중 하나, null 이면 비움)를 정한다. 지난 날짜·편성 안 된 날이 하나라도 있으면 409, 목록 밖 주제 422. 한 날에 주제 하나. 그날 글을 바꿔도 주제는 남는다. 감사 기록 `ai_daily.schedule_topic`. 사용자 화면 `AiDailyToday.topic` 으로 내려간다.
- `API-HD-075` `days`(1~62, 기본 14)개 빈 날을 채울 후보 순서 — 한 번도 편성 안 된 글(만든 순) 먼저, 그다음 마지막 편성일이 오래된 순으로 돌아가며 고른다. 저장하지 않는다.
- `API-HD-076` `{items[AiDailyCreate ≤7]}` 202 → `AiDailyResponse[]`(모두 `generating`). 범위 하나라도 틀리면 아무것도 만들지 않는다(422/400). 생성은 순서대로 하나씩 돈다.
- `API-HD-077` 외부 AI 대량 가져오기(최대 5범위)
  - `prompt/batch` `{items}` → `{items[AiDailyPreview], prompt}`. 프롬프트는 범위마다 `### 범위 i` 원문을 싣고, 답을 **원소가 정확히 N개인 JSON 배열 하나**(범위 순서대로, 원소는 단건 가져오기와 같은 키)로 요구한다.
  - `import/batch/check` `{items, raw, source, strict}` → `{items[{index, ok, error, preview}]}`. 저장하지 않는다. 개수가 다르거나 JSON 이 아니면 400.
  - `import/batch` `{items[AiDailyImport]}` 201 → `AiDailyResponse[]`. 하나라도 틀리면 아무것도 저장하지 않고 400 `"{n}번째 범위: …"`.

## 원문 기반 AI 요약

- 단위는 천성경 절(`slug` = `cheon-PP-CC-SS`)이다. 콘텐츠 계약: `lead`·`key_points`·`body`(Tiptap JSON)·`evidence[{claim, from, to}]`(절 안 말씀 번호 범위)·`reflection_questions[]`·`uncertainty[]`·`images[{kind: concept|scene, asset_id, alt, caption}]`(종류별 한 장)·`source{edition, locator, sha256, paragraph_from, paragraph_to, text?}`·`generation{text_model, text_score, text_rounds, image_scores, image_rounds}`. 원문 전문(`source.text`)은 선택이며, 없으면 `sha256`은 판본 파일 해시로 보존한다.
- `GET /hoondok/ai-summaries`는 원시 `volume`으로 필터링하며 공개 개정본이 있는 단위만 낸다(초안·내린 단위는 제목도 내보내지 않는다). 권리 원장이 `allowed`이면서 `scope_full_text=true`인 저작물만 포함한다. `section_position`은 절이 속한 장의 원문 뷰 목차 위치(`volume_sections.position`, 천성경 목차는 편·장까지)이며 찾지 못하면 `null`이다. `book_series`(목록·상세)는 서고와 같은 저작물 묶음 키(`content_rights.book_series`)이고 원장에 비어 있으면 `null`이다.
- 상세·이미지는 공개 개정본만 조회하며 매 요청 권리를 다시 확인한다. 미공개·내림·권리 미허용은 404다. 응답은 `private, no-store`다. 공개 응답에는 `uncertainty`·`generation`·원문 검수 메모·검수 여부가 없다(관리자 응답에만).
- 상태(`review_status`, 소문자 직렬화): `draft` → `review`(`request_review`) → `published`(`publish`) → `withdrawn`(`withdraw`) → `published`(`publish`로 복귀). `return_to_draft`는 `review` → `draft`. 작업본 저장은 상태를 `draft`로 되돌리되 기존 공개본은 유지한다. 공개 뒤 고친 작업본을 내리면 상태는 `draft`·`review`를 유지해 검수 없이 재공개되지 않는다. 버전 충돌은 409이고 변경은 감사 기록에 남는다. 공개본은 불변 스냅샷이다.
- 공개 조건: 판본·위치, 원문 범위를 연결했다면 검수 확인과 실제 Qdrant 원문 청크 대조(저작물·연속 범위·스냅샷), 연결하지 않았다면 `paragraph_from`·`to`, 이미지 소유권과 대체 텍스트가 있는 개념·장면 그림 각 한 장. 원문 판본을 임의로 교정하지 않는다. Tiptap JSON의 허용된 문단·서식과 http(s) 링크만 저장한다.
- `GET /admin/hoondok/ai-summaries/cheonseong-toc?status=&pyeon=`는 `content/ai-summaries/cheonseong-toc.json`(원문 없는 편·장·절 구조 199절)에 단위 상태(`none`·`draft`·`review`·`published`·`withdrawn`), 공개 여부, 그림 수, `generation.text_score`, 수정일을 합친 발행 관리 목록이다.

본문 표현 버전은 `body_version`(기본 1, 리치 본문 2)으로 구분한다.

- v2는 문단 정렬, 밑줄·HEX 글자색·강조색·12~64px 글자 크기, 표, 본문 이미지·두 이미지 나란히 배치를 허용한다. 이미지에는 URL 대신 해당 요약 소유의 `asset_id`를 저장한다. 서버는 노드 중첩과 속성 허용 목록을 검사한다.
- YouTube 노드는 11자리 `video_id`와 0 이상의 `start_seconds`만 받는다. 임의 iframe·HTML·외부 이미지 URL을 저장하지 않는다. 웹 렌더러가 정해진 공급자 URL을 구성한다.
- 공개 상세의 `assets`는 공개 개정본의 그림(`images`)·본문에서 실제 사용하는 자산만 포함한다. 이미지 조회 역시 이 합집합으로 제한하며, 작업본에만 추가한 이미지와 다른 요약의 자산은 공개할 수 없다. 관리자·공개 이미지 URL은 자산 응답으로 제공하며 저장된 본문을 URL로 덮어쓰지 않는다. 업로드 응답의 `width`·`height`는 이미지 비율 유지에 사용한다.
- 업로드는 PNG·JPEG·WebP, 최대 10MB·3,600만 화소이며 실제 이미지 디코딩을 검증한다. 본문 이미지를 추가하더라도 공개에는 개념·장면 그림이 필요하다.

### 관리자 원문 선택과 리치 본문

- `GET /admin/hoondok/source-books`, `POST /source-books/{right_id}/snapshots`, `GET /source-snapshots/{id}/passages`로 등록 원문을 탐색한다. 문단 식별자는 해당 불변 원문 스냅샷에 속하며 공식 장절 번호가 아니다. 목차는 탐색에만 사용한다.
- `/admin/hoondok/source-ranges`는 선택 범위 생성·조회·수정과 `/{id}/split`, `/{id}/merge`를 제공한다. `start_offset`·`end_offset`은 시작·끝 문단 내 Unicode codepoint 기준이며 끝은 배타적이다. 기본 `0`·`null`은 문단 전체 선택이다. 변경·병합 충돌은 버전으로 차단하고, 원문 변경 시 재선택을 요구한다.
- 요약 저장의 `source_range_id`·`source_range_version`은 서버가 원문·해시·순서가 있는 청크 연결로 해석한다. 연결 성공은 판본 검수 완료가 아니며, 새 선택은 `verified=false`다. 구간 재편성은 기존 공개 개정본의 원문을 변경하지 않는다. 기존 직접 원문 입력 계약은 호환하되 새 관리자 화면에서는 내부 주소 입력을 제공하지 않는다.

## 7일 정성 1a — `/hoondok/paths` · `/hoondok/me/path-runs*` (API-HD-062~065) — 제거

2026-12-14 쓰지 않는 기능이라 API-HD-062~065 와 `HOONDOK_PATHS_ENABLED` 플래그를 지웠다(운영에서는 꺼져 있었고 진행 기록은 0건). 정성 기간(API-HD-009) 시작의 409 `PATH_RUN_ACTIVE` 확인도 함께 없앴다. 테이블 `reading_paths`·`reading_path_steps`·`path_runs`·`path_step_completions` 는 다음 마이그레이션에서 drop 한다(ENT 명세에 올린 적 없음).

## 홈 배경 편성

그림마다 넓은 화면에서 보일 위아래 자리(`focus`, 0 맨 위~100 맨 아래)를 둔다. 편성이 아니라 그림에 저장하므로 그 그림을 쓰는 모든 날에 적용되고, 정하지 않은 그림은 서버 기본값을 내린다. 좁은 화면은 이 값을 쓰지 않는다.

`date`는 특정 서비스 날짜 한 번, `week`는 그 날짜의 분기와 월중 주차에 매년 반복한다. 배경용 주차는 매월 1~7일, 8~14일, 15~21일, 22~28일, 29일~말일이다. 주간 책갈피의 일요일 경계는 유지한다. 시간대별로 날짜 지정, 주차 지정, 내장 그림 순서로 선택한다.

한국 시간 05시에 새벽이 시작되고 서울 기준 일출 30분 뒤 낮, 일몰 30분 전 저녁, 일몰 60분 뒤 밤이 된다. 서울의 일출·일몰은 API가 Astral로 계산해 분 단위로 내린다. 보관함 업로드는 DB에 WebP로 보관한다. 편성한 이미지는 공개되므로 사용 권리가 있는 그림만 등록한다.
