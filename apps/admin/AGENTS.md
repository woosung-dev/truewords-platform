<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# 관리자 앱 경계

- 시연 관리자 gate와 FastAPI 최종 권한 검사를 둘 다 유지한다.
- 화면을 만들거나 고칠 때 [관리자 디자인 기준](DESIGN.md)과 [관리자 UI/UX 명세](../../docs/specs/admin/ui-ux.md)를 따른다. 새 디자인·리디자인은 별도 승인한다.
- Sentry 예외 메시지는 지워지지 않으므로 사용자 입력을 넣지 않는다. 새 사용자 입력 필드를 extra·context에 담으면 `src/lib/sentry-options.ts`의 지우기 목록에 그 키를 추가한다.
