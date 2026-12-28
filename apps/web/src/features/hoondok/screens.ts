import type { HoondokTab } from "./tabs";

// 화면 레지스트리 (PLAN-HD-002 W0-W). 앱바 제목·뒤로 링크·탭 귀속·본문 폭을 한 곳에서 정하고 앱 셸이 읽는다.
// 값의 원본은 프로토타입 app.html 의 TITLES·TAB_OF 맵과 각 화면의 `col--read` 여부다. 새 화면을 만드는 쪽은
// 이 목록에 한 줄만 더하고 tabs.ts·app-shell.tsx 는 건드리지 않는다.
export type HoondokScreen = {
  /** pathname 접두. 끝이 `/` 이면 그 아래 세그먼트만 잡고 자기 자신(`/ask`)은 잡지 않는다 */
  match: string;
  /** true 면 pathname 이 정확히 같을 때만 (홈) */
  exact?: boolean;
  title: string;
  /**
   * 화면이 useHoondokScreenTitle 로 정한 제목을 앱바에 반영한다. title 은 그 전이나 오류 때의 기본값이다.
   * work = 원문 API 의 work_title · tab = 화면 안에서 고른 탭 이름
   */
  titleSource?: "work" | "tab";
  /** 있을 때만 앱바에 뒤로 링크를 그린다. 탭 루트 화면은 없다 */
  backHref?: string;
  /**
   * true 면 ← 가 앱 안 앞 기록이 있을 때 브라우저 뒤로(들어온 곳)로 간다. 없으면(바로 연 주소) backHref 로 간다.
   * "leave" 는 그 화면 안에서 쌓인 기록(원문의 구간 넘김, 요약의 근거 창)을 건너뛰고 화면에 들어오기 전으로 간다
   */
  backToHistory?: true | "leave";
  /** 탭 내비에서 켜 둘 탭. 어느 탭에서나 들어오는 화면(설정·알림 등)은 비워 아무 탭도 켜지 않는다 */
  tabId?: HoondokTab["id"];
  /**
   * 본문 폭. home = 홈(≥1024px 앱바 접힘) · read = 산문 640px(`col--read`) · app = 카드/리스트 720px.
   * 프로토타입에서 `col--read` 를 쓰는 화면만 read 다. onb = 질문 흐름 — 앱바를 시각적으로 접고(h1 은 보조기기용) 화면이 자기 머리를 그린다.
   */
  variant: "home" | "read" | "app" | "onb";
  /** true 면 앱바·헤더의 로그인·설정 자리를 숨긴다. 탭 밖 흐름(온보딩·검색 등)이다 */
  hideSettingsLink?: true;
  /** true 면 앱바의 검색 아이콘을 숨긴다(검색 화면 자신·AI 질문 계열). 헤더(≥1024px) 검색 자리는 남는다 */
  hideSearchLink?: true;
  /** true 면 탭 내비를 그리지 않는다. 온보딩은 탭 진입 전이라 내비가 없다 (DES-PWA-003 §2) */
  hideNav?: true;
};

export const HOONDOK_SCREENS: readonly HoondokScreen[] = [
  { match: "/", exact: true, title: "오늘 훈독", tabId: "today", variant: "home" },
  {
    match: "/onboarding",
    title: "로그인",
    backHref: "/",
    tabId: "today",
    variant: "app",
    hideSettingsLink: true,
    hideSearchLink: true,
    hideNav: true,
  },
  // 맞춤 첫 말씀의 각 단계에서 뒤로 가기를 처리하므로 앱바의 뒤로 링크를 두지 않는다
  {
    match: "/start",
    title: "첫 말씀 고르기",
    tabId: "today",
    variant: "onb",
    hideSettingsLink: true,
    hideSearchLink: true,
    hideNav: true,
  },
  {
    match: "/meditate",
    title: "네 단계 훈독",
    tabId: "today",
    variant: "onb",
    hideSettingsLink: true,
    hideSearchLink: true,
    hideNav: true,
  },
  // 개인정보 처리방침 — 온보딩·설정·구글 동의 화면에서 들어온다. 들어온 곳으로 돌아가고, 바로 연 주소면 홈으로 간다.
  // 제목이 길어 좁은 화면에서 두 줄로 꺾이지 않게 검색 아이콘은 숨긴다
  {
    match: "/privacy",
    title: "개인정보 처리방침",
    backHref: "/",
    backToHistory: true,
    variant: "read",
    hideSearchLink: true,
  },
  {
    match: "/privacy/vendors",
    title: "업체와 국외 이전 현황",
    backHref: "/privacy",
    variant: "read",
    hideSearchLink: true,
  },
  {
    match: "/offline",
    title: "오프라인",
    backHref: "/",
    tabId: "today",
    variant: "app",
    hideSettingsLink: true,
  },
  // 오늘의 책갈피 (PLAN-HD-012, SCR-PWA-023·025·026). 받은 사람 화면(/c/{id})은 밖에서 들어오므로 뒤로 링크가 없다.
  {
    match: "/bookmark",
    title: "이번 주 말씀 카드",
    backHref: "/",
    backToHistory: true,
    tabId: "today",
    variant: "app",
  },
  { match: "/c/", title: "훈독", tabId: "today", variant: "app" },
  {
    match: "/bookmarks",
    title: "나의 말씀 카드",
    backHref: "/garden",
    backToHistory: true,
    tabId: "garden",
    variant: "app",
  },
  // 나만의 모음 하나 보기 — 모음 탭에서 들어온다
  {
    match: "/bookmarks/collections/",
    title: "모음",
    backHref: "/bookmarks?filter=collections",
    backToHistory: true,
    tabId: "garden",
    variant: "app",
  },
  { match: "/garden", title: "나의 정원", tabId: "garden", variant: "app" },
  // 지난 훈독 — 네 단계 훈독을 마친 날 목록(정원 "모아 보기")과 하루 보기. 하루 보기는 목록에서 들어오면 그대로 돌아간다
  {
    match: "/garden/past",
    title: "지난 훈독",
    backHref: "/garden",
    backToHistory: true,
    tabId: "garden",
    variant: "app",
  },
  {
    match: "/garden/past/",
    title: "지난 훈독",
    backHref: "/garden/past",
    backToHistory: true,
    tabId: "garden",
    variant: "app",
  },
  // 마친 정성 (방향 C) — 정원 "마친 정성" 묶음의 머리 링크·각 줄에서 들어온다. 하루 보기처럼 들어온 곳으로 돌아간다
  {
    match: "/garden/jeongseong",
    title: "마친 정성",
    backHref: "/garden",
    backToHistory: true,
    tabId: "garden",
    variant: "app",
  },
  {
    match: "/garden/jeongseong/",
    title: "마친 정성",
    backHref: "/garden/jeongseong",
    backToHistory: true,
    tabId: "garden",
    variant: "app",
  },
  // 정성 살펴보기·마치기 (방향 C). 홈 정성 칩·한 줄에서 들어온다
  { match: "/jeongseong", title: "정성 살펴보기", backHref: "/", backToHistory: true, tabId: "today", variant: "app" },
  {
    match: "/jeongseong/close",
    title: "정성 · 마치기",
    backHref: "/",
    backToHistory: true,
    tabId: "today",
    variant: "app",
  },
  // 맞춤 말씀 (기본값 9·10). 관심사는 설정 "나에게 맞추기"·홈 책갈피에서, 마음 한 장은 메뉴에서 뺐고 주소로만 열린다.
  // 본문은 설정형 560 (personal.css `.ps-form`)
  {
    match: "/garden/interests",
    title: "관심사와 마음",
    backHref: "/settings",
    backToHistory: true,
    variant: "app",
  },
  // 단계마다 기록이 쌓인다 — 폰의 뒤로 가기는 앞 단계로, ← 는 들어온 곳으로 간다
  {
    match: "/pray",
    title: "마음 한 장",
    backHref: "/library",
    backToHistory: "leave",
    tabId: "library",
    variant: "app",
  },
  // 나의 기록 (C1). 기기 기록도 정원에서 들어오므로 뒤로는 정원이다
  // 제목은 정원 "모아 보기" 의 이름과 같다. 북마크 탭이면 화면이 "북마크" 로 바꾼다
  {
    match: "/records",
    title: "형광펜·노트",
    titleSource: "tab",
    backHref: "/garden",
    backToHistory: true,
    tabId: "garden",
    variant: "app",
  },
  {
    match: "/records/device",
    title: "이 기기의 기록",
    // 기기 기록을 열거나 새로고침할 때는 헤더도 계정 조회를 보내지 않는다.
    hideSettingsLink: true,
    backHref: "/garden",
    backToHistory: true,
    tabId: "garden",
    variant: "app",
  },
  {
    match: "/records/notes",
    title: "나의 한 줄",
    backHref: "/garden",
    backToHistory: true,
    tabId: "garden",
    variant: "app",
  },
  // 설정에서는 계정 링크가 현재 위치를 표시한다.
  { match: "/settings", title: "설정", backHref: "/", backToHistory: true, variant: "app" },
  // 훈독 사용법 한 장 (SCR-PWA-040). 설정 "안내"에서 들어온다
  {
    match: "/settings/guide",
    title: "훈독 사용법",
    backHref: "/settings",
    backToHistory: true,
    variant: "read",
    hideSearchLink: true,
  },
  { match: "/notifications", title: "알림센터", backHref: "/", backToHistory: true, variant: "app" },
  // 공지 상세 (API-HD-079). 목록(알림센터 공지 탭)에서 들어오면 그대로 돌아가고, 바로 연 주소면 공지 목록으로 간다
  {
    match: "/notices/",
    title: "공지",
    backHref: "/notifications?tab=notices",
    backToHistory: true,
    variant: "read",
  },
  // AI 질문 계열도 모바일 앱바에 말씀 검색을 둔다 — PC 헤더와 같게. 질문 검색(홈 돋보기)은 라벨이 "질문 검색"이라 구분된다.
  // /ask/log 는 홈 "내 질문" 탭으로 리다이렉트만 하므로 항목이 없다.
  { match: "/ask", title: "AI 질문", tabId: "ask", variant: "read" },
  // 새 질문은 전체 화면 — 앱바를 접고 화면이 ✕·제목·보내기 머리를 그린다
  {
    match: "/ask/new",
    title: "새 질문하기",
    tabId: "ask",
    variant: "onb",
    hideSettingsLink: true,
    hideSearchLink: true,
    hideNav: true,
  },
  {
    match: "/ask/p/",
    title: "공개 질문",
    backHref: "/ask",
    backToHistory: true,
    tabId: "ask",
    variant: "read",
  },
  {
    match: "/summaries",
    title: "AI 요약",
    backHref: "/library",
    backToHistory: true,
    tabId: "library",
    variant: "app",
  },
  {
    match: "/summaries/",
    title: "AI 요약",
    backHref: "/summaries",
    backToHistory: "leave",
    tabId: "library",
    variant: "app",
  },
  // /ask/{id} — new·p 가 아닌 세그먼트. 위 항목보다 접두가 짧아 최장 매치에서 자연히 밀린다
  {
    match: "/ask/",
    title: "질문",
    backHref: "/ask",
    backToHistory: true,
    tabId: "ask",
    variant: "read",
  },
  { match: "/library", title: "말씀", tabId: "library", variant: "app" },
  // /library/{series} — 저작물 한 건의 권 목록. 제목은 API-HD-023 의 저작물 제목으로 바뀐다
  {
    match: "/library/",
    title: "저작물",
    titleSource: "work",
    backHref: "/library",
    backToHistory: true,
    tabId: "library",
    variant: "app",
  },
  {
    match: "/search",
    title: "말씀 검색",
    backHref: "/library",
    backToHistory: true,
    tabId: "library",
    variant: "app",
    hideSettingsLink: true,
    hideSearchLink: true,
  },
  {
    match: "/words",
    title: "원문 읽기",
    titleSource: "work",
    backHref: "/library",
    backToHistory: "leave",
    tabId: "library",
    variant: "read",
  },
];

const HOME_SCREEN = HOONDOK_SCREENS[0];

function isMatch(screen: HoondokScreen, pathname: string): boolean {
  if (screen.exact) return pathname === screen.match;
  if (pathname === screen.match) return true;
  const prefix = screen.match.endsWith("/") ? screen.match : `${screen.match}/`;
  return pathname.startsWith(prefix);
}

/** pathname 에 맞는 화면. 여러 개면 접두가 가장 긴 것, 없으면 홈 항목이다. */
export function screenFor(pathname: string): HoondokScreen {
  let best: HoondokScreen | undefined;
  for (const screen of HOONDOK_SCREENS) {
    if (isMatch(screen, pathname) && (!best || screen.match.length > best.match.length)) best = screen;
  }
  return best ?? HOME_SCREEN;
}
