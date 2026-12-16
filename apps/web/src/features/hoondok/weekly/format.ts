import { addDaysIso } from "../today";

// 이번 주 책갈피 표기. 날짜는 KST 하루(05시 경계) ISO 문자열이고, 주는 일요일에 시작한다(DEC-PWA-035).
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
export function lineDateLabel(iso: string): string {
  const day = parts(iso);
  return `${day.month}월 ${day.date}일 ${WEEKDAYS[day.weekday]}요일`;
}

/** 홈 한 줄 덧말. 오늘 줄이 엮였을 때만, 주의 마지막 날(토요일)은 "다 엮였어요". 몇 줄인지 세지 않는다(D2·D6) */
export function weekLineNote(hasTodayLine: boolean, today: string): string | null {
  if (!hasTodayLine) return null;
  return parts(today).weekday === 6 ? "· 다 엮였어요" : "· 오늘 줄이 엮였어요";
}
