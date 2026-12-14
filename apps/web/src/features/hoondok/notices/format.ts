import { serverDate } from "@/lib/server-date";
import { formatKstCalendarDate } from "../today";

/** 서버 시각 → KST `2026.12.28`. 읽지 못하면 빈 문자열. */
export function formatNoticeDate(value: string): string {
  const date = serverDate(value);
  if (Number.isNaN(date.getTime())) return "";
  return formatKstCalendarDate(date).iso.replaceAll("-", ".");
}

/** 본문 → 문단. 빈 줄로 문단을 나누고, 한 줄바꿈은 문단 안에 남긴다(CSS pre-line). */
export function noticeParagraphs(body: string): string[] {
  return body
    .replace(/\r\n?/g, "\n")
    .split(/\n[ \t]*\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
}

/** 공지 목록 주소. 공지 탭이 열린 알림센터로 돌아간다. */
export function noticesListHref(category?: string | null): string {
  const params = new URLSearchParams({ tab: "notices" });
  if (category) params.set("category", category);
  return `/notifications?${params}`;
}
