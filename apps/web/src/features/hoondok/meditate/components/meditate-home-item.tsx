"use client";

// 홈 "오늘의 실천" 맨 위 네 단계 훈독 항목. 모양은 확정 시안(실천 카드 + 읽는 부엉이 + 네 칸 진행 막대)을 따른다.
// 오늘 공개분이 없으면(서버 null) 쉬는 날 카드를 그린다. 네트워크 오류·불러오는 중에는 아무것도 없다.
// 진행은 이 기기 저장소에서 읽는다(서버 기록 없음).
import { FootprintsIcon } from "@phosphor-icons/react/dist/ssr/Footprints";
import { useMemo, useSyncExternalStore } from "react";
import { HoondokMascot, MissionCard } from "@/components/hoondok";
import { type Progress, parseProgress, readProgressRaw, STEP_NUMBERS, subscribeProgress } from "../progress";
import { KNUM, rangeLabel, STEP_NAMES } from "../text";
import { useAiDailyToday } from "../use-ai-daily";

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

export function MeditateHomeItem() {
  const today = useAiDailyToday();
  const data = today.data;
  const contentId = data?.id ?? null;
  const raw = useSyncExternalStore(
    subscribeProgress,
    () => (contentId ? readProgressRaw(contentId) : null),
    () => null,
  );
  const progress = useMemo(() => parseProgress(raw), [raw]);
  if (today.isPending || today.isError) return null;
  if (!data) {
    // 쉬는 날: 다음 공개일은 서버가 알려 주지 않아 날짜 없이 말한다([가정])
    return (
      <MissionCard
        className="mission--hd"
        kind="네 단계 훈독 · 쉬는 날"
        title="오늘은 쉬어 가요"
        meta="새 말씀이 열리는 날 다시 찾아와요"
        art={<HoondokMascot pose="rest" size={44} motion="none" fallback={FOOTPRINTS} />}
        isDisabled
        disabledNote={null}
      />
    );
  }
  return (
    <MissionCard
      className="mission--hd"
      kind="네 단계 훈독 · 약 7분"
      title={data.content.title}
      meta={progressMeta(progress, rangeLabel(data))}
      art={<HoondokMascot pose="reading" size={44} motion="none" fallback={FOOTPRINTS} />}
      extra={<Dots progress={progress} />}
      href="/meditate"
      isDone={progress.finished}
    />
  );
}
