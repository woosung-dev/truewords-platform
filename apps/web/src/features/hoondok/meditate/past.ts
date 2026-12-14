// 지난 훈독(API-HD-095·096) 표시 규칙. 날짜는 서버가 준 KST `YYYY-MM-DD` 그대로 쓰고 요일만 계산한다.
// 수·연속일·합계는 만들지 않는다 — 날짜순 목록과 그날 남긴 것의 종류만 보인다.
import type { MeditationHistoryItem } from "./api";

export const PAST_PATH = "/garden/past";
export const pastDayHref = (openDate: string) => `${PAST_PATH}/${openDate}`;

type Kind = MeditationHistoryItem["kinds"][number];
/** 종류 순서는 네 단계 순서(새김 → 발견 → 적용 → 기도)를 따른다 */
const KIND_ORDER: readonly Kind[] = ["underline", "note", "practice", "prayer"];
const KIND_LABEL: Record<Kind, string> = { underline: "밑줄", note: "적은 글", practice: "실천", prayer: "기도" };
const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

/** 실제로 있는 날짜인 `YYYY-MM-DD` 만 받는다 — 주소에서 온 값이라 요청 전에 거른다 */
export function isOpenDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

function parts(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return { y, m, d, weekday: WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] ?? "" };
}

/** 목록 행: "14일 (월)" */
export function pastRowDate(iso: string): string {
  const { d, weekday } = parts(iso);
  return `${d}일 (${weekday})`;
}

/** 하루 보기 제목: "12월 14일 (월)" */
export function pastDayTitle(iso: string): string {
  const { m, d, weekday } = parts(iso);
  return `${m}월 ${d}일 (${weekday})`;
}

/** "밑줄 · 적은 글 · 기도" — 서버 순서와 상관없이 네 단계 순서로, 모르는 값은 버린다 */
export function kindsLabel(kinds: readonly string[]): string {
  return KIND_ORDER.filter((kind) => kinds.includes(kind))
    .map((kind) => KIND_LABEL[kind])
    .join(" · ");
}

export type PastMonth = { key: string; label: string; items: MeditationHistoryItem[] };

/** 날짜 내림차순 목록을 달별로 묶는다. 가장 최근 해가 아닌 달만 연도를 붙인다("2025년 12월") */
export function groupByMonth(items: readonly MeditationHistoryItem[]): PastMonth[] {
  const latestYear = items[0]?.open_date.slice(0, 4);
  const groups: PastMonth[] = [];
  for (const item of items) {
    const key = item.open_date.slice(0, 7);
    let group = groups.at(-1);
    if (!group || group.key !== key) {
      const year = key.slice(0, 4);
      const month = `${Number(key.slice(5, 7))}월`;
      group = { key, label: year === latestYear ? month : `${Number(year)}년 ${month}`, items: [] };
      groups.push(group);
    }
    group.items.push(item);
  }
  return groups;
}

/** 다시 보기 주소는 같은 origin 상대 경로만 따른다 */
export function safeRereadHref(href: string | null | undefined): string | null {
  if (!href || !href.startsWith("/") || href.startsWith("//") || href.startsWith("/\\")) return null;
  return href;
}
