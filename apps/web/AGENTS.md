# 사용자 웹 — Next.js

- 훈독을 웹 루트(`/`)에서 소유한다. 정적 자산은 `public/hoondok/`에서 옮기지 않는다(설치된 앱과 보낸 알림이 그 주소를 들고 있다). 은퇴한 `public/hoondok/sw.js`도 지우지 않는다(예전 설치본의 알림이 끊긴다).
- Tailwind가 설치돼 있지만 훈독 화면에는 유틸리티 클래스를 쓰지 않고 직접 쓴 CSS로 만든다.
- 새 훈독 화면은 `src/features/hoondok/screens.ts` 레지스트리에 한 줄 추가한다. `tabs.ts`·`app-shell.tsx`는 건드리지 않는다.
- 관리자 계정(`admin_token`)을 웹에서 읽거나 쓰지 않는다. 로그인 뒤 돌아갈 주소(`returnTo`)는 같은 origin 상대 경로만 허용한다.
- 말씀 화면은 권리가 허용된 데이터만 보여준다.
- AI 질문·답은 계정에만 보관한다. 기기 저장소에 남기지 않고 공유 시맨틱 캐시에 넣지 않는다.
- 운영 빌드는 루트 레이아웃에서 GA·Clarity를 싣는다. 주소의 쿼리 값(`?q=` 등)은 GA에 남으므로 새 개인 입력을 URL에 싣지 않는다. `data-clarity-mask`를 지우지 않고, 수집 항목이 바뀌면 `src/features/hoondok/privacy/policy.ts`의 처리방침도 함께 고친다.
- Sentry 예외 메시지는 지워지지 않으므로 사용자 입력을 넣지 않는다. 새 사용자 입력 필드를 extra·context에 담으면 `src/lib/sentry-options.ts`의 지우기 목록에 그 키를 추가한다.
- 개발 서버는 `pnpm --filter @truewords/web dev`로만 띄운다. 이 스크립트의 `NEXT_TRACE_SPAN_THRESHOLD_MS`가 요청 쿼리를 `.next/dev/trace`에 남기지 않게 막는다. 공식 OFF 옵션이 아니며 직접 `next dev`는 이 보호를 우회한다.
- Next를 올릴 때는 검색 sentinel을 보내 stdout·stderr·디스크 trace에 쿼리가 남지 않는지 다시 확인한다. 과거 trace는 자동 삭제하지 않는다.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
