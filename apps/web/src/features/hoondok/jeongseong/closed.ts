// 마친 정성 목록·상세·정원 줄이 함께 쓰는 순수 함수 (API-HD-098·099). 수는 목록 머리의 "N개"와 정원의 "마친 정성 N개"만 쓴다 —
// 합계·연속·완료율은 만들지 않는다.
import { isUuid } from "@/lib/uuid";
import type { JeongseongClosingItem } from "../jeongseong-api";
import { formatMonthDay } from "./theme-state";

export const CLOSINGS_PATH = "/garden/jeongseong";

/** 주소의 기간 id 가 UUID 모양인지 — 아니면 요청하지 않고 "없는 정성"을 보인다. */
export function isPeriodId(value: string): boolean {
  return isUuid(value);
}

export function closingDetailHref(periodId: string): string {
  return `${CLOSINGS_PATH}/${encodeURIComponent(periodId)}`;
}

/** "11월 24일 ~ 30일" · 달이 바뀌면 "10월 12일 ~ 11월 1일" · 해가 바뀌면 끝에 해를 붙인다 */
export function closingRangeText(startedOn: string, endedOn: string): string {
  if (startedOn.slice(0, 4) !== endedOn.slice(0, 4))
    return `${formatMonthDay(startedOn)} ~ ${Number(endedOn.slice(0, 4))}년 ${formatMonthDay(endedOn)}`;
  if (startedOn.slice(0, 7) !== endedOn.slice(0, 7)) return `${formatMonthDay(startedOn)} ~ ${formatMonthDay(endedOn)}`;
  return `${formatMonthDay(startedOn)} ~ ${Number(endedOn.slice(8, 10))}일`;
}

export type ClosingYearGroup = {
  year: number;
  items: JeongseongClosingItem[];
  /** 올해(훈독 날짜 기준)만 펼쳐 둔다. 지난해는 눌러야 펼친다 */
  isOpenByDefault: boolean;
};

/** 마친 날의 해로 묶는다. 서버 순서(최근 마친 순)를 그대로 둔다. today 는 훈독 날짜(useKstDate). */
export function groupClosingsByYear(items: readonly JeongseongClosingItem[], today: string): ClosingYearGroup[] {
  const thisYear = Number(today.slice(0, 4));
  const groups: ClosingYearGroup[] = [];
  for (const item of items) {
    const year = Number(item.closed_on.slice(0, 4));
    const last = groups.at(-1);
    if (last && last.year === year) last.items.push(item);
    else groups.push({ year, items: [item], isOpenByDefault: year === thisYear });
  }
  return groups;
}

/** 정원 "마친 정성" 묶음 머리의 목록 입구 수 — 두 개 이상일 때만 붙인다. 마친 정성 줄은 묶음에 모두 그린다. */
export function gardenClosingView(items: readonly JeongseongClosingItem[]): {
  listCount: number | null;
} {
  return { listCount: items.length >= 2 ? items.length : null };
}
