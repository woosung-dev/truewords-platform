import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const account = { user: null as { id: string } | null, isLoading: false, isError: false, refetch: vi.fn() };
vi.mock("@/features/identity/use-current-user", () => ({ useCurrentUser: () => account }));

// 화면 레지스트리·탭 단계·앱 셸 (PLAN-HD-002 W0-W).
afterEach(() => {
  vi.resetModules();
  vi.restoreAllMocks();
  Object.assign(account, { user: null, isLoading: false, isError: false });
  account.refetch.mockClear();
});

describe("훈독 화면 레지스트리", () => {
  it("제목·뒤로·탭·폭은 프로토타입 TITLES·TAB_OF·col--read 를 따른다", async () => {
    const { screenFor } = await import("../features/hoondok/screens");
    const pick = (pathname: string) => {
      const s = screenFor(pathname);
      return [s.title, s.backHref, s.tabId, s.variant];
    };
    expect(pick("/")).toEqual(["오늘 훈독", undefined, "today", "home"]);
    expect(pick("/meditate")).toEqual(["네 단계 훈독", undefined, "today", "onb"]);
    expect(pick("/start")).toEqual(["첫 말씀 고르기", undefined, "today", "onb"]);
    expect(pick("/onboarding")).toEqual(["로그인", "/", "today", "app"]);
    expect(pick("/garden")).toEqual(["나의 정원", undefined, "garden", "app"]);
    expect(pick("/settings")).toEqual(["설정", "/", "garden", "app"]);
    expect(pick("/garden/past")).toEqual(["지난 훈독", "/garden", "garden", "app"]);
    expect(pick("/garden/past/2026-12-14")).toEqual(["지난 훈독", "/garden/past", "garden", "app"]);
    expect(pick("/notifications")).toEqual(["알림센터", "/", "today", "app"]);
    expect(pick("/notices/abc")).toEqual(["공지", "/notifications?tab=notices", "today", "read"]);
    expect(pick("/privacy")).toEqual(["개인정보 처리방침", "/", "garden", "read"]);
    expect(pick("/settings/guide")).toEqual(["훈독 사용법", "/settings", "garden", "read"]);
    expect(pick("/ask")).toEqual(["AI 질문", undefined, "ask", "read"]);
    expect(pick("/ask/new")).toEqual(["새 질문하기", undefined, "ask", "onb"]);
    expect(pick("/ask/q-123")).toEqual(["질문", "/ask", "ask", "read"]);
    expect(pick("/ask/p/pq1")).toEqual(["공개 질문", "/ask", "ask", "read"]);
    // AI 질문 계열도 앱바에 말씀 검색을 둔다(PC 헤더와 같게). 앱바를 접는 새 질문 화면만 숨긴다
    for (const pathname of ["/ask", "/ask/q-123", "/ask/p/pq1"])
      expect(screenFor(pathname).hideSearchLink).toBeUndefined();
    expect(screenFor("/ask/new").hideSearchLink).toBe(true);
    // 로그인 화면은 앱바 검색 아이콘을 두지 않는다
    expect(screenFor("/onboarding").hideSearchLink).toBe(true);
    expect(pick("/search")).toEqual(["말씀 검색", "/library", "library", "app"]);
    expect(pick("/words")).toEqual(["원문 읽기", "/library", "library", "read"]);
    // 미등록 경로는 홈 항목으로 떨어진다
    expect(pick("/hoondok/unknown")).toEqual(["오늘 훈독", undefined, "today", "home"]);
  });

  it("activeTabId 는 하위 화면을 상위 탭에 귀속한다", async () => {
    const { activeTabId } = await import("../features/hoondok/tabs");
    expect(activeTabId("/meditate")).toBe("today");
    expect(activeTabId("/settings")).toBe("garden");
    expect(activeTabId("/search")).toBe("library");
  });
});

describe("훈독 탭 단계", () => {
  it("4탭 모두 이동한다", async () => {
    const { HOONDOK_TABS, TAB_STAGE } = await import("../features/hoondok/tabs");
    expect(HOONDOK_TABS.filter((t) => !t.isDisabled).map((t) => t.id)).toEqual(["today", "ask", "library", "garden"]);
    expect(TAB_STAGE).toEqual({ today: "live", garden: "live", ask: "live", library: "live" });
  });
});

describe("훈독 앱 셸", () => {
  it("답 화면 ← 는 앱 안 앞 기록이 있으면 들어온 곳으로, 바로 연 주소면 AI 질문 홈으로 간다", async () => {
    vi.resetModules();
    vi.doMock("next/navigation", () => ({
      notFound: vi.fn(),
      usePathname: () => "/ask/q-123",
      useSearchParams: () => new URLSearchParams(),
    }));
    const { HoondokAppShell } = await import("../components/hoondok/app-shell");
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    render(<HoondokAppShell>본문</HoondokAppShell>);
    const link = screen.getByRole("link", { name: "뒤로" });
    expect(link).toHaveAttribute("href", "/ask");

    expect(fireEvent.click(link)).toBe(true);
    expect(back).not.toHaveBeenCalled();

    window.history.pushState({}, "", window.location.href);
    expect(fireEvent.click(link)).toBe(false);
    expect(back).toHaveBeenCalledOnce();
  });

  it("고정 내비게이션에 가려진 입력 초점만 가운데로 옮긴다", async () => {
    vi.doMock("next/navigation", () => ({
      notFound: vi.fn(),
      usePathname: () => "/read",
      useSearchParams: () => new URLSearchParams(),
    }));
    const { HoondokAppShell } = await import("../components/hoondok/app-shell");
    render(
      <HoondokAppShell>
        <textarea aria-label="한 줄" />
      </HoondokAppShell>,
    );
    const input = screen.getByRole("textbox", { name: "한 줄" });
    vi.spyOn(input, "getBoundingClientRect").mockReturnValue(new DOMRect(20, 700, 335, 102));
    vi.spyOn(input, "matches").mockReturnValue(true);
    const scroll = vi.spyOn(input, "scrollIntoView");
    const hit = vi.fn(() => screen.getByRole("navigation", { name: "주 메뉴" }));
    Object.defineProperty(document, "elementFromPoint", { configurable: true, value: hit });
    try {
      fireEvent.focus(input);
      expect(scroll).toHaveBeenCalledWith({ block: "center", behavior: "instant" });
      scroll.mockClear();
      hit.mockReturnValue(input as unknown as HTMLElement);
      fireEvent.focus(input);
      expect(scroll).not.toHaveBeenCalled();
    } finally {
      Reflect.deleteProperty(document, "elementFromPoint");
    }
  });

  it("/settings: 제목 설정 · 뒤로 → / · 정원 탭 활성 · 설정 링크가 현재 위치 · 검색은 항상 활성", async () => {
    vi.resetModules();
    vi.doMock("next/navigation", () => ({
      notFound: vi.fn(),
      usePathname: () => "/settings",
      useSearchParams: () => new URLSearchParams(),
    }));
    const { HoondokAppShell } = await import("../components/hoondok/app-shell");
    const { container } = render(
      <HoondokAppShell>
        <p>본문</p>
      </HoondokAppShell>,
    );
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("설정");
    expect(screen.getByRole("link", { name: "뒤로" })).toHaveAttribute("href", "/");
    for (const link of screen.getAllByRole("link", { name: "설정" }))
      expect(link).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: /나의 정원/ })).toHaveAttribute("aria-current", "page");
    expect(container.querySelector("main")).toHaveClass("app__main--app");
    expect(screen.getAllByRole("button", { name: "말씀 검색" })).toHaveLength(2);
  });

  it("홈: 앱바 아이콘·헤더 검색 자리는 제자리 검색을 여는 버튼이다", async () => {
    vi.resetModules();
    vi.doMock("next/navigation", () => ({
      notFound: vi.fn(),
      usePathname: () => "/",
      useSearchParams: () => new URLSearchParams(),
    }));
    const { HoondokAppShell } = await import("../components/hoondok/app-shell");
    render(
      <HoondokAppShell>
        <p>본문</p>
      </HoondokAppShell>,
    );
    const triggers = screen.getAllByRole("button", { name: "말씀 검색" });
    expect(triggers).toHaveLength(2);
    for (const trigger of triggers) {
      expect(trigger).toHaveAttribute("aria-haspopup", "dialog");
      expect(trigger).toHaveAttribute("aria-expanded", "false");
    }
    expect(screen.queryByRole("link", { name: "말씀 검색" })).toBeNull();
    expect(screen.queryByRole("link", { name: "뒤로" })).toBeNull();
  });
});

describe("훈독 설정·알림센터 도달 경로 · 온보딩 탭바", () => {
  async function shell(pathname: string, query = "") {
    vi.resetModules();
    vi.doMock("next/navigation", () => ({
      notFound: vi.fn(),
      usePathname: () => pathname,
      useSearchParams: () => new URLSearchParams(query),
    }));
    const { HoondokAppShell } = await import("../components/hoondok/app-shell");
    return render(
      <HoondokAppShell>
        <p>본문</p>
      </HoondokAppShell>,
    );
  }

  it("홈에서는 앱바와 PC 헤더에 로그인 글자를 두고 로그인 뒤 홈으로 돌아온다", async () => {
    await shell("/", "q=private&sheet=jeongseong");
    const logins = screen.getAllByRole("link", { name: "로그인" });
    expect(logins).toHaveLength(2);
    for (const link of logins) {
      expect(link).toHaveTextContent("로그인");
      expect(link).toHaveAttribute("href", "/onboarding?returnTo=%2F");
    }
    expect(screen.queryByRole("link", { name: "설정" })).toBeNull();
    expect(screen.queryByRole("link", { name: "알림센터" })).toBeNull();
  });

  it("로그인하면 같은 자리가 설정으로 바뀌고 종은 따로 두지 않는다", async () => {
    account.user = { id: "u1" };
    await shell("/");
    const links = screen.getAllByRole("link", { name: "설정" });
    expect(links).toHaveLength(2);
    for (const link of links) {
      expect(link).toHaveTextContent("설정");
      expect(link).toHaveAttribute("href", "/settings");
      expect(link).not.toHaveAttribute("aria-current");
    }
    expect(screen.queryByRole("link", { name: "로그인" })).toBeNull();
    expect(screen.queryByRole("link", { name: "알림센터" })).toBeNull();
  });

  it("계정 확인 중이거나 실패하면 로그인으로 단정하지 않고 다시 확인할 수 있다", async () => {
    account.isLoading = true;
    const first = await shell("/");
    expect(screen.queryByRole("link", { name: "로그인" })).toBeNull();
    expect(screen.queryByRole("link", { name: "설정" })).toBeNull();
    first.unmount();
    account.isLoading = false;
    account.isError = true;
    await shell("/");
    expect(screen.queryByRole("link", { name: "로그인" })).toBeNull();
    fireEvent.click(screen.getAllByRole("button", { name: /계정.*다시/ })[0]);
    expect(account.refetch).toHaveBeenCalledOnce();
  });

  it.each([
    ["/bookmarks", "filter=collections&x=private", "/bookmarks?filter=collections"],
    ["/bookmarks", "filter=shared", "/bookmarks?filter=shared"],
    ["/bookmarks", "filter=private", "/bookmarks"],
    ["/bookmarks/collections/private", "", "/bookmarks?filter=collections"],
    ["/notifications", "tab=notices&x=private", "/notifications?tab=notices"],
  ])("로그인 복귀 주소에는 선택한 탭만 남긴다 (%s %s)", async (path, query, target) => {
    await shell(path, query);
    for (const link of screen.getAllByRole("link", { name: "로그인" }))
      expect(link).toHaveAttribute("href", `/onboarding?returnTo=${encodeURIComponent(target)}`);
  });

  it("검색 화면 자신에서는 앱바 검색 아이콘을 숨기고 헤더 검색 자리만 남긴다", async () => {
    await shell("/search");
    const triggers = screen.getAllByRole("button", { name: "말씀 검색" });
    expect(triggers).toHaveLength(1);
    expect(triggers[0]).toHaveClass("nav__search");
  });

  it("AI 질문도 앱바·헤더 둘 다 말씀 검색을 여는 버튼이 있다", async () => {
    await shell("/ask");
    expect(screen.getAllByRole("button", { name: "말씀 검색" })).toHaveLength(2);
  });

  it("온보딩·검색·오프라인·새 질문·기기 기록에는 로그인·설정이 없다", async () => {
    for (const pathname of ["/onboarding", "/search", "/offline", "/ask/new", "/records/device"]) {
      const view = await shell(pathname);
      expect(screen.queryByRole("link", { name: "설정" })).toBeNull();
      expect(screen.queryByRole("link", { name: "로그인" })).toBeNull();
      view.unmount();
    }
  });

  it("온보딩은 탭 진입 전이라 탭 내비를 그리지 않는다 (DES-PWA-003 §2)", async () => {
    await shell("/onboarding");
    expect(screen.queryByRole("navigation", { name: "주 메뉴" })).toBeNull();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("로그인");
  });
});
