import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { notificationsAPI } from "@/features/hoondok/notifications/api";
import {
  fromReadTimeParts,
  isPresetTime,
  kstMinutesNow,
  nearestPreset,
  READ_TIME_PRESETS,
  toReadTimeParts,
} from "@/features/hoondok/notifications/presets";
import { detectPushSupport, urlBase64ToUint8Array } from "@/features/hoondok/notifications/push-support";

// PLAN-HD-006 — 알림 지원 판정(순수 함수)과 API 어댑터. React 없이 본다.
const IOS_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148";
const DESKTOP_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/128.0 Safari/537.36";

function stubNavigator(props: Record<string, unknown>) {
  for (const [key, value] of Object.entries(props))
    Object.defineProperty(navigator, key, { value, configurable: true });
  return () => {
    for (const key of Object.keys(props)) Reflect.deleteProperty(navigator, key);
  };
}

/** 지원되는 브라우저(Push·Notification·SW 있음, 권한 미결정, 데스크톱) 를 만든다. */
function stubSupportedBrowser(permission: NotificationPermission = "default") {
  vi.stubGlobal("PushManager", class {});
  vi.stubGlobal("Notification", { permission, requestPermission: vi.fn(async () => permission) });
  return stubNavigator({ userAgent: DESKTOP_UA, maxTouchPoints: 0, serviceWorker: { ready: Promise.resolve({}) } });
}

let restoreNavigator = () => {};
beforeEach(() => {
  restoreNavigator = () => {};
});
afterEach(() => {
  restoreNavigator();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("detectPushSupport 5상태", () => {
  it("disabled: 서버 설정이 없으면 브라우저가 지원해도 켤 수 없다", () => {
    restoreNavigator = stubSupportedBrowser();
    expect(detectPushSupport(false)).toBe("disabled");
  });

  it("unsupported: PushManager·Notification·serviceWorker 중 하나라도 없으면", () => {
    restoreNavigator = stubNavigator({ userAgent: DESKTOP_UA, maxTouchPoints: 0 });
    expect(detectPushSupport(true)).toBe("unsupported");
    vi.stubGlobal("PushManager", class {});
    expect(detectPushSupport(true)).toBe("unsupported");
    vi.stubGlobal("Notification", { permission: "default" });
    expect(detectPushSupport(true)).toBe("unsupported"); // navigator.serviceWorker 없음
  });

  it("ios-not-installed: PushManager·Notification·serviceWorker 가 없는 iOS 사파리 탭", () => {
    // 실제 iOS 사파리 탭 그대로 — 푸시 API 가 하나도 없다. 능력을 먼저 보면 "미지원" 으로 끝나 설치 안내에 닿지 못한다
    restoreNavigator = stubNavigator({ userAgent: IOS_UA, maxTouchPoints: 5 });
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({ matches: false })),
    );
    expect("PushManager" in window).toBe(false);
    expect("Notification" in window).toBe(false);
    expect(detectPushSupport(true)).toBe("ios-not-installed");
    // 서버 설정이 없으면 iOS 여도 "준비 중" 이 먼저다
    expect(detectPushSupport(false)).toBe("disabled");
  });

  it("iOS 홈 화면 앱: 설치하면 생기는 푸시 API 로 판정하고, 그래도 없으면(구형 iOS) 미지원", () => {
    restoreNavigator = stubSupportedBrowser();
    const restoreIos = stubNavigator({ userAgent: IOS_UA, maxTouchPoints: 5 });
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({ matches: true })),
    );
    expect(detectPushSupport(true)).toBe("ready");
    vi.unstubAllGlobals();
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({ matches: true })),
    );
    expect(detectPushSupport(true)).toBe("unsupported");
    restoreIos();
  });

  it("인앱 브라우저(iPhone 카카오톡)는 홈 화면 추가로도 풀리지 않으니 설치 안내가 아니라 미지원", () => {
    restoreNavigator = stubSupportedBrowser();
    const restoreKakao = stubNavigator({
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 KAKAOTALK 10.8.5",
      maxTouchPoints: 5,
    });
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({ matches: false })),
    );
    expect(detectPushSupport(true)).toBe("unsupported");
    // 서버 설정이 없으면 여전히 "준비 중" 이 먼저다
    expect(detectPushSupport(false)).toBe("disabled");
    restoreKakao();
  });

  it("데스크톱은 iOS 분기를 타지 않는다 — 푸시 API 가 없으면 미지원, 있으면 준비", () => {
    restoreNavigator = stubNavigator({ userAgent: DESKTOP_UA, maxTouchPoints: 0 });
    expect(detectPushSupport(true)).toBe("unsupported");
    restoreNavigator();
    restoreNavigator = stubSupportedBrowser();
    expect(detectPushSupport(true)).toBe("ready");
  });

  it("denied: 이미 차단했으면 다시 물을 수 없다", () => {
    restoreNavigator = stubSupportedBrowser("denied");
    expect(detectPushSupport(true)).toBe("denied");
  });

  it("ready: 설정·브라우저·권한이 모두 통과", () => {
    restoreNavigator = stubSupportedBrowser("granted");
    expect(detectPushSupport(true)).toBe("ready");
  });
});

describe("urlBase64ToUint8Array", () => {
  it("base64url(-,_) 과 패딩 없는 문자열을 그대로 바이트로 만든다", () => {
    const key = btoa(String.fromCharCode(251, 255, 190))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
    expect([...urlBase64ToUint8Array(key)]).toEqual([251, 255, 190]);
  });
});

describe("notificationsAPI", () => {
  function stubFetch(status: number, body: unknown = {}) {
    const fetchMock = vi.fn(
      async () =>
        new Response(status === 204 ? null : JSON.stringify(body), {
          status,
          headers: status === 204 ? {} : { "Content-Type": "application/json" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  it("subscribe: POST /hoondok/me/push + 쿠키 + X-Requested-With", async () => {
    const fetchMock = stubFetch(201, { id: "s1", endpoint: "https://push.example/abc", created_at: "2026-09-22" });
    await notificationsAPI.subscribe({
      endpoint: "https://push.example/abc",
      keys: { p256dh: "p", auth: "a" },
      user_agent: DESKTOP_UA,
    });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/backend/hoondok/me/push");
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("include");
    expect(new Headers(init.headers).get("X-Requested-With")).toBe("XMLHttpRequest");
    expect(JSON.parse(init.body as string)).toEqual({
      endpoint: "https://push.example/abc",
      keys: { p256dh: "p", auth: "a" },
      user_agent: DESKTOP_UA,
    });
  });

  it("unsubscribe: endpoint 를 인코딩해 쿼리에 싣고 204 를 받는다", async () => {
    const fetchMock = stubFetch(204);
    await notificationsAPI.unsubscribe("https://push.example/a?b=1&c=2");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/backend/hoondok/me/push?endpoint=https%3A%2F%2Fpush.example%2Fa%3Fb%3D1%26c%3D2");
    expect(init.method).toBe("DELETE");
  });

  it("savePrefs: PUT 본문은 계약 2필드뿐이다", async () => {
    const fetchMock = stubFetch(200, {
      read_enabled: true,
      read_time: "06:30",
      subscription_count: 1,
    });
    const prefs = await notificationsAPI.savePrefs({
      read_enabled: true,
      read_time: "06:30",
    });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/backend/hoondok/me/notifications");
    expect(init.method).toBe("PUT");
    expect(JSON.parse(init.body as string)).toEqual({
      read_enabled: true,
      read_time: "06:30",
    });
    expect(prefs.subscription_count).toBe(1);
  });
});

describe("시트의 오전·오후 / 시 / 15분 칸 ↔ HH:MM", () => {
  it("자정·정오·밤 늦은 시각을 12시간제 칸으로 나누고 그대로 되돌린다", () => {
    const cases = [
      ["00:00", { meridiem: "am", hour12: 12, minute: 0 }],
      ["12:00", { meridiem: "pm", hour12: 12, minute: 0 }],
      ["23:45", { meridiem: "pm", hour12: 11, minute: 45 }],
      ["05:30", { meridiem: "am", hour12: 5, minute: 30 }],
    ] as const;
    for (const [time, parts] of cases) {
      expect(toReadTimeParts(time)).toEqual(parts);
      expect(fromReadTimeParts(parts)).toBe(time);
    }
  });

  it("15분 칸에 없는 값은 가장 가까운 칸으로 맞추고, 자정을 넘으면 00:00 으로 돈다", () => {
    expect(fromReadTimeParts(toReadTimeParts("06:47"))).toBe("06:45");
    expect(fromReadTimeParts(toReadTimeParts("06:53"))).toBe("07:00");
    expect(fromReadTimeParts(toReadTimeParts("23:53"))).toBe("00:00");
  });
});

describe("추천 시각 4칸 · 가장 가까운 칸", () => {
  const at = (time: string) => {
    const [hour, minute] = time.split(":").map(Number);
    return nearestPreset(hour * 60 + minute).time;
  };

  it("칸은 새벽·아침·점심·저녁 네 개이고 서버 기본값 06:00 은 칸에 없다(직접 고른 시각)", () => {
    expect(READ_TIME_PRESETS.map((preset) => preset.time)).toEqual(["05:30", "07:30", "12:30", "21:30"]);
    expect(isPresetTime("06:00")).toBe(false);
    expect(isPresetTime("21:30")).toBe(true);
  });

  it("칸 시각 그대로면 그 칸, 그 사이는 가까운 칸", () => {
    for (const preset of READ_TIME_PRESETS) expect(at(preset.time)).toBe(preset.time);
    expect(at("06:29")).toBe("05:30");
    expect(at("06:31")).toBe("07:30");
    expect(at("11:00")).toBe("12:30");
    expect(at("20:00")).toBe("21:30");
  });

  it("하루는 원이다 — 자정 무렵은 전날 저녁 칸이, 새벽 두세 시는 새벽 칸이 가깝다", () => {
    expect(at("00:00")).toBe("21:30"); // 저녁까지 150분 · 새벽까지 330분
    expect(at("23:59")).toBe("21:30");
    expect(at("03:00")).toBe("05:30"); // 저녁에서 330분 · 새벽까지 150분
  });

  it("거리가 같으면 지금보다 앞선 칸 — 알림이 평소 읽는 때보다 먼저 오게", () => {
    expect(at("06:30")).toBe("05:30"); // 60 · 60
    expect(at("10:00")).toBe("07:30"); // 150 · 150
    expect(at("17:00")).toBe("12:30"); // 270 · 270
    expect(at("01:30")).toBe("21:30"); // 240 · 240, 자정을 넘어 앞선 칸
  });

  it("지금 시각은 기기 시간대가 아니라 KST 로 잰다", () => {
    expect(kstMinutesNow(new Date("2026-09-28T22:45:00Z"))).toBe(7 * 60 + 45); // KST 9/29 07:45
    expect(kstMinutesNow(new Date("2026-09-29T15:00:00Z"))).toBe(0); // KST 자정
  });
});
