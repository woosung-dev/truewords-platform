import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/script", () => ({
  default: ({ id, src }: { id?: string; src?: string }) => <span data-tag={id ?? src} />,
}));

// ID 는 모듈을 읽을 때 정해지므로 환경값을 먼저 넣고 불러온다.
async function visit(path: string): Promise<number> {
  window.history.replaceState(null, "", path);
  const { default: SiteAnalytics } = await import("@/components/site-analytics");
  const view = render(<SiteAnalytics />);
  const count = view.container.querySelectorAll("[data-tag]").length;
  cleanup();
  return count;
}

describe("방문 통계 태그 — 브라우저별 제외", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_GA_ID", "G-TEST");
    vi.stubEnv("NEXT_PUBLIC_CLARITY_ID", "clarity-test");
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    window.history.replaceState(null, "", "/");
  });

  it("표시가 없으면 태그를 싣는다", async () => {
    expect(await visit("/")).toBe(3);
  });

  it("?notrack=1 로 한 번 열면 다음 방문에도 싣지 않고, ?notrack=0 으로 되돌린다", async () => {
    expect(await visit("/?notrack=1")).toBe(0);
    expect(await visit("/library")).toBe(0);
    expect(await visit("/?notrack=0")).toBe(3);
    expect(await visit("/")).toBe(3);
  });

  it("이 기기 기록 지우기를 해도 제외가 유지된다", async () => {
    await visit("/?notrack=1");
    const { clearHoondokStorage } = await import("@/features/identity/clear-hoondok-storage");
    clearHoondokStorage();
    expect(await visit("/")).toBe(0);
  });
});
