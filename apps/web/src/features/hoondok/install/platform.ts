// 설치 안내 분기용 플랫폼 판정 (PLAN-HD-001 Phase 3 E). 브라우저에서만 부른다 — 호출자가 typeof window 를 먼저 본다.

/** 이미 홈 화면 앱으로 열렸으면 true (안드로이드 display-mode · iOS navigator.standalone). */
export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (window.matchMedia("(display-mode: standalone)").matches) return true;
  } catch {
    // matchMedia 미구현 환경
  }
  return (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/** iPhone·iPad(iPadOS 13+ 는 Macintosh UA + 터치)면 true. iOS 의 Chrome·Firefox 도 공유 시트로만 설치하므로 같은 분기다. */
export function isIos(userAgent?: string, maxTouchPoints?: number): boolean {
  if (typeof navigator === "undefined") return false;
  const agent = userAgent ?? navigator.userAgent;
  const touch = maxTouchPoints ?? navigator.maxTouchPoints ?? 0;
  if (/iPhone|iPad|iPod/.test(agent)) return true;
  return /Macintosh/.test(agent) && touch > 1;
}

/**
 * 인앱 브라우저(웹뷰)면 종류를, 일반 브라우저면 null. 인앱에서는 홈 화면 추가·웹 푸시가 되지 않는다.
 * 카카오톡만 외부 브라우저로 여는 스킴(`kakaotalk://web/openExternal`)이 있어 따로 구분한다.
 * UA 표식: 카카오톡 `KAKAOTALK` · 네이버 `NAVER(inapp` · 인스타그램 `Instagram` · 페이스북 `FBAN`/`FBAV`/`FB_IAB` ·
 * 라인 `Line/` · 다음 `DaumApps` · 밴드 `BAND/`. 헤드리스 Chromium·일반 사파리/크롬 UA 에는 어느 것도 없다.
 */
export function inAppBrowser(userAgent?: string): "kakaotalk" | "other" | null {
  const agent = userAgent ?? (typeof navigator === "undefined" ? "" : navigator.userAgent);
  if (/KAKAOTALK/i.test(agent)) return "kakaotalk";
  if (/NAVER\(inapp|Instagram|FBAN|FBAV|FB_IAB|(?:^|[\s;])Line\/|DaumApps|(?:^|[\s;])BAND\//.test(agent))
    return "other";
  return null;
}

/** 카카오톡 인앱에서 같은 주소를 기기 기본 브라우저로 여는 스킴 URL. */
export function kakaoOpenExternalUrl(href: string): string {
  return `kakaotalk://web/openExternal?url=${encodeURIComponent(href)}`;
}

/**
 * 바깥 브라우저로 넘기는 이동 한 곳. 객체 메서드로 두는 이유는 테스트가 `vi.spyOn(externalNavigation, "go")` 로
 * 가로채기 위해서다 — jsdom 은 location.href 대입(스킴 이동)을 막을 방법이 없다.
 */
export const externalNavigation = {
  go(url: string): void {
    window.location.href = url;
  },
};

/** 안드로이드면 true. 인앱에서 Chrome 으로 넘기는 intent 와 안드로이드 설치 단계 안내에 쓴다. */
export function isAndroid(userAgent?: string): boolean {
  const agent = userAgent ?? (typeof navigator === "undefined" ? "" : navigator.userAgent);
  return /Android/i.test(agent);
}

/**
 * 데스크톱에서 수동 설치 메뉴가 있는 브라우저. Mac Safari 는 파일(공유) → 'Dock에 추가',
 * Chrome·Edge 는 주소창 설치 아이콘 또는 메뉴의 '앱으로 설치'다. Firefox 는 데스크톱 설치가 없어 null(일반 안내).
 * iOS·안드로이드는 호출자가 먼저 거른다 — iPad 는 Macintosh UA 라 isIos 를 먼저 본다.
 */
export function desktopInstallBrowser(userAgent?: string): "mac-safari" | "chromium" | null {
  const agent = userAgent ?? (typeof navigator === "undefined" ? "" : navigator.userAgent);
  if (/Android|iPhone|iPad|iPod|Firefox\/|FxiOS/.test(agent)) return null;
  if (/Edg\/|Chrome\//.test(agent)) return "chromium";
  if (/Macintosh/.test(agent) && /Version\/[\d.]+.*Safari\//.test(agent)) return "mac-safari";
  return null;
}

/**
 * 안드로이드 인앱(네이버·인스타그램 등)에서 같은 주소를 Chrome 으로 여는 intent URL.
 * 카카오톡처럼 외부 열기 스킴이 없는 웹뷰도 intent:// 는 대부분 시스템에 넘긴다. Chrome 이 없으면 browser_fallback_url 로 그대로 연다.
 */
export function chromeIntentUrl(href: string): string {
  const url = new URL(href);
  const scheme = url.protocol.replace(":", "");
  const fallback = encodeURIComponent(href);
  return `intent://${url.host}${url.pathname}${url.search}#Intent;scheme=${scheme};package=com.android.chrome;S.browser_fallback_url=${fallback};end`;
}
