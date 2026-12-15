import type { ErrorEvent } from "@sentry/nextjs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { scrubBreadcrumb, scrubEvent } from "@/lib/sentry-options";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("Sentry 옵션", () => {
  it("DSN 이 비면 꺼져 있고, 오류만 보내며 개인정보 기본 수집을 끈다", async () => {
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", "");
    const off = await import("@/lib/sentry-options");
    expect(off.SENTRY_DSN).toBe("");
    expect(off.sentryBaseOptions.enabled).toBe(false);
    expect(off.sentryBaseOptions.dataCollection).toMatchObject({
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      stackFrameVariables: false,
    });
    expect(off.sentryBaseOptions.enableLogs).toBe(false);
    expect(off.sentryBaseOptions).not.toHaveProperty("tracesSampleRate");

    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", " https://public@example.ingest.us.sentry.io/1 ");
    const on = await import("@/lib/sentry-options");
    expect(on.sentryBaseOptions.enabled).toBe(true);
    expect(on.SENTRY_DSN).toBe("https://public@example.ingest.us.sentry.io/1");
  });

  it("보내기 전 요청 쿠키·헤더·쿼리·본문, 사용자, 민감 키 값, console breadcrumb 을 지운다", () => {
    const event = {
      request: {
        method: "GET",
        url: "https://hoondok.example/search?q=비밀#x",
        query_string: "q=비밀",
        headers: { Authorization: "Bearer x", Cookie: "hoondok_token=x" },
        cookies: { hoondok_token: "x" },
        data: { question: "개인 고민" },
      },
      user: { id: "u1", email: "a@b.c", username: "효진", ip_address: "1.2.3.4" },
      extra: { question: "개인 고민", page: "/ask", nested: { Email: "a@b.c" } },
      contexts: { form: { note: "메모", answer: "답", step: 2 }, jeongseong: { resolution: "다짐", days: 7 } },
      breadcrumbs: [
        { category: "console", message: "개인 고민" },
        { category: "fetch", data: { url: "/api/backend/hoondok/search?q=비밀", method: "GET", body: "개인 고민" } },
        { category: "navigation", data: { from: "/search?q=비밀", to: "/read" } },
      ],
    } as unknown as ErrorEvent;

    const result = scrubEvent(event);
    expect(result.request).toEqual({ method: "GET", url: "https://hoondok.example/search" });
    expect(result.user).toBeUndefined();
    expect(result.extra).toEqual({ question: "[Filtered]", page: "/ask", nested: { Email: "[Filtered]" } });
    expect(result.contexts).toEqual({
      form: { note: "[Filtered]", answer: "[Filtered]", step: 2 },
      jeongseong: { resolution: "[Filtered]", days: 7 },
    });
    expect(result.breadcrumbs).toEqual([
      { category: "fetch", data: { url: "/api/backend/hoondok/search", method: "GET" } },
      { category: "navigation", data: { from: "/search", to: "/read" } },
    ]);
    const dumped = JSON.stringify(result);
    for (const leaked of ["비밀", "개인 고민", "a@b.c", "hoondok_token", "1.2.3.4"])
      expect(dumped).not.toContain(leaked);
  });

  it("console breadcrumb 은 만들 때부터 버린다", () => {
    expect(scrubBreadcrumb({ category: "console", message: "x" })).toBeNull();
    expect(scrubBreadcrumb({ category: "ui.click", message: "button" })).toEqual({
      category: "ui.click",
      message: "button",
    });
  });
});
