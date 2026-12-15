"use client";

// 관심사와 마음 진입. 답은 로그인이면 계정, 아니면 이 기기에 두므로 로그인과 상관없이 보인다.
// 바꾸는 곳은 설정 "나에게 맞추기" 한 줄이고, 아직 고르지 않았으면 나의 정원 맨 아래에 한 줄로 알린다.
// 책갈피 플래그가 꺼지면 맞춘 카드가 없으므로 그리지 않는다.
import { ChevronRight, Sprout } from "lucide-react";
import Link from "next/link";
import { useSyncExternalStore } from "react";
import { isHoondokCardsEnabled } from "../../flag";
import { interestLabel, moodLabel } from "../options";
import { usePersonalAnswers } from "../use-personal";
import { INTERESTS_PATH } from "./home-bookmark";

/** "가정과 부부 외 1개" — 고른 이름 첫 개와 나머지 개수. */
function answersSummary(names: string[]): string {
  if (names.length === 0) return "아직 고르지 않았어요";
  return names.length === 1 ? names[0] : `${names[0]} 외 ${names.length - 1}개`;
}

function useAnswerNames(): string[] {
  const { answers } = usePersonalAnswers();
  return [...answers.interests.map(interestLabel), ...answers.moods.map(moodLabel)].filter((name): name is string =>
    Boolean(name),
  );
}

/** 설정 "나에게 맞추기" 묶음의 한 줄. 묶음 제목·플래그 판단은 설정 화면이 한다. */
export function PersonalSettingsRow() {
  const names = useAnswerNames();
  return (
    <Link className="ra-row" href={INTERESTS_PATH}>
      <span className="ra-chip" aria-hidden="true">
        <Sprout size={20} />
      </span>
      <span className="ra-row__bd">
        <b className="ra-row__t">관심사와 마음</b>
        <span className="ra-row__d">{answersSummary(names)}</span>
      </span>
      <span className="ra-go" aria-hidden="true">
        <ChevronRight size={20} />
      </span>
    </Link>
  );
}

const subscribeNever = () => () => {};

/** 나의 정원 맨 아래 한 줄 — 아직 고르지 않았을 때만. 브라우저 저장소를 읽기 전(서버·hydration 첫 렌더)에는 그리지 않아 깜빡이지 않는다. */
export function PersonalUnsetNote() {
  const names = useAnswerNames();
  const isClient = useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false,
  );
  if (!isHoondokCardsEnabled() || !isClient || names.length > 0) return null;
  return (
    <Link className="card fm-entry fm-entry--note" href="/settings">
      <span className="fm-entry__bd">
        <b>관심사와 마음을 아직 고르지 않았어요</b>
        <span>설정에서 고를 수 있어요</span>
      </span>
      <ChevronRight size={20} aria-hidden="true" />
    </Link>
  );
}
