"use client";

// 홈 "이번 주 책갈피" 한 줄 (기본값 10, DEC-PWA-035). 한 주 동안 같은 장(useWeeklyCard)이고, 줄은 /bookmark 로 간다.
// 답은 브라우저 저장소(계정 캐시·기기 값)에서 읽어 서버·hydration 렌더에서는 어느 장인지 모른다. 그동안은 같은 높이의
// 자리(스켈레톤)만 그린다 — 오늘의 카드를 먼저 보였다가 다른 장으로 바꾸면 뽑기처럼 보이기 때문이다.
import type { SkySlot } from "@/features/hoondok/sky";
import { useIsClient } from "@/lib/use-is-client";
import type { CardPublic } from "../../cards/api";
import { HomeBoardFallback } from "../../cards/components/home-board";
import { WeekLineSkeleton, WeeklyBookmarkHome } from "../../weekly/components/week-home";
import { pickedHomeCard, usePersonalCard } from "../use-personal";

export const INTERESTS_PATH = "/garden/interests";

function PickedHomeLine({ todayCard, serverSlot }: { todayCard: CardPublic | null; serverSlot: SkySlot }) {
  const state = usePersonalCard();
  const card = pickedHomeCard(state, todayCard);
  if (card === undefined) return <WeekLineSkeleton />;
  if (!card) return <HomeBoardFallback serverSlot={serverSlot} />;
  return <WeeklyBookmarkHome card={card} />;
}

export function PersonalBookmarkHome({ todayCard, serverSlot }: { todayCard: CardPublic | null; serverSlot: SkySlot }) {
  const isClient = useIsClient();
  if (!isClient) return <WeekLineSkeleton />;
  return <PickedHomeLine todayCard={todayCard} serverSlot={serverSlot} />;
}
