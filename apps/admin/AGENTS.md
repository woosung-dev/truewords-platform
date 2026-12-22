<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# 관리자 앱 경계

- 관리자 화면만 소유한다. 사용자 채팅·기록은 `apps/web`이며 루트 `/`는 `/dashboard`로 이동한다. 공통 규칙은 루트 `AGENTS.md`의 "웹 앱 공통"을 따른다.
- 기존 시연 관리자 gate와 FastAPI 최종 권한 검사를 유지한다. 비관리자는 `/access-denied`에서 멈추며 루트로 반복 이동하지 않는다.
- 화면을 만들거나 고칠 때 [관리자 디자인 기준](DESIGN.md)과 [관리자 UI/UX 명세](../../docs/specs/admin/ui-ux.md)를 따른다. 사용자 웹과 동일한 디자인을 강제하지 않으며 새 디자인·리디자인은 별도 승인한다. Portal의 관리자 테마·키보드 동작을 보존한다.
- 검증: 루트 `make verify`. 관리자만 볼 때는 `pnpm --filter @truewords/admin test`, `typecheck`, `build`와 루트 `pnpm lint`. E2E는 `tests/e2e`에 있다.
- Docker 빌드 context는 저장소 루트다. standalone entrypoint는 `apps/admin/server.js`다.
- Sentry는 `NEXT_PUBLIC_SENTRY_DSN`이 있을 때만 켜고 오류만 보낸다. 개인정보 지우기는 `src/lib/sentry-options.ts`의 beforeSend가 맡는다.
