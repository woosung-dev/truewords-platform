"use client";

import { Sprout } from "lucide-react";
import Link from "next/link";
import type { RefObject } from "react";
import { HoondokMascot } from "@/components/hoondok";
import { onboardingHref } from "@/features/identity/gate";

const GUEST_NOTICE = {
  loggedOut: { title: "로그아웃했어요", body: "다시 로그인하면 기록과 정성을 이어서 볼 수 있어요." },
} as const;

// 로그인 전(또는 방금 로그아웃한) 설정 화면 맨 위 카드. 이 화면의 유일한 주 버튼이다.
export function GuestHero({
  notice,
  titleRef,
}: {
  notice: keyof typeof GUEST_NOTICE | null;
  titleRef: RefObject<HTMLHeadingElement | null>;
}) {
  const message = notice ? GUEST_NOTICE[notice] : null;
  return (
    <div className="ac-shell ra-rec">
      <section className="ac-core ra-guest">
        <HoondokMascot
          pose="welcome"
          size={88}
          fallback={
            <span className="ra-guest__ic" aria-hidden="true">
              <Sprout size={28} />
            </span>
          }
        />
        <h2 className="ra-guest__t" ref={titleRef} tabIndex={-1}>
          {message ? message.title : "로그인하면 훈독 기록이 이어져요"}
        </h2>
        <p className="ra-guest__b">{message ? message.body : "어느 기기에서나 같은 기록을 볼 수 있어요."}</p>
        {!message && (
          <ul className="ra-guest__keep">
            <li>누적일</li>
            <li>훈독하기 알림</li>
          </ul>
        )}
        <Link className="btn btn-primary ac-chunky" href={onboardingHref("/settings")}>
          시작하기
        </Link>
      </section>
    </div>
  );
}
