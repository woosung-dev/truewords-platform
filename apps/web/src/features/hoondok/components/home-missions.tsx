"use client";

import { useSyncExternalStore } from "react";
import { MissionCard } from "@/components/hoondok";
import { isHoondokJeongseongThemeEnabled } from "@/features/hoondok/flag";
import { useEffectiveToday } from "@/features/hoondok/jeongseong/use-effective-today";
import { useResumeCard } from "@/features/hoondok/library/use-resume";
import { MeditateHomeItem } from "@/features/hoondok/meditate/components/meditate-home-item";
import { useNoticeSignal } from "@/features/hoondok/notice/notice-store";
import { useHeroReadButton } from "@/features/hoondok/path/components/path-home-slot";
import { readPending, subscribePending } from "@/features/hoondok/pending";
import type { TodayResponse } from "@/features/hoondok/today";
import { MissionPeople } from "@/features/hoondok/together/components/mission-people";
import { TogetherCard, type TogetherReadState } from "@/features/hoondok/together/components/together-card";
import { useKstDate } from "@/features/hoondok/use-kst-date";
import { useMissionCompletion, useSummary } from "@/features/hoondok/use-missions";
import { useCurrentUser } from "@/features/identity/use-current-user";

// 실천 카드의 그림 아이콘 — 펼친 책(말씀 읽기)과 촛불(기도하기). 색은 home.css 의 .a-* 가 준다
const READ_ART = (
  <svg viewBox="0 0 56 56" aria-hidden="true">
    <path className="a-page" d="M8 17c7-3 14-3 20 1v26c-6-4-13-4-20-1Z" />
    <path className="a-page" d="M48 17c-7-3-14-3-20 1v26c6-4 13-4 20-1Z" />
    <path
      className="a-line"
      d="M12.5 23c4-1.4 8-1.4 11.5.4M12.5 28.5c4-1.4 8-1.4 11.5.4M12.5 34c4-1.4 8-1.4 11.5.4M32 23.4c3.5-1.8 7.5-1.8 11.5-.4M32 28.9c3.5-1.8 7.5-1.8 11.5-.4"
    />
    <path className="a-ribbon" d="M35 15h6v19l-3-2.6-3 2.6Z" />
  </svg>
);
const PRAY_ART = (
  <svg viewBox="0 0 56 56" aria-hidden="true">
    <circle className="a-halo" cx="28" cy="19" r="13" />
    <path className="a-flame" d="M28 9c4.5 5 6 8 6 11a6 6 0 0 1-12 0c0-3 1.5-6 6-11Z" />
    <rect className="a-candle" x="22" y="27" width="12" height="19" rx="2" />
    <path className="a-dish" d="M14 46h28a3 3 0 0 1-3 3H17a3 3 0 0 1-3-3Z" />
  </svg>
);

/** 오늘 편성이 정해지기 전 실천 카드 자리. 불러오는 중 카드 높이만 지킨다 */
function MissionSlot() {
  return (
    <div className="mission" data-pending="" aria-hidden="true">
      <span className="mission__ic" />
      <span className="mission__bd">
        <span className="mission__kind">
          <span className="mission__skel" />
        </span>
        <span className="mission__title">
          <span className="mission__skel" />
        </span>
        <span className="mission__meta">
          <span className="mission__skel" />
        </span>
      </span>
    </div>
  );
}

// 홈 "오늘의 실천" — 이어 읽기 · 기도하기(준비 중). 위 주인공 판은 "오늘의 책갈피"(cards/components/home-board.tsx)이고,
// 오늘 읽을 말씀 전문은 훈독 탭(/read)이 갖는다. summary(API-HD-004)·완료(API-HD-005)는 완료 표시와 하단 안내 신호에만 쓴다.
// "이번 주" 는 하늘 안 별자리(home-sky.tsx HomeWeek)가 같은 summary 로 그린다.
export function HomeMissions({ today }: { today: TodayResponse }) {
  const effective = useEffectiveToday(today);
  const { user, isLoading } = useCurrentUser();
  const { data: summary } = useSummary(Boolean(user));
  const completion = useMissionCompletion("read", user, isLoading);
  const study = useMissionCompletion("study", user, isLoading);
  // 네 단계 마침은 /meditate 가 기록한다. 로그인 뒤 홈으로 왔어도 이 기기의 오늘 마침을 소급하도록 훅만 붙인다.
  useMissionCompletion("meditate", user, isLoading);
  // 마지막으로 읽던 원문 구간. 기록이 없거나 불러오지 못하면 지금까지와 같은 서고 안내 카드다
  const resume = useResumeCard();
  const isReadDone = completion.isDone || Boolean(summary?.today.read);
  // 홈에 있다는 신호 — 하단 안내 자리가 설치 안내 또는 알림 제안(첫 방문·오늘 마친 뒤)을 띄운다.
  useNoticeSignal({ placement: "home", isReadDone });
  // 오늘 편성이 아직 정해지지 않았다 — 위에 정성·빈 날 안내가 붙기 전이라 카드 자리만 잡는다
  const isUndecided = effective.status !== "available" && effective.isResolving;

  const prayCard = (
    <MissionCard
      kind="기도하기 · 1분"
      title="오늘의 기도 제목"
      meta="가족 기도 제목은 다음 단계에서"
      art={PRAY_ART}
      artClassName="mission__ic--art mission__ic--pray"
      isDisabled
    />
  );
  const studyCard = (
    <MissionCard
      kind="말씀 읽기 · 이어 읽기"
      title={resume.status === "ready" ? resume.title : "말씀 서고"}
      meta={resume.status === "ready" ? resume.meta : "공개된 원문을 읽고 읽음으로 기록해요"}
      art={READ_ART}
      artClassName="mission__ic--art mission__ic--read"
      extra={<MissionPeople kind="study" />}
      href={resume.status === "ready" ? resume.href : "/library"}
      isPending={resume.status === "pending"}
      isDone={study.isDone || Boolean(summary?.today.study)}
    />
  );

  // 방향 C: 제목은 지금 홈과 같은 "오늘의 실천 · 내 속도로"를 그대로 둔다. 네 단계 훈독과 이어 읽기만 두고 기도하기(준비 중)는 뺀다
  if (isHoondokJeongseongThemeEnabled())
    return (
      <>
        {effective.reason && (
          <p className="notice" role="status">
            {effective.reason}
          </p>
        )}
        <div className="sect">
          <div className="sect__head">
            <h2 className="sect__title">오늘의 실천</h2>
            {!isUndecided && <span className="sect__meta">내 속도로</span>}
          </div>
          <div className="missions" aria-busy={isUndecided || undefined}>
            {isUndecided ? (
              <>
                <MissionSlot />
                <MissionSlot />
              </>
            ) : (
              <>
                <MeditateHomeItem />
                {studyCard}
              </>
            )}
          </div>
        </div>
      </>
    );

  return (
    <>
      {effective.reason && (
        <p className="notice" role="status">
          {effective.reason}
        </p>
      )}
      <div className="sect">
        <div className="sect__head">
          <h2 className="sect__title">오늘의 실천</h2>
          {!isUndecided && <span className="sect__meta">내 속도로</span>}
        </div>
        <div className="missions" aria-busy={isUndecided || undefined}>
          {isUndecided ? (
            <>
              <MissionSlot />
              <MissionSlot />
            </>
          ) : (
            <>
              <MeditateHomeItem />
              {studyCard}
              {prayCard}
            </>
          )}
        </div>
      </div>
    </>
  );
}

/**
 * 홈 "함께 읽는 사람들" 익명 카드. 편성 없는 날에는 오늘 읽을 말씀이 없어 그리지 않는다(C3).
 * 내 오늘 훈독 여부는 "오늘의 실천"(HomeMissions)과 같은 판정(요약 today.read + 이 기기 완료 키)이다.
 * 완료 훅(useMissionCompletion)을 또 부르면 로그인 소급 POST 가 하나 더 생기므로 여기서는 읽기만 한다.
 * 7일 정성 중이면 오늘 읽을 것은 정성 장이라 버튼을 그리지 않는다.
 */
export function HomeTogether({ today }: { today: TodayResponse }) {
  const { reading, isResolving, isEmptyDay } = useEffectiveToday(today);
  const { user, isLoading } = useCurrentUser();
  const summary = useSummary(Boolean(user));
  const date = useKstDate();
  const isLocalDone = useSyncExternalStore(
    subscribePending,
    () => readPending("read", date, user?.id) || (Boolean(user) && readPending("read", date)),
    () => false,
  );
  const heroButton = useHeroReadButton();
  // 확인 중인데 말씀이 아직 없으면 기다린다 — 빈 날에 카드가 떴다 사라지거나 숫자를 부르지 않게
  if (isEmptyDay || (!reading && isResolving)) return null;

  const isServerDone = Boolean(user) && Boolean(summary.data?.today.read);
  const isDoneKnown = !isLoading && (!user || summary.data !== undefined || summary.isError || isLocalDone);
  const readState: TogetherReadState = !isDoneKnown
    ? "unknown"
    : isServerDone
      ? "done"
      : isLocalDone
        ? "done-local"
        : "todo";
  return <TogetherCard readState={readState} readHref={heroButton === "show" ? "/read" : null} />;
}
