import { addDaysIso } from "../today";

// 이번 주 말씀 카드 표기. 날짜는 KST 하루(05시 경계) ISO 문자열이고, 주는 일요일에 시작한다(DEC-PWA-035).
const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"] as const;

function parts(iso: string) {
  const day = new Date(`${iso}T00:00:00Z`);
  return { month: day.getUTCMonth() + 1, date: day.getUTCDate(), weekday: day.getUTCDay() };
}

/** "12월 13일 – 19일" (달이 바뀌면 "12월 27일 – 1월 2일") */
export function weekRangeLabel(weekStart: string): string {
  const from = parts(weekStart);
  const to = parts(addDaysIso(weekStart, 6));
  const end = from.month === to.month ? `${to.date}일` : `${to.month}월 ${to.date}일`;
  return `${from.month}월 ${from.date}일 – ${end}`;
}

/** 엮인 줄 날짜 "12월 17일 목요일" */
export function lineDateLabel(iso: string, isToday = false): string {
  const day = parts(iso);
  if (isToday) return `오늘 · ${day.month}월 ${day.date}일`;
  return `${day.month}월 ${day.date}일 ${WEEKDAYS[day.weekday]}요일`;
}

/** 주일 접기 엮인 줄 날짜 "12.16 수" */
export function lineShortLabel(iso: string): string {
  const day = parts(iso);
  return `${day.month}.${day.date} ${WEEKDAYS[day.weekday]}`;
}

/**
 * 정원 지난 주 꽂힌 날 (시안 10). 오늘이면 "오늘", 바로 앞 주일이면 "지난 주일에", 그 밖에는 날짜로 쓴다.
 * [가정] 시안에 없는 날(자동으로 꽂힌 월요일 등)은 "12월 14일에 꽂아 두었어요"로 둔다.
 */
export function pinnedLabel(pinnedOn: string | null, today: string): string | null {
  if (!pinnedOn) return null;
  if (pinnedOn === today) return "오늘 꽂아 두었어요";
  const day = parts(pinnedOn);
  if (day.weekday === 0 && pinnedOn < today && pinnedOn >= addDaysIso(today, -7)) return "지난 주일에 꽂아 두었어요";
  return `${day.month}월 ${day.date}일에 꽂아 두었어요`;
}

/**
 * 홈 한 줄 덧말. 오늘 줄이 엮였으면 그것을, 주의 마지막 날(토요일)은 "다 엮였어요". 몇 줄인지 세지 않는다(D2·D6).
 * 엮인 줄이 없고 오늘 새 책갈피가 열렸으면(openedToday) "새로 열렸어요" [가정].
 */
export function weekLineNote(hasTodayLine: boolean, today: string, openedToday = false): string | null {
  if (hasTodayLine) return parts(today).weekday === 6 ? "· 다 엮였어요" : "· 오늘 줄이 엮였어요";
  return openedToday ? "· 새로 열렸어요" : null;
}
