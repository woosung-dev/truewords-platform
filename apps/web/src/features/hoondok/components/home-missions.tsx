"use client";

import { BookOpenTextIcon } from "@phosphor-icons/react/dist/ssr/BookOpenText";
import { useSyncExternalStore } from "react";
import { MissionCard } from "@/components/hoondok";
import { useEffectiveToday } from "@/features/hoondok/jeongseong/use-effective-today";
import { useResumeCard } from "@/features/hoondok/library/use-resume";
import { parseGuestDraft, readGuestDraftRaw, subscribeGuestDraft } from "@/features/hoondok/meditate/guest-draft";
import { useNoticeSignal } from "@/features/hoondok/notice/notice-store";
import type { TodayResponse } from "@/features/hoondok/today";
import { MissionPeople } from "@/features/hoondok/together/components/mission-people";
import { TogetherLine } from "@/features/hoondok/together/components/together-line";
import { useKstDate } from "@/features/hoondok/use-kst-date";
import { useMissionCompletion, useSummary } from "@/features/hoondok/use-missions";
import { useCurrentUser } from "@/features/identity/use-current-user";

// 실천 카드 아이콘 — Phosphor duotone. 칸 색은 home.css 의 .mission__ic--glyph
const READ_ICON = <BookOpenTextIcon size={30} weight="duotone" aria-hidden="true" />;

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

// 홈 "오늘의 실천" — 이어 읽기. 기도하기는 홈에 두지 않는다(제품 결정). 네 단계 훈독은 위 주인공 판(meditate/components/home-hoondok.tsx)이 갖는다.
// summary(API-HD-004)·완료(API-HD-005)는 완료 표시와 하단 안내 신호에만 쓴다.
// 하늘의 별(home-sky.tsx HomeWeek)은 같은 summary 로 그린다.
export function HomeMissions({ today }: { today: TodayResponse }) {
  const effective = useEffectiveToday(today);
  const { user, isLoading } = useCurrentUser();
  const { data: summary } = useSummary(Boolean(user));
  const completion = useMissionCompletion("read", user, isLoading);
  const study = useMissionCompletion("study", user, isLoading);
  // 마지막으로 읽던 원문 구간. 기록이 없거나 불러오지 못하면 지금까지와 같은 서고 안내 카드다
  const resume = useResumeCard();
  // 비로그인 네 단계 훈독은 서버 기록이 없어 탭 임시본(마친 진행·오늘 날짜)으로 마침을 안다
  const draftRaw = useSyncExternalStore(subscribeGuestDraft, readGuestDraftRaw, () => null);
  const kstDate = useKstDate();
  const guestDraft = user ? null : parseGuestDraft(draftRaw);
  const isGuestDone = !user && Boolean(guestDraft?.progress.finished && guestDraft.open_date === kstDate);
  // 오늘 마친 신호 — 훈독(새김+기도) 마침이 기준이고, 예전 읽음 완료도 그대로 센다
  const isReadDone =
    completion.isDone || Boolean(summary?.today.read) || Boolean(summary?.today.meditate) || isGuestDone;
  // 홈에 있다는 신호 — 오늘 마친 뒤에만 하단 안내 자리가 설치 안내 또는 알림 제안을 띄운다(첫 방문에는 띄우지 않는다).
  useNoticeSignal({ placement: "home", isReadDone });
  // 오늘 편성이 아직 정해지지 않았다 — 위에 정성·빈 날 안내가 붙기 전이라 카드 자리만 잡는다
  const isUndecided = effective.status !== "available" && effective.isResolving;

  const studyCard = (
    <MissionCard
      kind="말씀 읽기 · 이어 읽기"
      title={resume.status === "ready" ? resume.title : "말씀 서고"}
      meta={resume.status === "ready" ? resume.meta : "공개된 원문을 읽고 읽음으로 기록해요"}
      art={READ_ICON}
      artClassName="mission__ic--glyph"
      extra={
        <>
          {/* 넓은 화면 "오늘 이어서" 줄에서만 제목·메타 대신 보인다(home.css C1b 판) */}
          {resume.status === "ready" && <span className="mission__line">{resume.line}</span>}
          <MissionPeople kind="study" />
        </>
      }
      href={resume.status === "ready" ? resume.href : "/library"}
      isPending={resume.status === "pending"}
      isDone={study.isDone || Boolean(summary?.today.study)}
    />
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
          {isUndecided ? <MissionSlot /> : studyCard}
        </div>
        {!isUndecided && <TogetherLine />}
      </div>
    </>
  );
}
