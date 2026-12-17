import { serverDate } from "@/lib/server-date";
import { formatKstDate } from "./today";

// KST 날짜 계산 (순수 함수).

/** 서버 시각 → KST `YYYY-MM-DD`. 읽지 못하면 null. */
export function kstDayOf(value: string): string | null {
  const date = serverDate(value);
  return Number.isNaN(date.getTime()) ? null : formatKstDate(date).iso;
}
