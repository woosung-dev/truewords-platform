// 방향 C 홈·정원이 함께 쓰는 정성 상태 (순수 함수). 서버 정성(API-HD-009)과 이 기기 맺은 기록을 한 가지 모양으로 줄인다.
import type { JeongseongCurrentResponse, JeongseongLastEnded, JeongseongPeriodResponse } from "../jeongseong-api";
import type { JeongseongClosingRecord } from "./closings";
import { formatMonthDay, jeongseongDayProgress } from "./format";
import { type ThemeOption, themeFromTopic } from "./theme";

export type ThemeJeongseongState =
  /** 정성이 없다. ended = 끝났는데(서버 last_ended) 아직 이 기기에서 맺지 않은 정성 */
  | { kind: "none"; ended: JeongseongLastEnded | null }
  /** 시작일이 아직 오지 않았다(예전 화면에서 미래 시작일로 만든 정성) */
  | { kind: "upcoming"; period: JeongseongPeriodResponse }
  /** 진행 중. 오늘 맺었으면(마지막 날 맺기) closed */
  | {
      kind: "active";
      period: JeongseongPeriodResponse;
      day: number;
      isLastDay: boolean;
      isClosed: boolean;
      theme: ThemeOption[];
    };

export function themeJeongseongState(
  data: JeongseongCurrentResponse | null | undefined,
  closings: readonly JeongseongClosingRecord[],
): ThemeJeongseongState {
  const closedIds = new Set(closings.map((r) => r.periodId));
  const period = data?.period ?? null;
  if (!period) {
    const ended = data?.last_ended ?? null;
    return { kind: "none", ended: ended && !closedIds.has(ended.id) ? ended : null };
  }
  const progress = jeongseongDayProgress(period);
  if (!progress) return { kind: "upcoming", period };
  return {
    kind: "active",
    period,
    day: progress.day,
    isLastDay: progress.remainingDays === 0,
    isClosed: closedIds.has(period.id),
    theme: themeFromTopic(period.topic),
  };
}

/** "7일 중 3일째" — 진행은 글자로만. 남은 날·퍼센트는 쓰지 않는다. */
export function dayOfText(durationDays: number, day: number): string {
  return `${durationDays}일 중 ${day}일째`;
}

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

/** "2026-12-11" → "12월 11일(금)" */
export function formatMonthDayWeekday(iso: string): string {
  const weekday = new Date(`${iso}T12:00:00+09:00`).getUTCDay();
  return `${formatMonthDay(iso)}(${WEEKDAYS[weekday]})`;
}

/** 정성 주제 표시 이름들. 선택지로 읽히면 그 라벨, 아니면(예전 자유 입력) topic 한 덩이. */
export function themeLabels(topic: string): string[] {
  const theme = themeFromTopic(topic);
  return theme.length > 0 ? theme.map((o) => o.label) : [topic];
}
