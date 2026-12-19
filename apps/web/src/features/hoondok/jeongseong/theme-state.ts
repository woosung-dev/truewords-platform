// 방향 C 홈·정원이 함께 쓰는 정성 상태 (순수 함수). 서버 정성(API-HD-009)과 계정에 마친 기록(API-HD-098)을 한 가지 모양으로 줄인다.
import type {
  JeongseongClosingItem,
  JeongseongCurrentResponse,
  JeongseongLastEnded,
  JeongseongPeriodResponse,
} from "../jeongseong-api";
import { type ThemeOption, themeFromTopic } from "./theme";

// 날짜 규칙의 원본은 API-HD-009(시작일 = 오늘 ~ 오늘+30, KST, 기간 1~365일)다. 날짜는 ISO 문자열만 다뤄 브라우저 로컬 타임존에 흔들리지 않는다.

/** 기간 프리셋. 그 밖의 기간은 "직접 정하기"(JEONGSEONG_MIN_DAYS~JEONGSEONG_MAX_DAYS)로 정한다. */
export const DURATION_OPTIONS: ReadonlyArray<{ days: number; note: string }> = [
  { days: 7, note: "일 · 한 주" },
  { days: 21, note: "일 · 세 주" },
  { days: 40, note: "일 · 정성" },
];

/** 기본 기간 — 시안 11 에서 21일이 기본이다. */
export const DEFAULT_DURATION = 21;

/** 직접 정하는 기간의 범위 (API-HD-009 duration_days 1~365). */
export const JEONGSEONG_MIN_DAYS = 1;
export const JEONGSEONG_MAX_DAYS = 365;

/** 한 줄 최대 길이 (API-HD-009 resolution 은 앞뒤 공백을 지운 뒤 0~50자). */
export const RESOLUTION_MAX_LENGTH = 50;

/** 시작일을 고를 수 있는 날 수 (API JEONGSEONG_START_WINDOW_DAYS). */
export const START_WINDOW_DAYS = 30;

/** "2026-12-17" + n일 → ISO 날짜 */
export function addDaysIso(iso: string, days: number): string {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/** 시작일 입력의 min·max (오늘 ~ 오늘+30). */
export function startRange(todayIso: string): { min: string; max: string } {
  return { min: todayIso, max: addDaysIso(todayIso, START_WINDOW_DAYS) };
}

/** 다음 주일(일요일). 오늘이 주일이면 다음 주 주일이다. */
export function nextSundayIso(todayIso: string): string {
  const weekday = new Date(`${todayIso}T00:00:00Z`).getUTCDay();
  return addDaysIso(todayIso, 7 - weekday);
}

/** "2026-10-09" → "10월 9일". */
export function formatMonthDay(iso: string): string {
  const [, month, day] = iso.split("-");
  return `${Number(month)}월 ${Number(day)}일`;
}

export type JeongseongDayProgress = {
  /** 오늘이 몇 일차인지 (1 ~ 기간) */
  day: number;
  /** 오늘 뒤로 남은 날 수 (0 이면 오늘이 마지막 날) */
  remainingDays: number;
  /** 막대 길이 % = 일차 / 기간 */
  percent: number;
};

/**
 * 날짜 기준 진행. 읽은 날 수(`done_days`·`percent`)는 쓰지 않는다 — "N일차" 와 나란히 두면 빼기로
 * 빠진 날이 드러난다 (DEC-PWA-023). end_on = started_on + (기간 - 1) 이고 remaining = end_on - 오늘(KST) 이라
 * 일차 = 기간 - remaining 이다. 시작 전이면 null, 끝난 뒤에는 마지막 날에 멈춘다.
 */
export function jeongseongDayProgress(
  period: Pick<JeongseongPeriodResponse, "duration_days" | "progress">,
): JeongseongDayProgress | null {
  if (period.progress.state === "upcoming") return null;
  const duration = period.duration_days;
  const day = Math.min(Math.max(duration - period.progress.remaining_days, 1), duration);
  return { day, remainingDays: duration - day, percent: Math.round((day * 100) / duration) };
}

export type ThemeJeongseongState =
  /** 정성이 없다. ended = 끝났는데(서버 last_ended) 아직 마치지 않은 정성 */
  | { kind: "none"; ended: JeongseongLastEnded | null }
  /** 시작일이 아직 오지 않았다(예정) */
  | { kind: "upcoming"; period: JeongseongPeriodResponse }
  /** 진행 중. 오늘 마쳤으면(마지막 날 마치기) closed */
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
  closings: readonly Pick<JeongseongClosingItem, "period_id">[],
): ThemeJeongseongState {
  const closedIds = new Set(closings.map((r) => r.period_id));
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

/** 하늘 칩에 보이는 주제 이름. 저장값(topic 의 선택지 라벨 "가족을 위해")은 그대로 두고 칩 글자만 "가정을 위해"로 쓴다(결정 5) */
const CHIP_LABELS: Readonly<Record<string, string>> = { "가족을 위해": "가정을 위해" };

export function themeChipLabel(label: string): string {
  return CHIP_LABELS[label] ?? label;
}
