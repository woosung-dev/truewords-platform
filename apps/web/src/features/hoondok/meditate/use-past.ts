"use client";

// 지난 훈독 읽기. 로그인한 사람만 부르고(키에 사용자 id), 하루 보기의 404 는 "없는 날(null)"로 바꾼다.
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { ApiError } from "@truewords/api-client-ts";
import type { HoondokUser } from "@/features/identity/types";
import { meditatePastDayKey, meditatePastListKey } from "../query-keys";
import { type MeditationDay, pastAPI } from "./api";

export function usePastRecords(user: HoondokUser | null) {
  return useInfiniteQuery({
    queryKey: meditatePastListKey(user?.id ?? null),
    queryFn: ({ pageParam }) => pastAPI.list(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_before ?? undefined,
    enabled: Boolean(user),
  });
}

export async function fetchPastDay(openDate: string): Promise<MeditationDay | null> {
  try {
    return await pastAPI.day(openDate);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

/** isEnabled 가 거짓이면(로그인 전·형식이 틀린 날짜) 부르지 않는다 */
export function usePastDay(user: HoondokUser | null, openDate: string, isEnabled: boolean) {
  return useQuery({
    queryKey: meditatePastDayKey(user?.id ?? null, openDate),
    queryFn: () => fetchPastDay(openDate),
    enabled: Boolean(user) && isEnabled,
  });
}
