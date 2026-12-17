"use client";

// 홈의 주인공 "오늘의 훈독" 판 (SCR-PWA-043). 말씀은 AI 훈독 편성(GET /hoondok/ai-daily/today, use-ai-daily.ts 공유 캐시)에서 온다.
// 오늘 공개분이 있을 때만 그린다 — 공개분 없음(쉬는 날)·네트워크 오류·불러오는 중에는 아무것도 없다.
// 진행은 로그인이면 /meditate 와 같은 서버 기록 캐시에서, 비로그인이면 이 탭의 임시본(sessionStorage)에서 읽는다.
// 진행 중에는 네 칸 막대를 두고, 마친 뒤(progress.finished — /meditate 마침 화면과 같은 기준이고, 마치기는 새김+기도를 해야 된다)에는 막대 대신 "✓ 새김·기도" 칩만 둔다.
// 버튼은 하나다: 시작·이어 하기는 채운 버튼, 마친 뒤 "오늘 기록 보기"는 테두리 버튼이라 마친 판에는 채운 버튼이 없다.
import { CheckIcon } from "@phosphor-icons/react/dist/ssr/Check";
import Link from "next/link";
import { useMemo, useSyncExternalStore } from "react";
import { MissionPeople } from "@/features/hoondok/together/components/mission-people";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { isDraftFor, parseGuestDraft, readGuestDraftRaw, subscribeGuestDraft } from "../guest-draft";
import { pastDayHref } from "../past";
import { freshProgress, type Progress, STEP_NUMBERS } from "../progress";
import { rangeLabel, STEP_NAMES } from "../text";
import { useAiDailyToday } from "../use-ai-daily";
import { progressOf, useMeditateRecordQuery } from "../use-meditate-record";

const MEDITATE_HREF = "/meditate";

export type HomeHoondokState = "start" | "doing" | "done";

export function homeHoondokState(progress: Progress): HomeHoondokState {
  if (progress.finished) return "done";
  return progress.at > 0 ? "doing" : "start";
}

function Dots({ progress }: { progress: Progress }) {
  return (
    <span className="mission__dots" aria-hidden="true">
      {STEP_NUMBERS.map((s) => (
        <span
          key={s}
          data-s={
            progress.skipped.includes(s)
              ? "skip"
              : progress.completed.includes(s)
                ? "done"
                : progress.at === s
                  ? "now"
                  : "todo"
          }
        />
      ))}
    </span>
  );
}

function metaOf(progress: Progress, range: string): string {
  if (progress.at > 1) return `${STEP_NAMES[progress.at]}부터 이어 해요 · ${range}`;
  if (progress.at === 1) return `새김에서 멈췄어요 · ${range}`;
  return `네 단계 약 7분 · ${range}`;
}

export function HomeHoondok() {
  const today = useAiDailyToday();
  const data = today.data;
  const { user } = useCurrentUser();
  const record = useMeditateRecordQuery(user);
  // 서버 스냅샷은 null 이라 서버 렌더와 첫 렌더가 같다
  const draftRaw = useSyncExternalStore(subscribeGuestDraft, readGuestDraftRaw, () => null);
  const progress = useMemo(() => {
    if (!data) return freshProgress();
    if (user) return progressOf(record.data?.record, data.id);
    const draft = parseGuestDraft(draftRaw);
    return isDraftFor(draft, data) ? draft.progress : freshProgress();
  }, [data, draftRaw, record.data, user]);
  if (!data) return null;
  const state = homeHoondokState(progress);
  const range = rangeLabel(data);
  return (
    <section className="card hd-home" data-state={state} aria-labelledby="hd-home-title">
      <p className="hd-home__kind">오늘의 훈독</p>
      <h2 className="hd-home__title" id="hd-home-title">
        {data.content.title}
      </h2>
      {state === "done" ? (
        <>
          <p className="hd-home__meta">오늘 훈독을 마쳤어요 · {range}</p>
          <span className="hd-home__chip">
            <CheckIcon size={16} weight="bold" aria-hidden="true" />
            새김·기도
          </span>
        </>
      ) : (
        <>
          <p className="hd-home__meta">{metaOf(progress, range)}</p>
          <Dots progress={progress} />
        </>
      )}
      <div className="hd-home__row">
        <MissionPeople kind="meditate" />
        {state === "done" ? (
          // 로그인이면 오늘 기록(지난 훈독 하루 보기), 비로그인이면 이 탭의 마침 화면
          <Link className="btn btn-line hd-home__go" href={user ? pastDayHref(data.open_date) : MEDITATE_HREF}>
            오늘 기록 보기
          </Link>
        ) : (
          <Link className="btn btn-primary hd-home__go" href={MEDITATE_HREF}>
            {state === "doing" ? "이어 하기" : "훈독 시작하기"}
          </Link>
        )}
      </div>
    </section>
  );
}
