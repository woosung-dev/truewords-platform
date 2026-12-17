"use client";

// 받은 화면(/c/{id})의 주 버튼. 받은 카드가 이 기기 홈의 이번 주 장과 같으면 "훈독 열어 보기"(/)로,
// 아니면 "나도 이번 주 한 장 꺼내기"(/bookmark)로 보낸다. 홈 한 줄이 카드를 고르는 훅을 그대로 써서 판정하고,
// 판정 전·실패면 기본 버튼을 둔다(두 버튼 높이가 같아 자리가 밀리지 않는다). 열람이나 받은 사람은 기록하지 않는다.
import Link from "next/link";
import { useThemeHomeCard } from "../../jeongseong/use-theme";
import { pickedHomeCard, usePersonalCard, useTodayCard } from "../../personal/use-personal";

function PrimaryLink({ isSame }: { isSame: boolean }) {
  return (
    <Link className="btn btn-primary" href={isSame ? "/" : "/bookmark"}>
      {isSame ? "훈독 열어 보기" : "나도 이번 주 한 장 꺼내기"}
    </Link>
  );
}

/** 정성 기간 홈(ThemeBookmarkHome)과 같은 판정 */
function ThemePrimary({ cardId }: { cardId: string }) {
  const today = useTodayCard(true);
  const { card } = useThemeHomeCard(today.data?.card);
  return <PrimaryLink isSame={card?.id === cardId} />;
}

/** 기본 홈(PersonalBookmarkHome)과 같은 판정 — 답이 없어도 이번 주 고정한 장 */
function PersonalPrimary({ cardId }: { cardId: string }) {
  const today = useTodayCard(true);
  const card = pickedHomeCard(usePersonalCard(), today.data?.card);
  return <PrimaryLink isSame={card?.id === cardId} />;
}

export function ReceivePrimary({ cardId, isThemeHome }: { cardId: string; isThemeHome: boolean }) {
  return isThemeHome ? <ThemePrimary cardId={cardId} /> : <PersonalPrimary cardId={cardId} />;
}
