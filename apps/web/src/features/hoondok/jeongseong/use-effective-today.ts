"use client";

import { useQuery } from "@tanstack/react-query";
import { hoondokRequest as request } from "../api-client";
import type { TodayResponse } from "../today";
import { useKstDate } from "../use-kst-date";

/**
 * 홈·읽기가 같은 날짜 쿼리를 공유한다. 훈독은 모두 같은 편성이다 —
 * 정성 주제는 책갈피 고르기에만 쓰고 오늘 말씀을 바꾸지 않는다(GET /hoondok/me/jeongseong/today 를 부르지 않는다).
 */
export function useEffectiveToday(initialToday: TodayResponse) {
  const date = useKstDate();
  const regular = useQuery({
    queryKey: ["hoondok", "today", date],
    queryFn: () => request<TodayResponse>("/hoondok/today", { cache: "no-store" }),
    initialData: initialToday.date === date ? initialToday : undefined,
    staleTime: 60_000,
    retry: false,
  });
  const isResolving = regular.isPending;
  const regularToday = regular.data?.date === date ? regular.data : undefined;
  // 서버 렌더가 API 를 못 읽으면 status "none" + error 로 온다(loadToday) — 편성 없는 날이 아니라 조회 실패다
  const isRegularError = regular.isError || Boolean(regularToday?.error);
  const reading = regularToday?.status === "available" ? regularToday.reading : null;
  const reason = isRegularError ? "오늘의 말씀을 불러오지 못했어요. 연결을 확인해 주세요." : null;
  return {
    reading,
    status: reading
      ? ("available" as const)
      : regularToday?.status === "withdrawn"
        ? ("withdrawn" as const)
        : ("none" as const),
    reason,
    isResolving,
    /** 편성 없는 날(행 없음·철회). 확인 중·조회 실패는 아니다. 대체 말씀 없이 이어 읽기·서고로 안내한다(C3) */
    isEmptyDay: !reading && !isResolving && !isRegularError && regularToday !== undefined,
    date,
  };
}
