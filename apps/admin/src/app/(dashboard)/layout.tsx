"use client";

import { useQueryClient } from "@tanstack/react-query";
import { ExternalLink, LogOut, Menu, PanelsTopLeft } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { AdminWordmark } from "@/components/admin-wordmark";
import { MenuSearch } from "@/components/nav/menu-search";
import { findActiveNavItem, groupLabel } from "@/components/nav/nav-items";
import { NavPrefsProvider } from "@/components/nav/nav-prefs";
import { SIDEBAR_FOCUS, SidebarNav } from "@/components/nav/sidebar-nav";
import { buttonVariants } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { authAPI } from "@/features/auth/api";
import AuthGuard from "@/features/auth/components/auth-guard";
import { WEB_ORIGIN } from "@/lib/origins";

function SidebarContent({ onNavigate, onLogout }: { onNavigate?: () => void; onLogout: () => void }) {
  return (
    <div className="flex flex-col h-full bg-sidebar">
      <div className="flex h-16 shrink-0 items-center border-b border-sidebar-border px-5">
        <AdminWordmark />
      </div>

      <SidebarNav onNavigate={onNavigate} />

      {/* 로그아웃 */}
      <div className="px-3 py-3 border-t border-sidebar-border">
        <a
          href={WEB_ORIGIN}
          target="_blank"
          rel="noopener noreferrer"
          className={`flex items-center gap-3 px-3 py-2 max-md:min-h-11 rounded-md text-sm text-sidebar-foreground hover:bg-sidebar-accent ${SIDEBAR_FOCUS}`}
        >
          <ExternalLink className="w-4 h-4 shrink-0" />
          사용자 웹
        </a>
        <button
          onClick={onLogout}
          className={`flex items-center gap-3 w-full px-3 py-2 max-md:min-h-11 rounded-md text-sm text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground transition-colors ${SIDEBAR_FOCUS}`}
        >
          <LogOut className="w-4 h-4 shrink-0" />
          로그아웃
        </button>
      </div>
    </div>
  );
}

function WorkspaceSection() {
  const active = findActiveNavItem(usePathname());
  return (
    <span className="inline-flex items-center gap-2 text-sm font-medium text-muted-foreground">
      <PanelsTopLeft className="hidden size-4 md:block" aria-hidden="true" />
      {active && groupLabel(active.group)}
    </span>
  );
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [mobileOpen, setMobileOpen] = useState(false);

  async function handleLogout() {
    try {
      await authAPI.logout();
    } finally {
      queryClient.clear();
      router.push("/login");
    }
  }

  return (
    <AuthGuard requireAdmin>
      <NavPrefsProvider>
        {/* 키보드 사용자가 사이드바 메뉴를 건너뛰고 본문으로 바로 가는 링크. 포커스될 때만 보인다. */}
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-[60] focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground focus:outline-2 focus:outline-offset-2 focus:outline-ring"
        >
          본문으로 건너뛰기
        </a>
        <div className="flex min-h-screen bg-admin-bg">
          {/* 데스크톱 사이드바 */}
          <aside className="hidden w-56 shrink-0 md:block xl:w-60 border-r border-sidebar-border">
            <div className="sticky top-0 h-screen">
              <SidebarContent onLogout={handleLogout} />
            </div>
          </aside>

          <div className="flex flex-1 flex-col min-w-0">
            {/* 상단 헤더 */}
            <header className="flex h-14 items-center gap-3 border-b bg-card px-4 md:h-16 md:px-7 xl:px-10 shrink-0">
              {/* 모바일 햄버거 */}
              <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
                <SheetTrigger
                  aria-label="관리자 메뉴 열기"
                  className={buttonVariants({
                    variant: "ghost",
                    size: "sm",
                    className: "md:hidden -ml-2",
                  })}
                >
                  <Menu className="w-5 h-5" />
                </SheetTrigger>
                <SheetContent
                  side="left"
                  className="w-56 p-0 border-r border-sidebar-border [&_[data-slot=sheet-close]]:text-sidebar-foreground [&_[data-slot=sheet-close]]:hover:bg-sidebar-accent [&_[data-slot=sheet-close]]:focus-visible:ring-sidebar-ring"
                >
                  <SheetTitle className="sr-only">관리자 메뉴</SheetTitle>
                  <SheetDescription className="sr-only">관리할 화면을 선택하세요.</SheetDescription>
                  <SidebarContent onNavigate={() => setMobileOpen(false)} onLogout={handleLogout} />
                </SheetContent>
              </Sheet>

              <WorkspaceSection />
              <MenuSearch />
            </header>

            {/* 메인 콘텐츠 */}
            <main
              id="main-content"
              tabIndex={-1}
              className="mx-auto w-full min-w-0 max-w-[90rem] flex-1 bg-admin-bg px-4 py-6 outline-none sm:px-6 md:px-7 md:py-8 xl:px-10"
            >
              {children}
            </main>
          </div>
        </div>
      </NavPrefsProvider>
    </AuthGuard>
  );
}
