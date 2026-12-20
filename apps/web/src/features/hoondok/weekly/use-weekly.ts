"use client";

// 이번 주 말씀 카드 조회·꽂기·지난 주들 (API-HD-134·136·137)과 오늘 엮인 줄.
// 카드를 고르는 일은 기기가 하고(personal/use-personal.ts useWeeklyCard) 서버는 넣고 꽂기만 한다.
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useSyncExternalStore } from "react";
import { isDraftFor, parseGuestDraft, readGuestDraftRaw, subscribeGuestDraft } from "../meditate/guest-draft";
import { markedTexts } from "../meditate/marks";
import { parseVerses } from "../meditate/text";
import { useAiDailyToday } from "../meditate/use-ai-daily";
import { weeklyBookmarkKey, weeklyHistoryKey } from "../query-keys";
import { type WeeklyBookmarkResponse, weeklyAPI } from "./api";

/** 이번 주 말씀 카드(134). 로그인한 사용자만 부른다(userId 가 null 이면 꺼 둔다) */
export function useWeeklyBookmark(userId: string | null, today: string) {
  return useQuery({
    queryKey: weeklyBookmarkKey(userId, today),
    queryFn: weeklyAPI.get,
    enabled: Boolean(userId),
    // 실패하면 기다리지 않고 기기 고정으로 이어 간다(useWeeklyCard)
    retry: false,
    // 실패한 조회를 새 구독(홈 한 줄 등)이 붙을 때마다 다시 부르면 그동안 "불러오는 중"으로 돌아가 위아래가 번갈아 마운트된다
    retryOnMount: false,
    staleTime: 60_000,
  });
}

/** 지난주 책갈피를 정원에 꽂는다(136). 성공하면 이번 주 캐시를 응답으로 바꾸고 지난 주들을 다시 읽는다 */
export function usePinLastWeek(userId: string | null, today: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: weeklyAPI.pin,
    onSuccess: (data: WeeklyBookmarkResponse) => {
      queryClient.setQueryData(weeklyBookmarkKey(userId, today), data);
      void queryClient.invalidateQueries({ queryKey: weeklyHistoryKey(userId) });
    },
  });
}

/** 정원 "지난 주들"(137). 커서는 next_before */
export function useWeeklyHistory(userId: string | null) {
  return useInfiniteQuery({
    queryKey: weeklyHistoryKey(userId),
    queryFn: ({ pageParam }) => weeklyAPI.list(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_before ?? undefined,
    enabled: Boolean(userId),
    retry: 1,
  });
}

/**
 * 비로그인 오늘 엮인 줄. 이 탭의 오늘 훈독 임시본을 마쳤으면 첫 밑줄을 낸다(카드 남기기는 로그인 기능이라 카드 문장은 없다).
 * 지난날 줄은 기기에 남기지 않는다(A.9) — 엮인 줄은 오늘 임시본에서 나온 것뿐이다.
 */
export function useGuestTodayLine(enabled: boolean): string | null {
  const raw = useSyncExternalStore(subscribeGuestDraft, readGuestDraftRaw, () => null);
  const content = useAiDailyToday();
  const data = enabled ? content.data : null;
  return useMemo(() => {
    const draft = parseGuestDraft(raw);
    if (!data || !isDraftFor(draft, data) || draft.progress.finished !== true) return null;
    const verses = parseVerses(data.source_paragraphs, data.content.key_paragraph, data.content.key_sentence);
    return markedTexts(verses, draft.progress.marks)[0] ?? null;
  }, [raw, data]);
}
