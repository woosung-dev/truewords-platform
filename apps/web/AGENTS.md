# 사용자 웹 (훈독)

## 화면

- 훈독 화면은 직접 쓴 CSS로 만든다. Tailwind 유틸리티 클래스를 쓰지 않는다.
- 새 화면은 `src/features/hoondok/screens.ts`에 등록한다. `tabs.ts`와 `app-shell.tsx`는 고치지 않는다.
- 로그인 뒤 돌아갈 주소(`returnTo`)는 같은 origin의 상대 경로만 허용한다.
- `public/hoondok/` 아래 파일은 설치된 앱과 보낸 알림이 쓰는 주소다. `sw.js`를 포함해 옮기거나 지우지 않는다.

## 권리·개인정보

- 말씀 화면은 권리가 허용된 데이터만 보여준다.
- 관리자 계정(`admin_token`)을 읽거나 쓰지 않는다.
- AI 질문과 답은 계정에만 저장한다. 기기 저장소나 공유 시맨틱 캐시에 넣지 않는다.
- 개인이 입력한 값을 URL에 싣지 않는다. 쿼리 값이 GA에 남는다.
- `data-clarity-mask`를 지우지 않는다. 수집 항목이 바뀌면 `src/features/hoondok/privacy/policy.ts`의 처리방침도 고친다.
- 예외 메시지에 사용자 입력을 넣지 않는다. Sentry로 그대로 전송된다. Sentry extra·context에 새 입력 필드를 담으면 `src/lib/sentry-options.ts`의 지우기 목록에 추가한다.

## 개발 서버

- `pnpm --filter @truewords/web dev`로만 띄운다. `next dev`를 직접 부르면 요청 쿼리가 `.next/dev/trace`에 남는다.
- Next 버전을 올리면 검색 요청을 보내 stdout·stderr·trace에 쿼리가 남지 않는지 확인한다.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
