import { act, fireEvent, render, screen } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ANDROID_BANNER_BODY,
  CHROME_OPEN_LABEL,
  HoondokInAppBrowserBanner,
} from "@/features/hoondok/install/components/in-app-browser-banner";
import { ANDROID_INSTALL_STEPS, IOS_INSTALL_STEPS } from "@/features/hoondok/install/components/install-card";
import {
  HoondokInstallGuide,
  INSTALL_DONE_TITLE,
  INSTALL_GUIDE_DONE_LABEL,
  INSTALL_GUIDE_HOME_LABEL,
  INSTALL_GUIDE_LATER_LABEL,
} from "@/features/hoondok/install/components/install-guide";
import { chromeIntentUrl, externalNavigation } from "@/features/hoondok/install/platform";
import { readInstallState } from "@/features/hoondok/install/storage";
import {
  DENIED_HINT_APP,
  SUPPORT_HINTS,
  supportHint,
} from "@/features/hoondok/notifications/components/read-notification-card";

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

// PWA 설치·알림 안내 보강: 안드로이드 인앱 → Chrome, ?install 전체 화면 안내 → 완료, 알림 차단 시 설정 경로.
const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const ANDROID_UA =
  "Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Mobile Safari/537.36";
const ANDROID_NAVER_UA = `${ANDROID_UA} NAVER(inapp; search; 2000; 12.0.0)`;
const IPHONE_INSTAGRAM_UA = `${IPHONE_UA} Instagram 339.0`;

function stubNavigator(props: Record<string, unknown>) {
  for (const [key, value] of Object.entries(props))
    Object.defineProperty(navigator, key, { value, configurable: true });
  return () => {
    for (const key of Object.keys(props)) Reflect.deleteProperty(navigator, key);
  };
}

function stubStandalone(isOn: boolean) {
  Object.defineProperty(window, "matchMedia", {
    value: (query: string) => ({ matches: isOn && query.includes("standalone") }),
    configurable: true,
  });
  return () => Reflect.deleteProperty(window, "matchMedia");
}

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, "", "/");
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("안드로이드 인앱 → Chrome", () => {
  it("intent URL 은 같은 경로·쿼리를 Chrome 으로, Chrome 이 없으면 원래 주소로 연다", () => {
    const url = chromeIntentUrl("https://hoondok.example/read?d=2026-12-08");
    expect(url).toBe(
      "intent://hoondok.example/read?d=2026-12-08#Intent;scheme=https;package=com.android.chrome;" +
        `S.browser_fallback_url=${encodeURIComponent("https://hoondok.example/read?d=2026-12-08")};end`,
    );
  });

  it("안드로이드 네이버 인앱은 Chrome 버튼, 누를 때만 넘긴다", () => {
    const restore = stubNavigator({ userAgent: ANDROID_NAVER_UA });
    const go = vi.spyOn(externalNavigation, "go").mockImplementation(() => {});
    try {
      render(<HoondokInAppBrowserBanner />);
      expect(screen.getByText(ANDROID_BANNER_BODY)).toBeInTheDocument();
      expect(go).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: CHROME_OPEN_LABEL }));
      expect(go).toHaveBeenCalledWith(expect.stringMatching(/^intent:\/\/.*package=com\.android\.chrome/));
    } finally {
      restore();
    }
  });

  it("iPhone 인앱은 넘길 방법이 없어 Chrome 버튼을 두지 않는다", () => {
    const restore = stubNavigator({ userAgent: IPHONE_INSTAGRAM_UA });
    try {
      render(<HoondokInAppBrowserBanner />);
      expect(screen.queryByRole("button", { name: CHROME_OPEN_LABEL })).toBeNull();
      expect(screen.getByRole("button", { name: "링크 복사" })).toBeInTheDocument();
    } finally {
      restore();
    }
  });
});

describe("?install 전체 화면 안내", () => {
  it("iPhone: 첫 방문이어도 단계를 보이고 주소에서 ?install 을 지운다 → 추가했어요 → 완료 화면", () => {
    const restore = stubNavigator({ userAgent: IPHONE_UA, maxTouchPoints: 5 });
    window.history.replaceState(null, "", "/?install");
    try {
      render(<HoondokInstallGuide />);
      for (const step of IOS_INSTALL_STEPS) expect(screen.getByText(step)).toBeInTheDocument();
      expect(window.location.search).toBe("");

      fireEvent.click(screen.getByRole("button", { name: INSTALL_GUIDE_DONE_LABEL }));
      expect(screen.getByText(INSTALL_DONE_TITLE)).toBeInTheDocument();
      // 스스로 추가했다고 했으니 하단 설치 권유는 더 띄우지 않는다
      expect(readInstallState().isInstalled).toBe(true);
      fireEvent.click(screen.getByRole("button", { name: "확인" }));
      expect(screen.queryByRole("dialog")).toBeNull();
    } finally {
      restore();
    }
  });

  it("안드로이드(설치 버튼 없음): 안드로이드 단계, 나중에 누르면 닫고 기록은 남기지 않는다", () => {
    const restore = stubNavigator({ userAgent: ANDROID_UA, maxTouchPoints: 5 });
    window.history.replaceState(null, "", "/?install");
    try {
      render(<HoondokInstallGuide />);
      for (const step of ANDROID_INSTALL_STEPS) expect(screen.getByText(step)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: INSTALL_GUIDE_LATER_LABEL }));
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(readInstallState().isInstalled).toBe(false);
    } finally {
      restore();
    }
  });

  it("?install 이 없거나 이미 홈 화면 앱이면 그리지 않는다", () => {
    const restoreUa = stubNavigator({ userAgent: IPHONE_UA, maxTouchPoints: 5 });
    try {
      const plain = render(<HoondokInstallGuide />);
      expect(screen.queryByRole("dialog")).toBeNull();
      plain.unmount();

      const restoreStandalone = stubStandalone(true);
      window.history.replaceState(null, "", "/?install");
      render(<HoondokInstallGuide />);
      expect(screen.queryByRole("dialog")).toBeNull();
      restoreStandalone();
    } finally {
      restoreUa();
    }
  });
});

describe("?install 첫 화면(서버 HTML)", () => {
  it("서버 HTML 부터 안내를 그리고, 같은 부엉이를 남긴 채 단계를 채운다", async () => {
    const restore = stubNavigator({ userAgent: IPHONE_UA, maxTouchPoints: 5 });
    window.history.replaceState(null, "", "/?install");
    const host = document.createElement("div");
    document.body.append(host);
    const onRecoverableError = vi.fn();
    try {
      host.innerHTML = renderToString(<HoondokInstallGuide />);
      expect(screen.getByRole("dialog")).toHaveAttribute("data-pending");
      expect(screen.getByText(INSTALL_GUIDE_HOME_LABEL)).toHaveAttribute("href", "/");
      expect(screen.queryByText(IOS_INSTALL_STEPS[0])).toBeNull();
      const owl = host.querySelector(".install-guide__owl");

      const root = await act(async () => hydrateRoot(host, <HoondokInstallGuide />, { onRecoverableError }));
      expect(onRecoverableError).not.toHaveBeenCalled();
      expect(screen.getByText(IOS_INSTALL_STEPS[0])).toBeInTheDocument();
      expect(screen.queryByText(INSTALL_GUIDE_HOME_LABEL)).toBeNull();
      expect(screen.getByRole("dialog")).not.toHaveAttribute("data-pending");
      expect(host.querySelector(".install-guide__owl")).toBe(owl);
      await act(async () => root.unmount());
    } finally {
      host.remove();
      restore();
    }
  });

  it("인앱 요청이거나 ?install 이 없으면 서버 HTML 에 안내가 없다", () => {
    expect(renderToString(<HoondokInstallGuide />)).toBe("");
    window.history.replaceState(null, "", "/?install");
    expect(renderToString(<HoondokInstallGuide isInApp />)).toBe("");
  });
});

describe("?install 인앱 보존", () => {
  it("인앱에서는 안내를 그리지 않고 ?install 을 남겨 외부 브라우저로 넘긴다", () => {
    const restore = stubNavigator({ userAgent: ANDROID_NAVER_UA, maxTouchPoints: 5 });
    window.history.replaceState(null, "", "/?install");
    try {
      render(<HoondokInstallGuide />);
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(window.location.search).toBe("?install");
    } finally {
      restore();
    }
  });
});

describe("알림 차단 안내", () => {
  it("브라우저 탭은 주소창 경로, 홈 화면 앱은 기기 설정 경로를 말한다", () => {
    expect(supportHint("denied")).toBe(SUPPORT_HINTS.denied);
    const restoreStandalone = stubStandalone(true);
    const restoreIos = stubNavigator({ userAgent: IPHONE_UA, maxTouchPoints: 5 });
    expect(supportHint("denied")).toBe(DENIED_HINT_APP.ios);
    restoreIos();
    const restoreAndroid = stubNavigator({ userAgent: ANDROID_UA, maxTouchPoints: 5 });
    expect(supportHint("denied")).toBe(DENIED_HINT_APP.android);
    restoreAndroid();
    restoreStandalone();
    expect(supportHint("unsupported")).toBe(SUPPORT_HINTS.unsupported);
  });
});
