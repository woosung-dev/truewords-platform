import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

// 훈독 PWA 설치 메타 (PLAN-HD-001 Phase 3 C). manifest·아이콘·폰트는 public 정적 파일이라 파일 자체를 단언한다.
const WEB_ROOT = path.resolve(__dirname, "../..");
const PUBLIC_DIR = path.join(WEB_ROOT, "public");
const HOONDOK_CSS = readFileSync(path.join(WEB_ROOT, "src/app/hoondok.css"), "utf8");
const SW_SOURCE = readFileSync(path.join(PUBLIC_DIR, "sw.js"), "utf8");
const GLOBALS_CSS = readFileSync(path.join(WEB_ROOT, "src/app/globals.css"), "utf8");
const PAPER = HOONDOK_CSS.match(/--paper:\s*(#[0-9a-f]{6})/i)?.[1];

type ManifestIcon = { src: string; sizes: string; type: string; purpose: string };
type Manifest = {
  id: string;
  name: string;
  short_name: string;
  description: string;
  lang: string;
  start_url: string;
  scope: string;
  display: string;
  background_color: string;
  theme_color: string;
  icons: ManifestIcon[];
};
const manifest: Manifest = JSON.parse(readFileSync(path.join(PUBLIC_DIR, "hoondok/manifest.webmanifest"), "utf8"));

// PNG IHDR: 16~19 바이트 폭, 20~23 바이트 높이 (big-endian)
function pngSize(file: string) {
  const buf = readFileSync(file);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

async function loadLayout(flag: string) {
  vi.stubEnv("NEXT_PUBLIC_HOONDOK_ENABLED", flag);
  vi.resetModules();
  vi.doMock("next/navigation", () => ({ notFound: vi.fn(), usePathname: () => "/" }));
  return import("../app/(hoondok)/layout");
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
  vi.restoreAllMocks();
});

describe("훈독 PWA 설치 메타", () => {
  it("플래그 ON 이면 manifest·apple-touch·theme-color 를 붙이고 OFF 면 붙이지 않는다", async () => {
    const on = await loadLayout("1");
    const meta = on.generateMetadata();
    expect(meta.manifest).toBe("/hoondok/manifest.webmanifest");
    expect(meta.appleWebApp).toMatchObject({ capable: true, title: "훈독" });
    expect(meta.icons).toMatchObject({ apple: [{ url: "/hoondok/icons/apple-touch-icon-180.png" }] });
    // 루트 app/favicon.ico(Next 기본 삼각형, sizes 256x256)도 함께 붙으므로 탭 크기에 딱 맞는 32 가 있어야 탭에서 이긴다
    expect(meta.icons).toMatchObject({
      icon: expect.arrayContaining([{ url: "/hoondok/icons/favicon-32.png", sizes: "32x32", type: "image/png" }]),
    });
    expect(meta.robots).toEqual({ index: false, follow: false });
    expect(on.generateViewport().themeColor).toBe(PAPER);

    const off = await loadLayout("");
    const offMeta = off.generateMetadata();
    expect(offMeta.manifest).toBeUndefined();
    expect(offMeta.appleWebApp).toBeUndefined();
    expect(offMeta.icons).toBeUndefined();
    expect(offMeta.robots).toEqual({ index: false, follow: false });
    expect(off.generateViewport().themeColor).toBeUndefined();
  });

  it("manifest 는 루트 스코프·standalone·베타 고지·--paper 색이고 id 는 예전 값 그대로다", () => {
    // 웹 루트가 훈독이다(DEC-PWA-026). id 를 바꾸면 설치된 앱이 다른 앱이 된다 — 예전 start_url 이던 /hoondok 을 유지한다.
    expect(manifest).toMatchObject({
      id: "/hoondok",
      start_url: "/",
      scope: "/",
      display: "standalone",
      name: "훈독",
      short_name: "훈독",
      lang: "ko",
    });
    expect(manifest.description).toContain("독립 운영 베타");
    // REQ-PWA-001 독립 베타 정체성 — 공식 앱이 아니라고 밝히고, 공식 앱이라고 주장하는 문구는 없다
    expect(manifest.description).toContain("공식 앱이 아닌");
    expect(manifest.description).not.toMatch(/공식 앱(이에요|입니다)/);
    expect(PAPER).toBeDefined();
    expect(manifest.theme_color).toBe(PAPER);
    expect(manifest.background_color).toBe(PAPER);
    // 문서 바탕(html·body)이 다르면 화면 위아래 끝이 다른 색 띠로 보인다
    expect(GLOBALS_CSS.match(/--background:\s*(#[0-9a-f]{6});/i)?.[1]).toBe(PAPER);
  });

  it("아이콘 파일이 존재하고 PNG 크기가 sizes 와 같다 (192·512 any · 512 maskable · apple 180 · 파비콘 32)", () => {
    expect(manifest.icons.map((icon) => icon.purpose)).toEqual(["any", "any", "maskable"]);
    for (const icon of manifest.icons) {
      // 설치된 앱은 아이콘 URL 이 바뀌어야 새 그림을 받는다 — 그림을 바꾸면 ?v= 를 올린다
      expect(icon.src, icon.src).toMatch(/\.png\?v=\d{8}$/);
      const file = path.join(PUBLIC_DIR, icon.src.split("?")[0]);
      expect(existsSync(file), icon.src).toBe(true);
      expect(icon.type).toBe("image/png");
      const [width, height] = icon.sizes.split("x").map(Number);
      expect(pngSize(file), icon.src).toEqual({ width, height });
    }
    expect(pngSize(path.join(PUBLIC_DIR, "hoondok/icons/apple-touch-icon-180.png"))).toEqual({
      width: 180,
      height: 180,
    });
    expect(pngSize(path.join(PUBLIC_DIR, "hoondok/icons/favicon-32.png"))).toEqual({ width: 32, height: 32 });
    expect(pngSize(path.join(PUBLIC_DIR, "hoondok/icons/logo-64.png"))).toEqual({ width: 64, height: 64 });
  });

  it("Pretendard self-host: 동적 서브셋 조각마다 파일이 있고 OFL 동봉 + 별도 패밀리명 @font-face", () => {
    const fontCss = readFileSync(path.resolve(__dirname, "../app/hoondok-pretendard.css"), "utf8");
    const urls = [...fontCss.matchAll(/url\("(\/hoondok\/fonts\/pretendard-1\.3\.9\/[^"]+\.woff2)"\)/g)].map(
      (m) => m[1],
    );
    expect(urls.length).toBeGreaterThan(80);
    for (const url of urls) {
      // 조각 하나는 작아야 한다 — 전체 파일(2MB)이 섞여 들어오면 서브셋의 의미가 없다
      expect(statSync(path.join(PUBLIC_DIR, url)).size, url).toBeLessThanOrEqual(64 * 1024);
    }
    expect(fontCss.match(/font-family:"Pretendard Hoondok"/g)?.length).toBe(urls.length);
    expect(fontCss.match(/unicode-range:/g)?.length).toBe(urls.length);
    expect(existsSync(path.join(PUBLIC_DIR, "hoondok/fonts/OFL.txt"))).toBe(true);
    expect(HOONDOK_CSS).toMatch(/--sans:\s*"Pretendard Hoondok",/);
  });

  it("Noto Serif KR self-host: 말씀 문장 명조도 조각마다 파일이 있고 OFL 동봉 + 별도 패밀리명", () => {
    const fontCss = readFileSync(path.resolve(__dirname, "../app/hoondok-noto-serif.css"), "utf8");
    const urls = [...fontCss.matchAll(/url\("(\/hoondok\/fonts\/noto-serif-kr-5\.3\.2\/[^"]+\.woff2)"\)/g)].map(
      (m) => m[1],
    );
    expect(urls.length).toBeGreaterThan(100);
    for (const url of urls) {
      expect(statSync(path.join(PUBLIC_DIR, url)).size, url).toBeLessThanOrEqual(128 * 1024);
    }
    expect(fontCss.match(/font-family:"Noto Serif KR Hoondok"/g)?.length).toBe(urls.length);
    expect(existsSync(path.join(PUBLIC_DIR, "hoondok/fonts/noto-serif-kr-5.3.2/OFL.txt"))).toBe(true);
    expect(HOONDOK_CSS).toMatch(/--font-word:\s*"Noto Serif KR Hoondok",/);
  });
});

describe("훈독 서비스워커 등록 컴포넌트 (Phase 3 D)", () => {
  it("플래그 ON 이면 /sw.js 를 scope / 으로 등록하고 구독 없는 예전 /hoondok 등록만 해제한다, serviceWorker 미지원이면 no-op", async () => {
    vi.stubEnv("NEXT_PUBLIC_HOONDOK_ENABLED", "1");
    vi.resetModules();
    const { HoondokServiceWorker } = await import("../features/hoondok/service-worker");

    // jsdom 은 navigator.serviceWorker 를 구현하지 않는다 → 미지원 분기
    expect("serviceWorker" in navigator).toBe(false);
    expect(render(createElement(HoondokServiceWorker)).container.innerHTML).toBe("");

    const register = vi.fn(() => Promise.resolve({}));
    const legacy = { scope: `${window.location.origin}/hoondok`, unregister: vi.fn(async () => true) };
    const current = { scope: `${window.location.origin}/`, unregister: vi.fn(async () => true) };
    const getRegistrations = vi.fn(async () => [legacy, current]);
    Object.defineProperty(navigator, "serviceWorker", {
      value: { register, getRegistrations, addEventListener: vi.fn(), removeEventListener: vi.fn() },
      configurable: true,
    });
    try {
      render(createElement(HoondokServiceWorker));
      await vi.waitFor(() => expect(legacy.unregister).toHaveBeenCalledOnce());
      expect(current.unregister).not.toHaveBeenCalled();
      // updateViaCache:"none" 을 함께 단언한다. Cloudflare 가 sw.js 의 오리진 no-cache 를
      // 4시간으로 덮어쓰므로, 이 옵션이 빠지면 SW_KILL 배포가 그만큼 지연된다.
      expect(register).toHaveBeenCalledWith("/sw.js", {
        scope: "/",
        updateViaCache: "none",
      });
    } finally {
      Reflect.deleteProperty(navigator, "serviceWorker");
    }
  });

  it("돌아오면 새 버전을 확인하고 훈독 알림을 닫는다, 새 SW 가 넘겨받으면 토스트로 알리고 누를 때만 새로고침한다", async () => {
    vi.stubEnv("NEXT_PUBLIC_HOONDOK_ENABLED", "1");
    vi.resetModules();
    const { HoondokServiceWorker, pageReload, UPDATE_READY_MESSAGE, UPDATE_RELOAD_LABEL } = await import(
      "../features/hoondok/service-worker"
    );
    const reload = vi.spyOn(pageReload, "run").mockImplementation(() => undefined);

    const notification = { close: vi.fn() };
    const registration = {
      update: vi.fn(async () => undefined),
      getNotifications: vi.fn(async () => [notification]),
    };
    const listeners: Record<string, () => void> = {};
    const container = {
      controller: {},
      register: vi.fn(async () => registration),
      getRegistrations: vi.fn(async () => []),
      addEventListener: vi.fn((type: string, fn: () => void) => {
        listeners[type] = fn;
      }),
      removeEventListener: vi.fn(),
    };
    let visibility: DocumentVisibilityState = "visible";
    Object.defineProperty(document, "visibilityState", { get: () => visibility, configurable: true });
    Object.defineProperty(navigator, "serviceWorker", { value: container, configurable: true });
    try {
      render(createElement(HoondokServiceWorker));
      // 처음 열 때 이미 떠 있던 훈독 알림을 닫는다
      await vi.waitFor(() => expect(notification.close).toHaveBeenCalledOnce());
      expect(registration.getNotifications).toHaveBeenCalledWith({ tag: "hoondok-read" });

      // 앱으로 돌아오면 sw.js 를 다시 확인한다
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.waitFor(() => expect(registration.update).toHaveBeenCalledOnce());

      // 새 SW 가 넘겨받으면 가려져 있든 보이든 저절로 새로고침하지 않고 토스트로 알린다
      visibility = "hidden";
      act(() => listeners.controllerchange?.());
      visibility = "visible";
      document.dispatchEvent(new Event("visibilitychange"));
      expect(reload).not.toHaveBeenCalled();
      expect(screen.getByText(UPDATE_READY_MESSAGE)).toBeTruthy();

      fireEvent.click(screen.getByRole("button", { name: UPDATE_RELOAD_LABEL }));
      expect(reload).toHaveBeenCalledOnce();
    } finally {
      Reflect.deleteProperty(navigator, "serviceWorker");
      Reflect.deleteProperty(document, "visibilityState");
    }
  });

  it("설치한 앱 창만 SW 에 자기를 알린다", async () => {
    vi.stubEnv("NEXT_PUBLIC_HOONDOK_ENABLED", "1");
    vi.resetModules();
    const { HoondokServiceWorker, HOONDOK_APP_WINDOW_MESSAGE } = await import("../features/hoondok/service-worker");
    expect(SW_SOURCE).toContain(`const APP_WINDOW_MESSAGE = "${HOONDOK_APP_WINDOW_MESSAGE}";`);
    const postMessage = vi.fn();
    const container = {
      controller: {},
      register: vi.fn(async () => ({ active: { postMessage } })),
      getRegistrations: vi.fn(async () => []),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    Object.defineProperty(navigator, "serviceWorker", { value: container, configurable: true });
    try {
      const tab = render(createElement(HoondokServiceWorker));
      await act(async () => undefined);
      expect(postMessage).not.toHaveBeenCalled();
      tab.unmount();

      Object.defineProperty(navigator, "standalone", { value: true, configurable: true });
      render(createElement(HoondokServiceWorker));
      await vi.waitFor(() => expect(postMessage).toHaveBeenCalledWith({ type: HOONDOK_APP_WINDOW_MESSAGE }));
    } finally {
      Reflect.deleteProperty(navigator, "serviceWorker");
      Reflect.deleteProperty(navigator, "standalone");
    }
  });

  it("처음 설치(이전 제어자 없음)는 새 버전 토스트를 띄우지 않는다", async () => {
    vi.stubEnv("NEXT_PUBLIC_HOONDOK_ENABLED", "1");
    vi.resetModules();
    const { HoondokServiceWorker, UPDATE_READY_MESSAGE } = await import("../features/hoondok/service-worker");
    const listeners: Record<string, () => void> = {};
    const container = {
      controller: null,
      register: vi.fn(async () => ({ update: vi.fn(async () => undefined) })),
      getRegistrations: vi.fn(async () => []),
      addEventListener: (type: string, fn: () => void) => {
        listeners[type] = fn;
      },
      removeEventListener: vi.fn(),
    };
    Object.defineProperty(navigator, "serviceWorker", { value: container, configurable: true });
    try {
      render(createElement(HoondokServiceWorker));
      act(() => listeners.controllerchange?.());
      expect(screen.queryByText(UPDATE_READY_MESSAGE)).toBeNull();
    } finally {
      Reflect.deleteProperty(navigator, "serviceWorker");
    }
  });

  it("플래그 OFF 면 등록하지 않는다", async () => {
    vi.stubEnv("NEXT_PUBLIC_HOONDOK_ENABLED", "");
    vi.resetModules();
    const { HoondokServiceWorker } = await import("../features/hoondok/service-worker");
    const register = vi.fn(() => Promise.resolve({}));
    Object.defineProperty(navigator, "serviceWorker", { value: { register }, configurable: true });
    try {
      render(createElement(HoondokServiceWorker));
      expect(register).not.toHaveBeenCalled();
    } finally {
      Reflect.deleteProperty(navigator, "serviceWorker");
    }
  });
});
