// 서버(노드)·edge Sentry — 처리 안 된 서버 오류만. DSN 이 비면 init 하지 않는다. 옵션·개인정보 지우기는 lib/sentry-options.ts.
import * as Sentry from "@sentry/nextjs";
import { SENTRY_DSN, sentryBaseOptions } from "@/lib/sentry-options";

export function register() {
  if (!SENTRY_DSN) return;
  Sentry.init(sentryBaseOptions);
}

// 서버 컴포넌트·라우트 핸들러·프록시의 처리 안 된 오류. init 전이면 아무것도 보내지 않는다.
export const onRequestError = Sentry.captureRequestError;
