"use client";

// 홈 "오늘의 실천" 맨 위 네 단계 훈독 항목. 모양은 확정 시안(실천 카드 + 읽는 부엉이 + 네 칸 진행 막대)을 따른다.
// 오늘 공개분이 있을 때만 그린다 — 공개분 없음(쉬는 날)·네트워크 오류·불러오는 중에는 아무것도 없다.
// 진행은 로그인이면 /meditate 와 같은 서버 기록 캐시에서, 비로그인이면 이 탭의 임시본(sessionStorage)에서 읽는다.
import { FootprintsIcon } from "@phosphor-icons/react/dist/ssr/Footprints";
import { useMemo, useSyncExternalStore } from "react";
import { HoondokMascot, MissionCard } from "@/components/hoondok";
import { isHoondokMascotEnabled } from "@/features/hoondok/flag";
import { MissionPeople } from "@/features/hoondok/together/components/mission-people";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { isDraftFor, parseGuestDraft, readGuestDraftRaw, subscribeGuestDraft } from "../guest-draft";
import { freshProgress, type Progress, STEP_NUMBERS } from "../progress";
import { KNUM, rangeLabel, STEP_NAMES } from "../text";
import { useAiDailyToday } from "../use-ai-daily";
import { progressOf, useMeditateRecordQuery } from "../use-meditate-record";

// 부엉이가 꺼진 빌드에서는 예전 발자국 아이콘을 둔다
const FOOTPRINTS = <FootprintsIcon size={24} aria-hidden="true" />;

function progressMeta(progress: Progress, range: string) {
  if (progress.finished) {
    const count = progress.completed.length;
    return (
      <>
        <b>마쳤어요</b> · {count >= 4 ? "네 단계 모두" : `${KNUM[count]} 단계로 마침`}
      </>
    );
  }
  if (progress.at > 1) {
    return (
      <>
        <b>{progress.at - 1}단계까지 했어요</b> · {STEP_NAMES[progress.at]}부터 이어하기
      </>
    );
  }
  if (progress.at === 1) {
    return (
      <>
        <b>새김에서 멈췄어요</b> · 이어하기
      </>
    );
  }
  return `시작 전 · ${range}`;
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
                : !progress.finished && progress.at === s
                  ? "now"
                  : "todo"
          }
        />
      ))}
    </span>
  );
}

// 카드 오른쪽 아래 행동 표시. 마친 날에는 색이 바뀌고 "기록 보기"가 된다 — 누르면 /meditate 마침 화면(내 기록·훈독 나눔)이 열린다
function Cta({ progress }: { progress: Progress }) {
  const label = progress.finished ? "기록 보기" : progress.at > 0 ? "이어하기" : "시작하기";
  return (
    <span className="mission__cta" data-state={progress.finished ? "done" : undefined} aria-hidden="true">
      {label}
    </span>
  );
}

export function MeditateHomeItem() {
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
  // 공개분이 없는 날은 홈에 아무것도 두지 않는다 — 아직 매일 편성되지 않아 쉬는 날 카드가 거의 매일 뜬다
  if (!data) return null;
  return (
    <MissionCard
      className="mission--hd"
      kind="네 단계 훈독 · 약 7분"
      title={data.content.title}
      meta={progressMeta(progress, rangeLabel(data))}
      art={<HoondokMascot pose="reading" size={44} motion="none" fallback={FOOTPRINTS} />}
      artClassName={isHoondokMascotEnabled() ? "mission__ic--art mission__ic--walk" : undefined}
      extra={
        <>
          <Dots progress={progress} />
          <span className="mission__row">
            <MissionPeople kind="meditate" />
            <Cta progress={progress} />
          </span>
        </>
      }
      href="/meditate"
      isDone={progress.finished}
    />
  );
}
