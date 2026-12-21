"use client";

import { GearSixIcon } from "@phosphor-icons/react/dist/ssr/GearSix";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { onboardingHref } from "@/features/identity/gate";
import { useCurrentUser } from "@/features/identity/use-current-user";

type LinkProps = { className: string; inert?: boolean };

// 로그인 뒤 다시 열 수 있는 탭만 복원한다. 검색어·공유 매개변수·실행할 동작은 넘기지 않는다.
function useLoginHref() {
  const path = usePathname();
  const params = useSearchParams();
  if (path.startsWith("/bookmarks/collections/")) return onboardingHref("/bookmarks?filter=collections");
  if (path === "/bookmarks") {
    const filter = params.get("filter");
    if (filter === "shared" || filter === "collections") return onboardingHref(`/bookmarks?filter=${filter}`);
  }
  if (path === "/notifications" && params.get("tab") === "notices") return onboardingHref("/notifications?tab=notices");
  if (path === "/ask" && params.get("tab") === "mine") return onboardingHref("/ask?tab=mine");
  return onboardingHref(path);
}

export function NavigationLoginLink({ children, ...props }: LinkProps & { children: ReactNode; onClick?: () => void }) {
  const href = useLoginHref();
  return (
    <Link {...props} href={href}>
      {children}
    </Link>
  );
}

export function HeaderAccount({ className, inert }: LinkProps) {
  const { user, isLoading, isError, refetch } = useCurrentUser();
  const isSettings = usePathname() === "/settings";
  // 설정 첫 행 자체가 로그인 링크다. 설정 안에서 같은 동작을 두 번 내놓지 않는다.
  if (user || isSettings) {
    return (
      <Link className={className} inert={inert} href="/settings" aria-current={isSettings ? "page" : undefined}>
        <GearSixIcon size={20} aria-hidden="true" />
        설정
      </Link>
    );
  }
  if (isLoading) return <span className={`${className} account-pending`} aria-hidden="true" />;
  if (isError) {
    return (
      <button
        className={className}
        inert={inert}
        type="button"
        aria-label="계정 상태 다시 확인"
        onClick={() => void refetch()}
      >
        다시 확인
      </button>
    );
  }
  return (
    <NavigationLoginLink className={`${className} account-login`} inert={inert}>
      로그인
    </NavigationLoginLink>
  );
}
