// 브라우저 Sentry — 처리 안 된 오류만. DSN 이 비면 init 하지 않는다. 옵션·개인정보 지우기는 lib/sentry-options.ts.
import * as Sentry from "@sentry/nextjs";
import { SENTRY_DSN, sentryBaseOptions } from "@/lib/sentry-options";

if (SENTRY_DSN) {
  Sentry.init({
    ...sentryBaseOptions,
    // Session Replay 는 넣지 않는다(replayIntegration 없음).
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 0,
    // 오류만: 페이지 방문 세션(BrowserSession)은 보내지 않는다. console breadcrumb 은 beforeBreadcrumb 가 버린다.
    integrations: (defaults) => defaults.filter((integration) => integration.name !== "BrowserSession"),
  });
}
