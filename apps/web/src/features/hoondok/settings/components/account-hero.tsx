"use client";

import { ChevronRight, UserRound } from "lucide-react";
import Link from "next/link";
import type { RefObject } from "react";
import { onboardingHref } from "@/features/identity/gate";

const GUEST_NOTICE = {
  loggedOut: { title: "로그아웃했어요", body: "다시 로그인하면 기록과 정성을 이어서 볼 수 있어요." },
} as const;

// 로그인 전후에 같은 위치에서 계정으로 들어간다. 로그아웃하면 결과 제목으로 초점을 돌린다.
export function GuestHero({
  notice,
  titleRef,
}: {
  notice: keyof typeof GUEST_NOTICE | null;
  titleRef: RefObject<HTMLHeadingElement | null>;
}) {
  const message = notice ? GUEST_NOTICE[notice] : null;
  return (
    <section className="ra-profile ra-guest">
      <span className="ra-profile__initial" aria-hidden="true">
        <UserRound size={23} />
      </span>
      <div className="ra-profile__user">
        <h2 ref={titleRef} tabIndex={-1}>
          {message ? message.title : "로그인하면 훈독 기록이 이어져요"}
        </h2>
        {message && <p>{message.body}</p>}
      </div>
      <Link className="ra-profile__action" href={onboardingHref("/settings")}>
        시작하기 <ChevronRight size={18} aria-hidden="true" />
      </Link>
    </section>
  );
}
