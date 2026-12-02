"use client";

import { useQuery } from "@tanstack/react-query";
import { AI_DAILY_TODAY_KEY } from "../query-keys";
import { meditateAPI } from "./api";

/** 홈 항목과 /meditate 가 같은 캐시를 본다. data 가 null 이면 오늘 공개분이 없다. */
export function useAiDailyToday() {
  return useQuery({ queryKey: AI_DAILY_TODAY_KEY, queryFn: meditateAPI.today, staleTime: 5 * 60_000 });
}
