import type { HoondokTodayStats } from "@truewords/api-client-ts/types";
import { fetchAPI } from "@/lib/api";

export type { HoondokTodayStats };

export const todayStatsKey = ["hoondok-stats-today"] as const;

// 관리자 오늘 운영 요약 (API-HD-073). 개수만 온다.
export const statsAPI = {
  today: () => fetchAPI<HoondokTodayStats>("/admin/hoondok/stats/today"),
};
