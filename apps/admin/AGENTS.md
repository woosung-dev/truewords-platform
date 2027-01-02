<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# 관리자 웹

- 화면은 [디자인 기준](DESIGN.md)과 [UI/UX 명세](../../docs/specs/admin/ui-ux.md)를 따른다. 새 디자인이나 리디자인은 먼저 승인받는다.
- 관리자 gate와 FastAPI 권한 검사를 둘 다 유지한다.
- 예외 메시지에 사용자 입력을 넣지 않는다. Sentry로 그대로 전송된다. Sentry extra·context에 새 입력 필드를 담으면 `src/lib/sentry-options.ts`의 지우기 목록에 추가한다.
