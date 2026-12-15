import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ApiError } from "@truewords/api-client-ts";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockPush = vi.fn();
const mockPathname = vi.fn(() => "/read");
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => mockPathname(),
}));
vi.mock("@/features/identity/api", () => ({
  identityAPI: { signup: vi.fn(), login: vi.fn(), logout: vi.fn(), me: vi.fn() },
}));
vi.mock("@/features/hoondok/missions-api", () => ({
  missionsAPI: { complete: vi.fn(), summary: vi.fn() },
}));

import { ReadCompleteButton } from "@/features/hoondok/components/read-complete-button";
import {
  DESKTOP_CHROMIUM_INSTALL_STEPS,
  INSTALL_AFTER_READ_SUB,
  INSTALL_AFTER_READ_TITLE,
  INSTALL_CARD_TITLE,
  INSTALL_DESKTOP_HOWTO_TITLE,
  INSTALL_DESKTOP_WHY,
  INSTALL_HOWTO_LABEL,
  INSTALL_HOWTO_TITLE,
  INSTALL_PROMPT_LABEL,
  InstallCard,
  IOS_INSTALL_STEPS,
  MAC_SAFARI_INSTALL_STEPS,
} from "@/features/hoondok/install/components/install-card";
import { HoondokInstallPromptListener } from "@/features/hoondok/install/components/install-prompt-listener";
import { desktopInstallBrowser, isIos, isStandalone } from "@/features/hoondok/install/platform";
import { consumeDeferredPrompt, getDeferredPrompt } from "@/features/hoondok/install/prompt-store";
import {
  dismissInstallCard,
  INSTALL_DISMISS_DAYS,
  markInstallEligible,
  markInstalled,
  readInstallState,
  recordInstallVisit,
} from "@/features/hoondok/install/storage";
import { getInstallVariant } from "@/features/hoondok/install/use-install-card";
import { missionsAPI } from "@/features/hoondok/missions-api";
import { HoondokNoticeSlot } from "@/features/hoondok/notice/components/notice-slot";
import { collapseNotice } from "@/features/hoondok/notice/notice-store";
import { writePending } from "@/features/hoondok/pending";
import { formatKstDate } from "@/features/hoondok/today";
import { identityAPI } from "@/features/identity/api";

const KEY_ELIGIBLE = "hoondok:install:eligible";
const KEY_HIDDEN_UNTIL = "hoondok:install:hidden-until";
const KEY_INSTALLED = "hoondok:install:installed";
const DAY = 24 * 60 * 60 * 1000;
const DESKTOP_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36";
const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const MAC_SAFARI_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15";
const MAC_CHROME_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36";
const MAC_FIREFOX_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:140.0) Gecko/20100101 Firefox/140.0";
const EDGE_UA = `${DESKTOP_UA} Edg/128.0`;
const ANDROID_UA =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Mobile Safari/537.36";
const IPADOS_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";

const USER = { id: "u1", email: "a@b.c", display_name: "효진" };
const TODAY = formatKstDate().iso;
const EMPTY_SUMMARY = {
  today: { read: false, pray: false, study: false },
  streak_days: 0,
  best_streak_days: 0,
  total_days: 0,
  week: [],
};

function wrap(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

/** jsdom 의 navigator 속성은 프로토타입 getter 라 own property 로 덮고 끝나면 지운다 (hoondok-pwa.test 방식). */
function stubNavigator(props: Record<string, unknown>) {
  for (const [key, value] of Object.entries(props))
    Object.defineProperty(navigator, key, { value, configurable: true });
  return () => {
    for (const key of Object.keys(props)) Reflect.deleteProperty(navigator, key);
  };
}

/** Chromium 이 발사하는 beforeinstallprompt 를 흉내낸다 — prompt() 와 userChoice 만 있으면 된다. */
function fireInstallPrompt(outcome: "accepted" | "dismissed") {
  const prompt = vi.fn(() => Promise.resolve());
  const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
    prompt,
    userChoice: Promise.resolve({ outcome, platform: "web" }),
  });
  window.dispatchEvent(event);
  return { event, prompt };
}

function loggedIn() {
  vi.mocked(identityAPI.me).mockResolvedValue({ user: USER });
  vi.mocked(missionsAPI.summary).mockResolvedValue(EMPTY_SUMMARY);
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});
afterEach(() => {
  consumeDeferredPrompt();
  collapseNotice();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("install/storage (localStorage 3키)", () => {
  it("자격 · 30일 숨김 · 설치 완료를 각각 읽고, 숨김은 기한이 지나면 풀린다", () => {
    const now = Date.parse("2026-09-19T00:00:00Z");
    expect(readInstallState(now)).toEqual({ isEligible: false, isHidden: false, isInstalled: false });

    markInstallEligible();
    expect(localStorage.getItem(KEY_ELIGIBLE)).toBe("1");
    expect(readInstallState(now).isEligible).toBe(true);

    dismissInstallCard(INSTALL_DISMISS_DAYS, now);
    expect(localStorage.getItem(KEY_HIDDEN_UNTIL)).toBe(new Date(now + 30 * DAY).toISOString());
    expect(readInstallState(now).isHidden).toBe(true);
    expect(readInstallState(now + 30 * DAY - 1).isHidden).toBe(true);
    expect(readInstallState(now + 30 * DAY).isHidden).toBe(false);

    markInstalled();
    expect(localStorage.getItem(KEY_INSTALLED)).toBe("1");
    expect(readInstallState(now).isInstalled).toBe(true);
  });

  it("나중에는 누를수록 3일 → 7일 → 30일, 그 뒤로는 30일에 머문다", () => {
    const now = Date.parse("2026-11-05T00:00:00Z");
    for (const days of [3, 7, 30, 30]) {
      dismissInstallCard(undefined, now);
      expect(localStorage.getItem(KEY_HIDDEN_UNTIL)).toBe(new Date(now + days * DAY).toISOString());
    }
  });

  it("방문은 KST 날짜로 하루 한 번 세고, 서로 다른 두 번째 날에 자격을 준다", () => {
    recordInstallVisit("2026-11-05");
    recordInstallVisit("2026-11-05");
    expect(readInstallState().isEligible).toBe(false);
    recordInstallVisit("2026-11-06");
    expect(readInstallState().isEligible).toBe(true);

    localStorage.clear();
    localStorage.setItem("hoondok:install:visit", "{broken");
    recordInstallVisit("2026-11-07"); // 깨진 값은 첫 방문으로 다시 센다
    expect(readInstallState().isEligible).toBe(false);
  });

  it("깨진 hidden-until 은 숨김이 아니고, 저장소가 던져도 예외 없이 '없음' 으로 본다", () => {
    localStorage.setItem(KEY_HIDDEN_UNTIL, "not-a-date");
    expect(readInstallState().isHidden).toBe(false);

    const spy = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(readInstallState()).toEqual({ isEligible: false, isHidden: false, isInstalled: false });
    expect(() => markInstallEligible()).not.toThrow();
    spy.mockRestore();
  });
});

describe("install/platform + getInstallVariant", () => {
  it("자격 전에는 hidden, 자격만 있는 데스크톱은 manual (prompt 미캡처)", () => {
    const restore = stubNavigator({ userAgent: DESKTOP_UA, maxTouchPoints: 0 });
    try {
      expect(getInstallVariant()).toBe("hidden");
      markInstallEligible();
      expect(getInstallVariant()).toBe("manual");
      dismissInstallCard();
      expect(getInstallVariant()).toBe("hidden");
    } finally {
      restore();
    }
  });

  it("standalone(display-mode 또는 navigator.standalone)이면 자격이 있어도 hidden", () => {
    markInstallEligible();
    const restore = stubNavigator({ userAgent: DESKTOP_UA, maxTouchPoints: 0 });
    try {
      expect(isStandalone()).toBe(false); // jsdom: matchMedia 없음 → try/catch 로 false
      vi.stubGlobal(
        "matchMedia",
        vi.fn(() => ({ matches: true })),
      );
      expect(isStandalone()).toBe(true);
      expect(getInstallVariant()).toBe("hidden");
      vi.unstubAllGlobals();

      const restoreStandalone = stubNavigator({ standalone: true });
      try {
        expect(isStandalone()).toBe(true);
        expect(getInstallVariant()).toBe("hidden");
      } finally {
        restoreStandalone();
      }
    } finally {
      restore();
    }
  });

  it("인앱 브라우저(카카오톡 등)는 자격이 있어도 hidden — 홈 화면 추가가 안 된다", () => {
    markInstallEligible();
    const restore = stubNavigator({ userAgent: `${IPHONE_UA} KAKAOTALK 10.0.0`, maxTouchPoints: 5 });
    try {
      expect(getInstallVariant()).toBe("hidden");
    } finally {
      restore();
    }
  });

  it("iPhone UA 와 iPadOS(Macintosh UA + 터치)는 ios, 터치 없는 Mac 은 아니다", () => {
    expect(isIos(IPHONE_UA, 5)).toBe(true);
    expect(isIos(IPADOS_UA, 5)).toBe(true);
    expect(isIos(IPADOS_UA, 0)).toBe(false);
    expect(isIos(DESKTOP_UA, 10)).toBe(false);

    markInstallEligible();
    const restore = stubNavigator({ userAgent: IPHONE_UA, maxTouchPoints: 5 });
    try {
      expect(getInstallVariant()).toBe("ios");
    } finally {
      restore();
    }
  });

  it("데스크톱 수동 설치 브라우저: Mac Safari·Chrome·Edge 만 단계가 있고 Firefox·모바일은 null", () => {
    expect(desktopInstallBrowser(MAC_SAFARI_UA)).toBe("mac-safari");
    expect(desktopInstallBrowser(MAC_CHROME_UA)).toBe("chromium");
    expect(desktopInstallBrowser(DESKTOP_UA)).toBe("chromium");
    expect(desktopInstallBrowser(EDGE_UA)).toBe("chromium");
    expect(desktopInstallBrowser(MAC_FIREFOX_UA)).toBeNull();
    expect(desktopInstallBrowser(ANDROID_UA)).toBeNull();
    expect(desktopInstallBrowser(IPHONE_UA)).toBeNull();
  });

  it("beforeinstallprompt 를 잡으면 prompt, 소비하면 manual 로 내려간다", () => {
    markInstallEligible();
    const restore = stubNavigator({ userAgent: DESKTOP_UA, maxTouchPoints: 0 });
    try {
      render(<HoondokInstallPromptListener />);
      const { event } = fireInstallPrompt("dismissed");
      expect(event.defaultPrevented).toBe(true); // Chrome Android 미니 인포바 억제
      expect(getDeferredPrompt()).toBe(event);
      expect(getInstallVariant()).toBe("prompt");
      expect(consumeDeferredPrompt()).toBe(event);
      expect(getInstallVariant()).toBe("manual");
    } finally {
      restore();
    }
  });

  it("설치 창이 있으면 첫 방문(자격 없음)에도 prompt, 숨김·설치 기록은 그대로 따른다", () => {
    const restore = stubNavigator({ userAgent: DESKTOP_UA, maxTouchPoints: 0 });
    try {
      render(<HoondokInstallPromptListener />);
      expect(getInstallVariant()).toBe("hidden");
      fireInstallPrompt("dismissed");
      expect(getInstallVariant()).toBe("prompt");
      dismissInstallCard();
      expect(getInstallVariant()).toBe("hidden");
    } finally {
      restore();
    }
  });
});

/** 하단 안내 자리 — 기본은 홈 밖 화면(말씀 서고)에서 그린다. 훈독하기는 다 읽은 신호가 있어야 그린다. */
function renderSlot(path = "/library", extra: ReactNode = null) {
  mockPathname.mockReturnValue(path);
  return render(
    wrap(
      <>
        {extra}
        <HoondokNoticeSlot />
      </>,
    ),
  );
}
const slotTitle = () => screen.queryByText(INSTALL_CARD_TITLE);

describe("HoondokNoticeSlot — 설치 안내", () => {
  afterEach(() => mockPathname.mockReturnValue("/read"));

  it("자격 전에는 비어 있고, 자격을 얻으면 같은 트리에서 나타난다 (외부 저장소 구독)", async () => {
    const restore = stubNavigator({ userAgent: DESKTOP_UA, maxTouchPoints: 0 });
    try {
      renderSlot();
      expect(slotTitle()).toBeNull();
      markInstallEligible();
      expect(await screen.findByText(INSTALL_CARD_TITLE)).toBeInTheDocument();
      // 데스크톱 Chrome 수동 설치는 그 자리에서 펼쳐 Chrome 메뉴 안내를 보인다
      fireEvent.click(screen.getByRole("button", { name: INSTALL_HOWTO_LABEL }));
      expect(screen.getByText(DESKTOP_CHROMIUM_INSTALL_STEPS[1])).toBeInTheDocument();
    } finally {
      restore();
    }
  });

  it("두 번째 방문 날에 자격이 생겨 홈 밖 화면에 뜬다 (방문은 안내 자리가 하루 한 번 센다)", async () => {
    const restore = stubNavigator({ userAgent: DESKTOP_UA, maxTouchPoints: 0 });
    try {
      localStorage.setItem("hoondok:install:visit", JSON.stringify({ last: "2000-01-01", days: 1 }));
      renderSlot();
      expect(await screen.findByText(INSTALL_CARD_TITLE)).toBeInTheDocument();
    } finally {
      restore();
    }
  });

  it("prompt 변형: 설치 → prompt() 호출, 수락하면 installed 키 + 안내 사라짐", async () => {
    const restore = stubNavigator({ userAgent: DESKTOP_UA, maxTouchPoints: 0 });
    try {
      renderSlot("/library", <HoondokInstallPromptListener />);
      const { prompt } = fireInstallPrompt("accepted");
      markInstallEligible();
      expect(await screen.findByText("버튼 한 번이면 설치돼요")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: INSTALL_PROMPT_LABEL }));
      await waitFor(() => expect(prompt).toHaveBeenCalledOnce());
      await waitFor(() => expect(localStorage.getItem(KEY_INSTALLED)).toBe("1"));
      await waitFor(() => expect(slotTitle()).toBeNull());
      expect(getDeferredPrompt()).toBeNull();
    } finally {
      restore();
    }
  });

  it("prompt 변형: 거절하면 installed 없이 방법 보기(수동 안내)로 내려간다", async () => {
    const restore = stubNavigator({ userAgent: DESKTOP_UA, maxTouchPoints: 0 });
    try {
      renderSlot("/library", <HoondokInstallPromptListener />);
      const { prompt } = fireInstallPrompt("dismissed");
      markInstallEligible();
      fireEvent.click(await screen.findByRole("button", { name: INSTALL_PROMPT_LABEL }));
      await waitFor(() => expect(prompt).toHaveBeenCalledOnce());
      expect(await screen.findByRole("button", { name: INSTALL_HOWTO_LABEL })).toBeInTheDocument();
      expect(localStorage.getItem(KEY_INSTALLED)).toBeNull();
    } finally {
      restore();
    }
  });

  it("iOS: 방법 보기 → 같은 자리에서 3단계로 펼치고, 접기로 한 줄로 돌아온다", async () => {
    markInstallEligible();
    const restore = stubNavigator({ userAgent: IPHONE_UA, maxTouchPoints: 5 });
    try {
      renderSlot();
      expect(screen.queryByText(IOS_INSTALL_STEPS[0])).toBeNull();
      fireEvent.click(await screen.findByRole("button", { name: INSTALL_HOWTO_LABEL }));
      for (const step of IOS_INSTALL_STEPS) expect(screen.getByText(step)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "접기" }));
      await waitFor(() => expect(screen.queryByText(IOS_INSTALL_STEPS[0])).toBeNull());
      expect(screen.getByText(INSTALL_CARD_TITLE)).toBeInTheDocument();
      // 훈독 완료 순간이 아니면 늦게 나타나지 않는다
      expect(screen.getByText(INSTALL_CARD_TITLE).closest("aside")).not.toHaveAttribute("data-enter");
    } finally {
      restore();
    }
  });

  it.each([
    ["Mac Safari", MAC_SAFARI_UA, MAC_SAFARI_INSTALL_STEPS],
    ["데스크톱 Chrome", MAC_CHROME_UA, DESKTOP_CHROMIUM_INSTALL_STEPS],
  ])("%s 수동 안내: 펼치면 데스크톱 제목·이유와 그 브라우저의 메뉴 단계", async (_name, userAgent, steps) => {
    markInstallEligible();
    const restore = stubNavigator({ userAgent, maxTouchPoints: 0 });
    try {
      renderSlot();
      fireEvent.click(await screen.findByRole("button", { name: INSTALL_HOWTO_LABEL }));
      expect(screen.getByText(INSTALL_DESKTOP_HOWTO_TITLE)).toBeInTheDocument();
      expect(screen.getByText(INSTALL_DESKTOP_WHY)).toBeInTheDocument();
      expect(screen.queryByText(INSTALL_HOWTO_TITLE)).toBeNull();
      for (const step of steps) expect(screen.getByText(step)).toBeInTheDocument();
    } finally {
      restore();
    }
  });

  it("Firefox 데스크톱은 단계 대신 일반 문장을 보인다", async () => {
    markInstallEligible();
    const restore = stubNavigator({ userAgent: MAC_FIREFOX_UA, maxTouchPoints: 0 });
    try {
      renderSlot();
      fireEvent.click(await screen.findByRole("button", { name: INSTALL_HOWTO_LABEL }));
      expect(screen.getByText(/브라우저 메뉴의 '홈 화면에 추가'/)).toBeInTheDocument();
      expect(screen.queryByText(MAC_SAFARI_INSTALL_STEPS[1])).toBeNull();
    } finally {
      restore();
    }
  });

  it("나중에 → 첫 번째는 3일 숨김 후 사라지고, 기한이 지나면 다시 보인다", async () => {
    markInstallEligible();
    const restore = stubNavigator({ userAgent: DESKTOP_UA, maxTouchPoints: 0 });
    try {
      renderSlot();
      const before = Date.now();
      fireEvent.click(await screen.findByRole("button", { name: "나중에" }));
      await waitFor(() => expect(slotTitle()).toBeNull());
      const hiddenUntil = Date.parse(localStorage.getItem(KEY_HIDDEN_UNTIL) ?? "");
      expect(hiddenUntil - before).toBeGreaterThanOrEqual(3 * DAY);
      expect(hiddenUntil - before).toBeLessThan(3 * DAY + 5_000);

      dismissInstallCard(-1); // 어제까지 숨김 = 기한 만료
      expect(await screen.findByText(INSTALL_CARD_TITLE)).toBeInTheDocument();
    } finally {
      restore();
    }
  });

  it("설정·질문 흐름·탭 바 없는 화면·받은 책갈피에는 싣지 않고, 훈독하기는 읽는 동안 비워 둔다", () => {
    markInstallEligible();
    const restore = stubNavigator({ userAgent: DESKTOP_UA, maxTouchPoints: 0 });
    try {
      for (const path of ["/read", "/settings", "/onboarding", "/start", "/c/abc123"]) {
        const { unmount } = renderSlot(path);
        expect(slotTitle()).toBeNull();
        unmount();
      }
    } finally {
      restore();
    }
  });
});

describe("InstallCard (설정 화면)", () => {
  it("자격·나중에 숨김과 무관하게 보이고, 나중에 버튼이 없다", async () => {
    dismissInstallCard();
    const restore = stubNavigator({ userAgent: IPHONE_UA, maxTouchPoints: 5 });
    try {
      render(<InstallCard />);
      expect(await screen.findByRole("heading", { name: INSTALL_CARD_TITLE })).toBeInTheDocument();
      expect(screen.getByText(/공유 버튼.*'홈 화면에 추가'/)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "나중에" })).toBeNull();
    } finally {
      restore();
    }
  });

  it("Mac Safari 에서는 'Dock에 추가' 를 안내한다", async () => {
    const restore = stubNavigator({ userAgent: MAC_SAFARI_UA, maxTouchPoints: 0 });
    try {
      render(<InstallCard />);
      expect(await screen.findByText(/'Dock에 추가'/)).toBeInTheDocument();
    } finally {
      restore();
    }
  });
});

describe("완료 출처 (use-missions → 설치 자격)", () => {
  it("소급 동기화(sync)로 201 이 나도 자격을 주지 않는다", async () => {
    loggedIn();
    writePending("read", TODAY);
    vi.mocked(missionsAPI.complete).mockResolvedValueOnce({ mission_date: TODAY, kind: "read", completed_at: "x" });
    render(wrap(<ReadCompleteButton askHref="/ask" />));
    await waitFor(() => expect(missionsAPI.complete).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole("status")).toHaveTextContent("오늘 훈독을 마쳤어요");
    await waitFor(() => expect(localStorage.getItem("hoondok:pending:read")).toBeNull());
    expect(localStorage.getItem(KEY_ELIGIBLE)).toBeNull();
  });

  it("직접 완료(user) 201 → 자격", async () => {
    loggedIn();
    vi.mocked(missionsAPI.complete).mockResolvedValueOnce({ mission_date: TODAY, kind: "read", completed_at: "x" });
    render(wrap(<ReadCompleteButton askHref="/ask" />));
    const button = await screen.findByRole("button", { name: /훈독 완료/ });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    expect(await screen.findByRole("status")).toHaveTextContent("오늘 훈독을 마쳤어요");
    await waitFor(() => expect(localStorage.getItem(KEY_ELIGIBLE)).toBe("1"));
  });

  it("직접 완료 직후 하단 안내 자리가 완료 문구로 '내일' 설치를 권한다", async () => {
    loggedIn();
    vi.mocked(missionsAPI.complete).mockResolvedValueOnce({ mission_date: TODAY, kind: "read", completed_at: "x" });
    const restore = stubNavigator({ userAgent: DESKTOP_UA, maxTouchPoints: 0 });
    try {
      renderSlot("/read", <ReadCompleteButton askHref="/ask" />);
      const button = await screen.findByRole("button", { name: /훈독 완료/ });
      await waitFor(() => expect(button).toBeEnabled());
      expect(screen.queryByText(INSTALL_AFTER_READ_SUB)).toBeNull();
      fireEvent.click(button);
      expect(await screen.findByText(INSTALL_AFTER_READ_SUB)).toBeInTheDocument();
      expect(screen.getAllByText(INSTALL_AFTER_READ_TITLE).length).toBeGreaterThan(0);
      // 완료 순간에만 늦게 나타나고, 펼쳤다 접어도 같은 카드·같은 값이라 다시 사라지지 않는다
      const aside = screen.getByText(INSTALL_AFTER_READ_SUB).closest("aside");
      expect(aside).toHaveAttribute("data-enter", "delayed");
      fireEvent.click(screen.getByRole("button", { name: INSTALL_HOWTO_LABEL }));
      expect(screen.getByText(INSTALL_DESKTOP_HOWTO_TITLE).closest("aside")).toBe(aside);
      expect(aside).toHaveAttribute("data-enter", "delayed");
      fireEvent.click(screen.getByRole("button", { name: "접기" }));
      expect(await screen.findByText(INSTALL_AFTER_READ_SUB)).toBeInTheDocument();
      expect(screen.getByText(INSTALL_AFTER_READ_SUB).closest("aside")).toBe(aside);
      expect(aside).toHaveAttribute("data-enter", "delayed");
    } finally {
      restore();
      mockPathname.mockReturnValue("/read");
    }
  });

  it("직접 완료가 409(already)면 recorded 가 아니라 자격을 주지 않는다", async () => {
    loggedIn();
    vi.mocked(missionsAPI.complete).mockRejectedValueOnce(new ApiError(409, { message: "오늘은 이미 완료했어요" }));
    render(wrap(<ReadCompleteButton askHref="/ask" />));
    const button = await screen.findByRole("button", { name: /훈독 완료/ });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    expect(await screen.findByRole("status")).toHaveTextContent("오늘 훈독을 마쳤어요");
    expect(localStorage.getItem(KEY_ELIGIBLE)).toBeNull();
  });
});
