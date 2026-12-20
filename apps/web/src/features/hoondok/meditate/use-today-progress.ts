"use client";

import { useMemo, useSyncExternalStore } from "react";
import { useCurrentUser } from "@/features/identity/use-current-user";
import type { AiDailyToday } from "./api";
import {
  canHandOff,
  hasKeepIntent,
  isDraftFor,
  parseGuestDraft,
  readGuestDraftRaw,
  subscribeGuestDraft,
} from "./guest-draft";
import { freshProgress, type Progress } from "./progress";
import { progressOf, useMeditateRecordQuery } from "./use-meditate-record";

/** 오늘 편성 글의 네 단계 진행. 로그인이면 /meditate 와 같은 서버 기록 캐시, 비로그인이면 이 탭의 임시본(sessionStorage)에서 읽는다.
 *  홈 "오늘의 훈독" 판과 서고 오늘 훈독 칸이 같은 값을 본다. 글이 없으면 시작 전이다. */
export function useTodaySession(data: AiDailyToday | null | undefined) {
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
  const draft = user ? parseGuestDraft(draftRaw) : null;
  const canRecover = Boolean(
    user &&
      data &&
      record.isSuccess &&
      !record.data.record &&
      canHandOff(draft, data) &&
      draft.progress.finished &&
      !hasKeepIntent(),
  );
  return { progress, canRecover };
}
export function useTodayProgress(data: AiDailyToday | null | undefined): Progress {
  return useTodaySession(data).progress;
}
