import type { DailyReadingPublic, TodayReadingResponse } from "@truewords/api-client-ts/types";

// 오늘 말씀 화면 모델 = 생성 SDK 타입 (API-HD-001 `GET /hoondok/today`). 직접 정의하지 않는다.
export type TodayReading = DailyReadingPublic;
export type TodayStatus = TodayReadingResponse["status"];
export type AuthorityGrade = DailyReadingPublic["authority_grade"];

/** 화면용 응답. `error` 는 API 를 못 읽었을 때만 있으며 status 는 "none" 으로 둔다. */
export type TodayResponse = TodayReadingResponse & { error?: string };

// Intl.DateTimeFormat 생성은 비싸므로 모듈에서 한 번만 만든다.
const KST_ISO_PARTS = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const KST_LABEL = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  weekday: "short",
});
const KST_MONTH_DAY = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric" });

/** 서비스 하루가 시작하는 KST 시각. 새벽 0~5시 읽기·질문은 전날 몫이다 (API `clock.DAY_START_HOUR` 와 같은 값). */
export const DAY_START_HOUR = 5;
const KST_OFFSET_MS = 9 * 3_600_000;

/** 서비스 하루 기준 오늘(KST 05시에 넘어감)을 `YYYY-MM-DD` 와 "2026. 9. 17. 수" 표기로. 서버·클라이언트 모두 같은 값을 낸다. */
export function formatKstDate(now: Date = new Date()): { iso: string; label: string; weekday: number } {
  return formatKstCalendarDate(new Date(now.getTime() - DAY_START_HOUR * 3_600_000));
}

/** 시각이 속한 실제 KST 달력 날짜. 저장된 기록 시각을 보여 줄 때 쓴다(05시 하루 경계를 적용하지 않는다). */
export function formatKstCalendarDate(date: Date): { iso: string; label: string; weekday: number } {
  const parts = KST_ISO_PARTS.formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const iso = `${get("year")}-${get("month")}-${get("day")}`;
  const label = KST_LABEL.format(date);
  // 0=일 … 6=토 (KST 기준). KST 정오 = 같은 날짜 03:00Z 라 UTC 요일이 KST 요일과 같다.
  const weekday = new Date(`${iso}T12:00:00+09:00`).getUTCDay();
  return { iso, label, weekday };
}

/** KST 0~5시(달력은 넘어갔지만 서비스 하루는 아직 전날인 새벽)인지. 홈의 "새 말씀은 새벽 5시에 열려요" 줄이 쓴다. */
export function isBeforeDayStart(now: Date = new Date()): boolean {
  return new Date(now.getTime() + KST_OFFSET_MS).getUTCHours() < DAY_START_HOUR;
}

/** 서고 오늘 훈독 칸의 새벽 판정. 기기 시계가 KST 0~5시이고, 받은 편성 날짜(open_date)가 그 시각의 서비스 하루(전날)와 같을 때만 참이다.
 *  기기 시계가 서버와 어긋나 날짜가 다르면 새벽으로 보지 않는다. */
export function isDawnFor(openDate: string, now: Date = new Date()): boolean {
  return isBeforeDayStart(now) && openDate === formatKstDate(now).iso;
}

/** 다음 KST 0시 또는 05시(새벽 여부가 바뀌는 시각)까지 남은 ms. */
export function msUntilDawnChange(now: Date = new Date()): number {
  const kst = now.getTime() + KST_OFFSET_MS;
  const midnight = Math.floor(kst / 86_400_000) * 86_400_000;
  const next = isBeforeDayStart(now) ? midnight + DAY_START_HOUR * 3_600_000 : midnight + 86_400_000;
  return next - kst;
}

/** 서비스 날짜(YYYY-MM-DD)가 속한 주의 일요일. 주는 일요일 05시에 시작한다(API `clock.week_start`, DEC-PWA-035). */
export function weekStartOf(iso: string): string {
  const day = new Date(`${iso}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - day.getUTCDay());
  return day.toISOString().slice(0, 10);
}

/** 서비스 날짜에 일수를 더한 날짜(YYYY-MM-DD). */
export function addDaysIso(iso: string, days: number): string {
  const day = new Date(`${iso}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

/** KST "9월 28일". */
export function formatKstMonthDay(date: Date): string {
  return KST_MONTH_DAY.format(date);
}
