"use client";

// /bookmark 맞춤. 홈 카드와 같은 장을 받도록 고른 답이 있으면 맞춘 카드로 받기 화면을 연다.
// 받기 API(049)는 아무 active 카드나 받으므로 서버 변경이 없다. 고르기가 끝나기 전에는 받기 화면을 그리지 않는다 —
// 오늘 편성 카드로 먼저 열리면 그 카드를 받은 것으로 기록하고 모션이 두 번 돈다.
// 정성 빌드(방향 C)는 홈이 정성 주제로 고르므로 답이 없어도 홈과 같은 훅(useThemeHomeCard)으로 고른다.
import type { ReactNode } from "react";
import { useIsClient } from "@/lib/use-is-client";
import type { CardPublic } from "../../cards/api";
import { BookmarkScreen } from "../../cards/components/bookmark-screen";
import { isHoondokJeongseongThemeEnabled } from "../../flag";
import { useThemeHomeCard } from "../../jeongseong/use-theme";
import { hasAnswers } from "../storage";
import { usePersonalAnswers, usePersonalCard } from "../use-personal";

type Props = { todayCard: CardPublic | null; today: string; from?: string; empty: ReactNode };

/** 어느 장인지 정하기 전의 자리. 사진 카드(4:5)와 같은 비율의 정적 회색 자리만 둔다 */
function Waiting() {
  return (
    <section className="col" role="status" aria-busy="true" aria-label="오늘의 책갈피를 불러오는 중">
      <span className="skeleton bmk-skel" />
    </section>
  );
}

function Screen({ card, today, from, empty }: Omit<Props, "todayCard"> & { card: CardPublic | null }) {
  if (!card) return <>{empty}</>;
  // 날짜나 카드가 바뀌면 화면 상태를 새로 시작한다
  return <BookmarkScreen key={`${today}:${card.id}`} card={card} today={today} from={from} />;
}

function PickedScreen({ todayCard, ...rest }: Props) {
  const state = usePersonalCard();
  if (state.status === "loading") return <Waiting />;
  // 목록을 못 받으면 오늘 편성 카드로 받는다
  return <Screen card={state.status === "ready" ? state.card : todayCard} {...rest} />;
}

/** 정성 홈(ThemeBookmarkHome)과 같은 고르기. 정성 주제·답이 모두 없으면 그 훅이 오늘 편성 카드를 낸다 */
function ThemePickedScreen({ todayCard, ...rest }: Props) {
  const { card } = useThemeHomeCard(todayCard);
  if (card === undefined) return <Waiting />;
  return <Screen card={card} {...rest} />;
}

export function PersonalBookmarkScreen({ todayCard, ...rest }: Props) {
  // 서버·hydration 렌더에는 기기 저장소가 없다. 클라이언트에서 답을 읽은 뒤에만 어느 카드인지 정한다.
  const isClient = useIsClient();
  const { answers } = usePersonalAnswers();
  if (!isClient) return <Waiting />;
  if (isHoondokJeongseongThemeEnabled()) return <ThemePickedScreen todayCard={todayCard} {...rest} />;
  if (hasAnswers(answers)) return <PickedScreen todayCard={todayCard} {...rest} />;
  return <Screen card={todayCard} {...rest} />;
}
