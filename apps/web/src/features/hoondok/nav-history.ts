// 앱 안에서 뒤로 갈 기록이 있는지 — 앱바 ←·✕ 를 "들어온 곳으로" 돌릴 때 앱 밖(다른 사이트·빈 탭)으로 나가지 않게 한다.
// 지금 기록의 **위치**로 판단한다. history.length 는 뒤로 가도 줄지 않아, 주소로 바로 연 화면에서 앞으로 갔다 돌아오면
// 첫 화면인데도 "뒤가 있다"로 잘못 본다.
//  - Navigation API 가 있으면 `navigation.canGoBack`(같은 출처 기록만 센다)을 쓴다.
//  - 없는 브라우저(구형 iPhone)는 첫 문서 로드 때보다 기록이 길어졌고, 지금 화면에 앞으로 들어왔을 때만 뒤가 있다고 본다.
//    뒤로 가기로 돌아온 화면은 첫 화면인지 알 수 없어 뒤가 없다고 본다 — ← 가 정해 둔 상위 화면으로 가므로 막히지 않는다.
const initialLength = typeof window === "undefined" ? 0 : window.history.length;

export function canGoBackInApp(): boolean {
  try {
    if ("navigation" in window && window.navigation) return window.navigation.canGoBack;
    return entered.isForward && window.history.length > initialLength;
  } catch {
    return false;
  }
}

// 지금 화면에 들어왔을 때의 경로·기록 길이·앞으로 들어왔는지. Navigation API 가 없는 브라우저에서만 쓴다
let entered = { pathname: "", length: 0, isForward: true };
// 다음에 열릴 화면이 뒤로 가기나 ← 의 상위 화면 이동(replace)으로 열리는가
let isReturning = false;

if (typeof window !== "undefined") {
  window.addEventListener("popstate", () => {
    // 같은 경로면 화면 안의 층·단계가 닫힌 것이다
    if (window.location.pathname !== entered.pathname) isReturning = true;
  });
}

/** 앱 셸이 경로가 바뀔 때마다 부른다. */
export function markScreenEntry(pathname: string): void {
  entered = { pathname, length: window.history.length, isForward: !isReturning };
  isReturning = false;
}

/**
 * 지금 화면(같은 경로)에 쌓인 기록을 건너뛰고 들어온 곳까지 몇 칸 뒤인지. 들어온 곳이 없거나 알 수 없으면 0 이다.
 * 기록의 주소는 Navigation API 로만 볼 수 있다. 없는 브라우저(구형 iPhone)는 들어온 뒤 기록이 늘지 않았을 때만 한 칸으로 보고,
 * 늘었으면 몇 칸인지 몰라 0 이다(← 는 상위 화면으로 간다).
 */
function stepsToLeave(): number {
  if (!("navigation" in window) || !window.navigation) {
    return entered.pathname === window.location.pathname && entered.length === window.history.length ? 1 : 0;
  }
  const entries = window.navigation.entries();
  const here = window.navigation.currentEntry?.index ?? 0;
  for (let index = here - 1; index >= 0; index -= 1) {
    const url = entries[index]?.url;
    if (!url || new URL(url).pathname !== window.location.pathname) return here - index;
  }
  return 0;
}

/** 앱바 ← — 앱 안에서 들어온 곳으로 돌아간다. 돌아갈 곳이 없으면 아무것도 하지 않고 false */
export function goBackInApp(mode: true | "leave"): boolean {
  const steps = !canGoBackInApp() ? 0 : mode === "leave" ? stepsToLeave() : 1;
  if (steps === 0) {
    isReturning = true;
    return false;
  }
  if (steps === 1) window.history.back();
  else window.history.go(-steps);
  return true;
}
