"use client";

// SCR-PWA-022 홈 책갈피 자리의 대체 판. 카드가 없는 날(기능 꺼짐·오늘 카드 없음) 서고·검색으로 안내한다.
// 홈 책갈피는 이번 주 말씀 카드 한 줄(weekly/components/week-home)이 맡는다.
// 홈의 채운 버튼은 오늘의 훈독 판(SCR-PWA-043) 하나라 이 판의 두 버튼은 모두 채우지 않는다.
import { BooksIcon } from "@phosphor-icons/react/dist/ssr/Books";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/ssr/MagnifyingGlass";
import Link from "next/link";
import { useId } from "react";
import { HoondokMascot } from "@/components/hoondok";
import { SKY_OWL, useSkySlot } from "@/features/hoondok/components/home-sky";
import type { SkySlot } from "@/features/hoondok/sky";

/** 판 위에 앉은 부엉이 */
function BoardOwl({ serverSlot }: { serverSlot: SkySlot }) {
  const slot = useSkySlot(serverSlot);
  return (
    <span className="home-board__owl">
      <span className="home-board__owl-shadow" />
      <HoondokMascot pose={SKY_OWL[slot]} size={96} isLarge />
    </span>
  );
}

/** 카드가 없는 날(기능 꺼짐·오늘 카드 없음): 서고·검색으로 안내한다 */
export function HomeBoardFallback({ serverSlot }: { serverSlot: SkySlot }) {
  const kickId = useId();
  return (
    <section className="home-board" data-state="fallback" aria-labelledby={kickId}>
      <BoardOwl serverSlot={serverSlot} />
      <div className="home-board__core">
        <h2 className="home-board__kick" id={kickId}>
          말씀 서고
        </h2>
        <p className="home-board__title">말씀 서고에서 골라 읽어요</p>
        <p className="home-board__lede">읽고 싶은 말씀을 직접 골라 읽을 수 있어요.</p>
        <Link className="btn btn-ghost home-board__go home-board__go--2" href="/library">
          서고에서 고르기
          <span className="home-board__nub" aria-hidden="true">
            <BooksIcon size={20} />
          </span>
        </Link>
        <Link className="btn btn-ghost home-board__go home-board__go--2" href="/search">
          말씀 검색
          <span className="home-board__nub" aria-hidden="true">
            <MagnifyingGlassIcon size={18} />
          </span>
        </Link>
      </div>
    </section>
  );
}
