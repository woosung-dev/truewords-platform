# 프론트엔드 경로 현황 — 운영 중 · 꺼짐 · 예정 · 옛 주소

- 문서 ID: `ROUTE-STATUS-001`
- 기준: origin/main `fb21ad88`(2026-12-13). 운영 플래그 `infra/oracle-vm/build-args.env` = ENABLED·CARDS·MASCOT·JEONGSEONG_THEME 켬, **PATHS 끔**.
- 용도: 사용자에게 실제로 열리지 않는 경로와 앞으로 만들 경로를 한 곳에 표시한다. 운영 중인 화면 목록은 코드(`apps/web/src/app/(hoondok)`, `features/hoondok/screens.ts`, `apps/admin/src/components/nav/nav-items.ts`)가 정본이라 여기 옮기지 않는다.
- 표기: `[제안]`은 아직 결정 안 된 경로 이름, `[확인 필요]`는 사용자 결정이 필요한 항목이다.

## 1. 결론

| 구분 | 처리 원칙 |
|---|---|
| 화면이 없는데 메뉴에 "준비 중"으로 보이는 자리 | **메뉴에서 뺀다.** 예정은 이 문서 §4에만 남긴다 |
| 만들었지만 플래그로 꺼진 화면 | **코드는 동결하고 표시만 한다.** 대체 기능이 운영에서 확인되면 한 번에 지운다 |
| 옛 주소 리다이렉트 | **유지한다.** 퍼진 링크·홈 화면 바로가기를 살린다. 비용이 거의 없다 |
| 프런트가 부르지 않는 프록시 | **지운다.** 서버 접근 로그로 외부 호출이 없는지 먼저 본다 |

## 2. 꺼져 있는 화면 (코드 있음, 운영 404)

| 경로 | 화면 | 상태 | 처리 |
|---|---|---|---|
| `/path`, `/path/read/[day]`, `/path/done` | 7일 정성(읽기 정성 1a) | `NEXT_PUBLIC_HOONDOK_PATHS=0` + API `HOONDOK_PATHS_ENABLED`. 웹 `features/hoondok/path/`(약 1,800줄), 홈 `PathHomeSlot`, API `practice/paths_router.py` | 동결. 정성 기간(`/jeongseong`, 방향 C) 운영 확인 뒤 삭제 PR `[확인 필요]` 2026-12-16 확정 · 미구현: 정성 모델은 "훈독을 감싸는 기간 약속" 하나로 정리하고 방향 C 플래그도 이 방향으로 정리한다(`DEC-PWA-037`) |
| 홈 `?sheet=jeongseong` 의 예전 `JeongseongSheet` | 테마 이전 정성 시트 | JEONGSEONG_THEME 켬이면 `theme-sheets.tsx`가 대신 그린다 | 위 7일 정성과 같이 정리 |

## 3. 화면 없이 자리만 있는 항목 (지금 사용자에게 "준비 중"으로 보임)

| 위치 | 항목 | 근거 | 처리 |
|---|---|---|---|
| 전체 메뉴 › 오늘 훈독 | 모임 만들기 · 모임 참여 (`href="/"`) | 2026-11-04 화면·API 삭제(`DEC-PWA-027`). `menu/items.ts`가 "다시 열 자리"로 남김 | 메뉴에서 뺀다. 즐겨찾기 id(`group-new`·`group-join`)는 다시 열 때 재사용 |
| 전체 메뉴 › 나의 정원 | 가족·친구 (`/family`, 라우트 없음) | `SCR-PWA-016` 설계만 있음 | 메뉴에서 뺀다. §4 예정 |
| 관리 › 알림 | 그 밖의 알림(기도하기·가정예배·공지), 조용한 시간 | `settings-screen.tsx` 한 줄로 접음 | 유지(누를 수 없는 한 줄). 공지 알림은 §4 |
| 알림센터 › 알림 탭 | 지난 알림 목록 | 보낸 알림 기록 API 없음 | 유지. §4 |
| 시작하기 | 카카오 로그인 버튼(비활성) | `social-login-buttons.tsx` | 유지 `[확인 필요]` 카카오 연동 일정 |

## 4. 앞으로 만들 경로 (예정)

| 앱 | 경로 | 내용 | 상태 |
|---|---|---|---|
| 관리자 | `/hoondok/jeongseong` `[제안]` | 정성 기간 운영: 주제·시작일·기간 열기, 주제별 책갈피 카드 수 확인, 참여 수(순위·연속 기록 없음) | 다음 개발 1순위 후보 · **2026-12-16 확정 · 미구현:** 공식 정성 관리(`DEC-PWA-038`, `SCR-PWA-037`, API-HD-129~131) — 이름(40)·소개(80)·시작일·기간·공지 링크, `admin` 이상 수정·`viewer` 보기, 참여는 익명 숫자만. 경로 이름은 아직 `[제안]` |
| 관리자 | `/hoondok/push` `[제안]` | 훈독 알림 발송 기록·실패 확인(대시보드에 실패 수만 있음) | 후보 |
| 관리자 | `/hoondok/members` `[제안]` | 앱 회원 조회·비밀번호 재설정(지금은 운영자 수동) | 후보 |
| 사용자 웹 | `/notifications` 알림 탭 | 지난 알림 목록 | API 먼저 필요 |
| 사용자 웹 | `/family` | 가족·친구 (`SCR-PWA-016`, 공개 범위 토글 2 + 고정 1) | 미정 `[확인 필요]` |
| 사용자 웹 | `/groups/*` | 훈독 모임 재개 | 미정. 지금은 `/groups/*`→`/` 리다이렉트 |
| 사용자 웹 | 가정예배·5분 설교 | PRD v2의 5탭 중 하나였으나 지금 탭은 4개 | `[확인 필요]` 계속 계획에 둘지 |
| 사용자 웹 | `/read` → `/` 합침, `/start` 없앰 | 오늘의 훈독을 홈 네 단계 훈독 하나로 합치고 `/read` 는 홈으로 보낸다. 요즘 마음 묻기 `/start` 는 없애고 설정에만 둔다(`DEC-PWA-032`·`035`) | `/read` → `/` 확정 · 구현(미머지, 2026-12-17 — `/read` 307·`/hoondok/read` 308). `/start` 없앰은 확정 · 미구현 |

## 5. 옛 주소 (리다이렉트만 있음, 유지)

| 앱 | 옛 주소 | 가는 곳 | 이유 |
|---|---|---|---|
| 웹 | `/hoondok`, `/hoondok/*` | 같은 경로의 루트(308) | 설치된 PWA·알림 링크 |
| 웹 | `/login`, `/history`, `/about` | `/onboarding`, `/ask`, `/` | 삭제한 시연 챗 화면 |
| 웹 | `/groups/*` | `/` | 카톡으로 퍼진 모임 참여 링크 |
| 웹 | `/ask/log` | `/ask?tab=mine` | 예전 질문 기록 |
| 웹 | `/dashboard`, `/chatbots`, `/data-sources`, `/analytics`, `/feedback`, `/audit-logs` | 관리자 앱 | 예전 관리 주소 |
| 관리자 | `/`, `/hoondok` | `/dashboard`, `/hoondok/ai-daily` | 첫 화면 |
| 관리자 | `/history`, `/about` | 사용자 웹 | 예전 주소 |

## 6. 지울 후보

| 앱 | 대상 | 근거 | 먼저 볼 것 |
|---|---|---|---|
| 웹·관리자 | `next.config.ts` rewrite `/api/chat`, `/api/chat/*`, `/api/chat/messages/*`, `/api/chatbots`, `/api/sources/*` | 두 앱 `src`에서 부르는 곳 없음 | 서버 접근 로그 |
| 서버 | 챗봇 시연용 공개 API | §7 참고 | §7 참고 |

## 7. 챗봇 시연 시절 흔적 (사용자 웹은 훈독 서비스만 둔다)

시연 챗 화면(`/` 채팅·`/history`·`/about`·`/login`)은 2026-11-04에 지웠다(`DEC-PWA-026`). `apps/web/src`에 챗 화면·컴포넌트는 남아 있지 않다. 남은 것은 주소·프록시·검사뿐이다.

| 대상 | 위치 | 처리 | 같이 고칠 곳 |
|---|---|---|---|
| 시연 주소 리다이렉트 `/history`→`/ask`, `/about`→`/` | `apps/web/next.config.ts`, `apps/admin/next.config.ts` | 지운다 | `apps/web/src/test/routing.test.ts` |
| `/login`→`/onboarding` | `apps/web/next.config.ts` | 유지(흔한 주소) | - |
| 사용자 웹의 옛 관리 주소 `/dashboard`·`/chatbots`·`/data-sources`·`/analytics`·`/feedback`·`/audit-logs` → 관리자 앱 | `apps/web/next.config.ts` | 지운다 | routing 테스트 |
| 구 alias rewrite `/api/chat*`·`/api/chatbots`·`/api/sources/*` | 두 앱 `next.config.ts` | 지운다(두 앱 `src`에서 부르는 곳 없음) | `tests/e2e/split-apps.spec.ts`, `tooling/checks/smoke-images.mjs`, `apps/web/README.md` |
| 공개 채팅 API `/chat`, `/chat/stream`, `/chat/sessions*`, 피드백·반응 | `apps/api/app/modules/chat/router.py` | 지울 후보. 프런트 호출 없음, `/chat/stream`은 이미 관리자 게이트 전용 | `smoke-images.mjs`(스트림 검증을 `/hoondok/ask/stream`으로), `legacy-contract.mjs`, `contracts/`, `api-client-ts` 재생성, `docs/architecture/redteam-test-plan.md` |
| 공개 `/chatbots` 목록, 공개 원문 청크 `/chunks/{id}`(채팅 원문보기 모달용) | `chatbot/router.py`, `datasource/chunks_router.py` | 지울 후보. 사용자 웹은 `/hoondok/*`만 부름 | 계약·클라이언트 재생성 |
| 시연용 `raw_rag_only` 챗봇 설정 | 운영 DB | 비활성 또는 삭제(`docs/TODO.md`) | - |

**지우면 안 되는 것:** AI 질문·AI 설명(`/hoondok/ask/stream`)은 내부에서 `ChatService`와 챗봇 설정 `all`(`HOONDOK_ASK_CHATBOT_ID`)을 쓴다. 그래서 `chat/service.py`, 챗봇 설정, 답변 용어 규칙, 데이터 소스, 검색 기록·피드백 저장은 훈독 기능의 엔진이다. 관리자 "챗봇·답변 용어·데이터 소스·검색 분석·피드백" 화면도 이 엔진을 관리하므로 남기고, 이름만 훈독 기준으로 바꾸는 것을 검토한다. `apps/web/src/lib/chat-stream.ts`·`sse.ts`도 AI 질문 스트림 해석에 쓰인다.
