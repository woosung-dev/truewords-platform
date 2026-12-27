"use client";

import { Menu as AccountMenu } from "@base-ui/react/menu";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, ExternalLink, Home, LogOut, Menu, Settings, UserRound } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { AdminDocumentTitle } from "@/components/admin-document-title";
import { AdminWordmark } from "@/components/admin-wordmark";
import { LeaveGuardProvider, useLeaveGuard } from "@/components/leave-guard";
import { MenuSearch } from "@/components/nav/menu-search";
import { findActiveNavItem, groupLabel, type NavItem, subgroupLabel } from "@/components/nav/nav-items";
import { NavPrefsProvider } from "@/components/nav/nav-prefs";
import { SIDEBAR_FOCUS, SidebarNav } from "@/components/nav/sidebar-nav";
import { buttonVariants } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { authAPI } from "@/features/auth/api";
import AuthGuard from "@/features/auth/components/auth-guard";
import { useMe } from "@/features/auth/hooks";
import { WEB_ORIGIN } from "@/lib/origins";

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <div className="flex h-full min-h-0 flex-col bg-sidebar pb-2">
      <div className="flex h-[60px] shrink-0 items-center border-b border-sidebar-border px-5">
        <Link
          href="/dashboard"
          onClick={onNavigate}
          aria-label="TrueWords 관리자 홈"
          className={`rounded-md ${SIDEBAR_FOCUS}`}
        >
          <AdminWordmark />
        </Link>
      </div>
      <SidebarNav onNavigate={onNavigate} />
    </div>
  );
}

const detailLabels: Record<string, string> = {
  new: "새로 만들기",
  edit: "편집",
  batch: "여러 개 만들기",
  queries: "질문 탐색",
};

function WorkspacePath({ item, detail }: { item: NavItem; detail?: string }) {
  return (
    <nav aria-label="현재 경로" className="min-w-0 shrink truncate text-sm">
      <span className="block truncate text-xs font-medium leading-4 text-muted-foreground sm:hidden">
        TrueWords 관리자
      </span>
      <ol className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
        <li className="hidden shrink-0 sm:block">
          <Link
            href="/dashboard"
            aria-label="오늘 운영 홈"
            className={`flex size-7 items-center justify-center rounded hover:text-primary ${SIDEBAR_FOCUS}`}
          >
            <Home className="size-4" aria-hidden="true" />
          </Link>
        </li>
        <li className="hidden items-center gap-1.5 whitespace-nowrap sm:flex">
          <ChevronRight className="size-3" aria-hidden="true" />
          {item.group && (
            <>
              {groupLabel(item.group)}
              <ChevronRight className="size-3" aria-hidden="true" />
              {item.subgroup && (
                <span className="hidden items-center gap-1.5 xl:inline-flex">
                  {subgroupLabel(item.subgroup)}
                  <ChevronRight className="size-3" aria-hidden="true" />
                </span>
              )}
            </>
          )}
        </li>
        <li className="min-w-0 truncate font-semibold text-foreground" aria-current={detail ? undefined : "page"}>
          {detail ? (
            <Link href={item.href} className={`hover:underline ${SIDEBAR_FOCUS}`}>
              {item.label}
            </Link>
          ) : (
            item.label
          )}
        </li>
        {detail && (
          <li aria-current="page" className="flex shrink-0 items-center gap-1.5">
            <ChevronRight className="size-3 shrink-0" aria-hidden="true" />
            {detail}
          </li>
        )}
      </ol>
    </nav>
  );
}

const accountItem =
  "flex min-h-9 cursor-pointer items-center gap-2 rounded px-2.5 text-sm text-foreground outline-none data-highlighted:bg-muted max-md:min-h-11";

function AccountControl({ onLogout }: { onLogout: () => void }) {
  const { data: me } = useMe();
  const { requestLeave } = useLeaveGuard();
  return (
    <AccountMenu.Root>
      <AccountMenu.Trigger
        aria-label="관리자 계정 메뉴"
        className={`inline-flex min-h-9 shrink-0 items-center gap-2 rounded-md px-1.5 text-sm font-semibold hover:bg-muted max-md:min-h-11 max-md:min-w-11 max-md:justify-center ${SIDEBAR_FOCUS}`}
      >
        <span className="grid size-7 place-items-center rounded-full bg-secondary text-sidebar-foreground">
          <UserRound aria-hidden="true" className="size-4" strokeWidth={1.7} />
        </span>
        <span className="hidden lg:inline">관리자</span>
        <ChevronDown aria-hidden="true" className="hidden size-3 text-muted-foreground lg:inline" />
      </AccountMenu.Trigger>
      <AccountMenu.Portal>
        <AccountMenu.Positioner align="end" sideOffset={8} className="z-50">
          <AccountMenu.Popup className="w-56 rounded-lg border bg-popover p-1.5 text-popover-foreground shadow-lg">
            <div className="mb-1 border-b px-2.5 pt-1.5 pb-2.5">
              <p className="text-sm font-semibold">관리자 계정</p>
              {me?.email && <p className="mt-0.5 text-xs text-muted-foreground">{me.email}</p>}
            </div>
            <AccountMenu.LinkItem render={<Link href="/settings" />} className={accountItem}>
              <Settings aria-hidden="true" className="size-4" />
              관리자 계정
            </AccountMenu.LinkItem>
            <AccountMenu.LinkItem
              render={<a href={WEB_ORIGIN} target="_blank" rel="noopener noreferrer" />}
              className={accountItem}
            >
              <ExternalLink aria-hidden="true" className="size-4" />
              사용자 웹
            </AccountMenu.LinkItem>
            <AccountMenu.Item onClick={() => requestLeave(onLogout)} className={accountItem}>
              <LogOut aria-hidden="true" className="size-4" />
              로그아웃
            </AccountMenu.Item>
          </AccountMenu.Popup>
        </AccountMenu.Positioner>
      </AccountMenu.Portal>
    </AccountMenu.Root>
  );
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const item = findActiveNavItem(pathname);
  const suffix = item && pathname.slice(item.href.length).split("/").filter(Boolean).at(-1);
  const detail = suffix ? (detailLabels[suffix] ?? "상세") : undefined;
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

  const content = (
    <AuthGuard requireAdmin>
      <LeaveGuardProvider>
        <NavPrefsProvider>
          <a
            href="#main-content"
            className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-3 focus:z-[60] focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground focus:outline-2 focus:outline-offset-2 focus:outline-ring"
          >
            본문으로 건너뛰기
          </a>
          <div className="flex min-h-screen bg-admin-bg">
            <aside className="sticky top-0 hidden h-dvh w-[228px] shrink-0 border-r border-sidebar-border md:block">
              <SidebarContent />
            </aside>
            <div className="flex min-w-0 flex-1 flex-col">
              <header className="relative z-30 flex h-14 shrink-0 items-center gap-1.5 border-b bg-card px-3 sm:gap-3 md:h-[60px] md:px-6 xl:px-8">
                <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
                  <SheetTrigger
                    aria-label="관리자 메뉴 열기"
                    className={buttonVariants({ variant: "ghost", size: "icon", className: "md:hidden" })}
                  >
                    <Menu aria-hidden="true" className="size-5" />
                  </SheetTrigger>
                  <SheetContent
                    side="left"
                    className="w-[min(84vw,280px)] gap-0 border-r border-sidebar-border p-0 data-[side=left]:w-[min(84vw,280px)] [&_[data-slot=sheet-close]]:top-2 [&_[data-slot=sheet-close]]:right-2"
                  >
                    <SheetTitle className="sr-only">관리자 메뉴</SheetTitle>
                    <SheetDescription className="sr-only">관리할 화면을 선택하세요.</SheetDescription>
                    <SidebarContent onNavigate={() => setMobileOpen(false)} />
                  </SheetContent>
                </Sheet>
                {item && <WorkspacePath item={item} detail={detail} />}
                <MenuSearch />
                <AccountControl onLogout={handleLogout} />
              </header>
              <main
                id="main-content"
                tabIndex={-1}
                className="w-full min-w-0 max-w-[92rem] flex-1 px-4 py-5 outline-none sm:px-6 md:py-6 xl:px-8 xl:py-7"
              >
                {children}
              </main>
            </div>
          </div>
        </NavPrefsProvider>
      </LeaveGuardProvider>
    </AuthGuard>
  );

  return (
    <>
      <AdminDocumentTitle title={[item?.label, detail].filter(Boolean).join(" · ")} />
      {content}
    </>
  );
}
