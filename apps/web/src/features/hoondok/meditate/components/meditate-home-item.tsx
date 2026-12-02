"use client";

// 홈 "오늘의 실천" 맨 위 네 단계 훈독 항목. 오늘 공개분이 있을 때만 그린다 — 공개분 없음(쉬는 날)·네트워크 오류·불러오는 중에는 아무것도 없다.
// 진행 문구는 이 기기 저장소에서 읽는다(서버 기록 없음).
import { FootprintsIcon } from "@phosphor-icons/react/dist/ssr/Footprints";
import { useMemo, useSyncExternalStore } from "react";
import { MissionCard } from "@/components/hoondok";
import { type Progress, parseProgress, readProgressRaw, subscribeProgress } from "../progress";
import { KNUM, rangeLabel, STEP_NAMES } from "../text";
import { useAiDailyToday } from "../use-ai-daily";

function progressMeta(progress: Progress, range: string): string {
  if (progress.finished) {
    const count = progress.completed.length;
    return count >= 4 ? "마쳤어요 · 네 단계 모두" : `마쳤어요 · ${KNUM[count]} 단계로 마침`;
  }
  if (progress.at > 1) return `${progress.at - 1}단계까지 했어요 · ${STEP_NAMES[progress.at]}부터 이어하기`;
  if (progress.at === 1) return "새김에서 멈췄어요 · 이어하기";
  return `시작 전 · ${range}`;
}

export function MeditateHomeItem() {
  const { data } = useAiDailyToday();
  const contentId = data?.id ?? null;
  const raw = useSyncExternalStore(
    subscribeProgress,
    () => (contentId ? readProgressRaw(contentId) : null),
    () => null,
  );
  const progress = useMemo(() => parseProgress(raw), [raw]);
  if (!data) return null;
  return (
    <MissionCard
      kind="네 단계 훈독 · 약 7분"
      title={data.content.title}
      meta={progressMeta(progress, rangeLabel(data))}
      icon={FootprintsIcon}
      href="/meditate"
      isDone={progress.finished}
    />
  );
}
