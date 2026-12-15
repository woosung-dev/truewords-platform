"use client";

// 탭 화면 머리의 작은 하늘 (AI 질문 · 말씀 · 네 단계 훈독 표지). 홈 "오늘의 하늘"과 같은 시간대 그림을 낮게 쓴다.
// 한 줄 제목 · 한 줄 안내와 부엉이만 얹는다. 화면 이름(h1)은 앱바가 갖고 있어 여기 글자는 문단이다.
import type { ReactNode, RefObject } from "react";
import { HoondokMascot, type MascotPose, SkyBackdrop } from "@/components/hoondok";
import type { SkySlot } from "@/features/hoondok/sky";
import { useSkySlot } from "./home-sky";

export function PageSky({
  serverSlot,
  title,
  titleRef,
  sub,
  pose,
  className,
  children,
}: {
  serverSlot: SkySlot;
  title: ReactNode;
  /** 화면이 바뀔 때 포커스를 받는 제목이면 준다 — 그때는 h2 로 그린다 */
  titleRef?: RefObject<HTMLHeadingElement | null>;
  sub?: ReactNode;
  pose: MascotPose;
  className?: string;
  /** 하늘 위에 얹는 조작(닫기 등) */
  children?: ReactNode;
}) {
  const slot = useSkySlot(serverSlot);
  return (
    <div className={className ? `sky pagesky ${className}` : "sky pagesky"} data-sky={slot}>
      <SkyBackdrop>
        <svg aria-hidden="true" className="pagesky__horizon" viewBox="0 0 1280 60" preserveAspectRatio="none">
          <path className="sky__far" d="M0 30 C 200 6 420 12 640 28 S 1060 44 1280 16 L1280 60 L0 60Z" />
          <path className="sky__near" d="M0 44 C 260 24 520 30 760 44 S 1120 56 1280 38 L1280 60 L0 60Z" />
        </svg>
      </SkyBackdrop>
      {children}
      <div className="pagesky__in">
        <div className="pagesky__tx">
          {titleRef ? (
            <h2 className="pagesky__t" tabIndex={-1} ref={titleRef}>
              {title}
            </h2>
          ) : (
            <p className="pagesky__t">{title}</p>
          )}
          {sub && <p className="pagesky__s">{sub}</p>}
        </div>
        <span className="pagesky__owl" aria-hidden="true">
          <HoondokMascot pose={pose} size={96} motion="none" isLarge />
        </span>
      </div>
    </div>
  );
}
