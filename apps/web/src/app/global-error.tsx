"use client";

// 루트 레이아웃까지 깨졌을 때의 마지막 화면. 오류를 Sentry 로 보내고(DSN 이 없으면 보내지 않는다) 짧게 안내한다.
// 루트 레이아웃을 대신하므로 html·body 를 직접 그린다.
import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";

export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="ko">
      <body>
        <main>
          <h1>잠시 문제가 생겼어요</h1>
          <p>잠시 뒤 다시 시도해 주세요.</p>
          <button type="button" onClick={() => retry()}>
            다시 시도
          </button>
        </main>
      </body>
    </html>
  );
}
