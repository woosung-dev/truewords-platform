// 훈독 레이아웃 — 웹 앱 루트(/) 아래 화면 전체(DEC-PWA-026). 비로그인으로도 읽는다 (PLAN-HD-001 §4).
// React Query Provider 는 루트 layout 을 공유한다. 토큰·컴포넌트 CSS 와 Pretendard self-host(@font-face) 는
// .hd-app 스코프·/hoondok/fonts 로 격리하고, PWA manifest·아이콘·theme-color(Phase 3 C)와 서비스워커 등록(Phase 3 D)도
// 이 레이아웃에만 붙인다. beforeinstallprompt 리스너(Phase 3 E)도 같다 — 카드는 홈에만 있지만 이벤트는 어느 경로에서든 발사된다.
// 인앱 브라우저 안내(카카오톡 등)는 앱 셸 위에, 설치 권유·알림 제안을 그리는 하단 안내 자리는 앱 셸 아래에 하나만 둔다 — 화면은 신호만 보낸다.
// 화면 그룹 CSS(_hoondok/*.css, W0-W) 는 hoondok.css 뒤에 고정 순서로 import 한다 — 토큰은 hoondok.css 한 곳에만 있다.
import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { OwlHelp } from "@/features/hoondok/help/owl-help";
import "@/app/hoondok.css";
import "@/app/hoondok-pretendard.css";
import "@/app/hoondok-noto-serif.css";
import "@/app/_hoondok/garden.css";
import "@/app/_hoondok/settings.css";
import "@/app/_hoondok/sheet.css";
import "@/app/_hoondok/note.css";
import "@/app/_hoondok/ask.css";
import "@/app/_hoondok/library.css";
import "@/app/_hoondok/summaries.css";
import "@/app/_hoondok/together.css";
import "@/app/_hoondok/cards.css";
import "@/app/_hoondok/menu.css";
import "@/app/_hoondok/onboarding.css";
import "@/app/_hoondok/personal.css";
import "@/app/_hoondok/home.css";
import "@/app/_hoondok/jeongseong-theme.css";
import "@/app/_hoondok/jeongseong-start.css";
import "@/app/_hoondok/privacy.css";
import "@/app/_hoondok/guide.css";
import "@/app/_hoondok/owl-help.css";
import "@/app/_hoondok/meditate.css";
import "@/app/_hoondok/notices.css";
import "@/app/_hoondok/weekly.css";
import "@/app/_hoondok/home-meditate.css";
import "@/app/_hoondok/official-jeongseong.css";
import "@/app/_hoondok/home-dawn.css";
import "@/app/_hoondok/greeting.css";
import { HoondokAppShell } from "@/components/hoondok";
import { isHoondokEnabled } from "@/features/hoondok/flag";
import { HoondokInAppBrowserBanner } from "@/features/hoondok/install/components/in-app-browser-banner";
import { HoondokInstallGuide } from "@/features/hoondok/install/components/install-guide";
import { HoondokInstallPromptListener } from "@/features/hoondok/install/components/install-prompt-listener";
import { inAppBrowser } from "@/features/hoondok/install/platform";
import { HoondokNoticeSlot } from "@/features/hoondok/notice/components/notice-slot";
import { HoondokErrorListener } from "@/features/hoondok/observability/listener";
import { HoondokPrefsSync } from "@/features/hoondok/prefs/prefs-sync";
import {
  HOONDOK_APPLE_TOUCH_ICON,
  HOONDOK_FAVICON_32,
  HOONDOK_ICON_192,
  HOONDOK_MANIFEST_PATH,
  HOONDOK_THEME_COLOR,
} from "@/features/hoondok/pwa";
import { HoondokServiceWorker } from "@/features/hoondok/service-worker";

// 베타 기간 검색 색인 금지 (권리 미확정 정본). next.config headers() 의 X-Robots-Tag 와 짝이다.
const BASE_METADATA: Metadata = {
  title: "훈독",
  description: "아침 3분 훈독 · 독립 운영 베타",
  robots: { index: false, follow: false },
};

// 플래그 OFF 면 404 응답에 manifest·아이콘 링크가 새지 않도록 설치 메타를 붙이지 않는다.
export function generateMetadata(): Metadata {
  if (!isHoondokEnabled()) return BASE_METADATA;
  return {
    ...BASE_METADATA,
    manifest: HOONDOK_MANIFEST_PATH,
    appleWebApp: { capable: true, title: "훈독", statusBarStyle: "default" },
    icons: {
      icon: [
        { url: HOONDOK_ICON_192, sizes: "192x192", type: "image/png" },
        { url: HOONDOK_FAVICON_32, sizes: "32x32", type: "image/png" },
      ],
      apple: [{ url: HOONDOK_APPLE_TOUCH_ICON, sizes: "180x180", type: "image/png" }],
    },
  };
}

export function generateViewport(): Viewport {
  return isHoondokEnabled() ? { themeColor: HOONDOK_THEME_COLOR } : {};
}

// 오늘 날짜(KST)를 요청마다 계산하므로 정적 프리렌더를 끈다.
export const dynamic = "force-dynamic";

export default async function HoondokLayout({ children }: { children: ReactNode }) {
  if (!isHoondokEnabled()) notFound();
  const isInApp = inAppBrowser((await headers()).get("user-agent") ?? "") !== null;
  return (
    // 디자인 스코프는 class 로 건다. Clarity 엄격 가림이 data-* 값을 점으로 바꿔, data-app 에 걸면 녹화가 맨 HTML 로 보인다.
    <div className="hd-app" data-app="hoondok">
      <HoondokInAppBrowserBanner />
      <HoondokAppShell>{children}</HoondokAppShell>
      <OwlHelp />
      <HoondokNoticeSlot />
      <HoondokInstallGuide isInApp={isInApp} />
      <HoondokErrorListener />
      <HoondokPrefsSync />
      <HoondokServiceWorker />
      <HoondokInstallPromptListener />
    </div>
  );
}
