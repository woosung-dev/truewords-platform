"use client";

// 나의 정원 "나에게 맞추기" — 관심사와 마음 바꾸기 진입. 값은 계정에 있으므로(API-HD-093) 비로그인은 로그인 안내 줄을 보이고
// 로그인 뒤 관심사 화면으로 돌아온다. 계정 확인 전에는 그리지 않는다. 책갈피 플래그가 꺼지면 맞춘 카드가 없으므로 그리지 않는다.
import { ChevronRight, Sprout } from "lucide-react";
import Link from "next/link";
import { onboardingHref } from "@/features/identity/gate";
import { isHoondokCardsEnabled } from "../../flag";
import { interestLabel, moodLabel } from "../options";
import { usePersonalAnswers } from "../use-personal";
import { INTERESTS_PATH } from "./home-bookmark";

/** "가정과 부부 외 1개" — 고른 이름 첫 개와 나머지 개수. */
function answersSummary(names: string[]): string {
  if (names.length === 0) return "아직 고르지 않았어요";
  return names.length === 1 ? names[0] : `${names[0]} 외 ${names.length - 1}개`;
}

export function PersonalGardenEntry() {
  const { answers, isLoggedIn, isLoading } = usePersonalAnswers();
  if (!isHoondokCardsEnabled() || isLoading) return null;
  const names = [...answers.interests.map(interestLabel), ...answers.moods.map(moodLabel)].filter(
    (name): name is string => Boolean(name),
  );
  return (
    <div className="sect">
      <div className="sect__head">
        <h2 className="sect__title">나에게 맞추기</h2>
      </div>
      <div className="card ps-list">
        <Link className="ps-list__row" href={isLoggedIn ? INTERESTS_PATH : onboardingHref(INTERESTS_PATH)}>
          <Sprout size={22} aria-hidden="true" />
          <span className="fm-entry__bd">
            <b>관심사와 마음</b>
            <span>{isLoggedIn ? answersSummary(names) : "로그인하면 고를 수 있어요"}</span>
          </span>
          <ChevronRight size={20} aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}
