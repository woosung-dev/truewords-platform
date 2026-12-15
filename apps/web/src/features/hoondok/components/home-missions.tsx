"use client";

import { BookOpenTextIcon } from "@phosphor-icons/react/dist/ssr/BookOpenText";
import { HandsPrayingIcon } from "@phosphor-icons/react/dist/ssr/HandsPraying";
import { MissionCard } from "@/components/hoondok";
import { isHoondokJeongseongThemeEnabled } from "@/features/hoondok/flag";
import { useEffectiveToday } from "@/features/hoondok/jeongseong/use-effective-today";
import { useResumeCard } from "@/features/hoondok/library/use-resume";
import { MeditateHomeItem } from "@/features/hoondok/meditate/components/meditate-home-item";
import { useNoticeSignal } from "@/features/hoondok/notice/notice-store";
import type { TodayResponse } from "@/features/hoondok/today";
import { MissionPeople } from "@/features/hoondok/together/components/mission-people";
import { TogetherLine } from "@/features/hoondok/together/components/together-line";
import { useMissionCompletion, useSummary } from "@/features/hoondok/use-missions";
import { useCurrentUser } from "@/features/identity/use-current-user";

// 실천 카드 아이콘 — 네 단계 훈독(meditate-home-item)과 같은 Phosphor duotone 한 세트. 칸 색은 home.css 의 .mission__ic--glyph
const READ_ICON = <BookOpenTextIcon size={30} weight="duotone" aria-hidden="true" />;
const PRAY_ICON = <HandsPrayingIcon size={30} weight="duotone" aria-hidden="true" />;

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
      art={PRAY_ICON}
      artClassName="mission__ic--glyph"
      isDisabled
    />
  );
  const studyCard = (
    <MissionCard
      kind="말씀 읽기 · 이어 읽기"
      title={resume.status === "ready" ? resume.title : "말씀 서고"}
      meta={resume.status === "ready" ? resume.meta : "공개된 원문을 읽고 읽음으로 기록해요"}
      art={READ_ICON}
      artClassName="mission__ic--glyph"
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
          {!isUndecided && <TogetherLine />}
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
        {!isUndecided && <TogetherLine />}
      </div>
    </>
  );
}
