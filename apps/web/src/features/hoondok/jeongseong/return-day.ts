// 돌아온 날 (방향 C). 정성 중 이틀 넘게 쉬고 처음 연 날 한 번만 "이어 가기 / 오늘부터 다시 / 여기서 마무리" 를 묻는다.
// 쉰 날 수는 화면에 말하지 않는다 — 여기서도 판단에만 쓰고 돌려주지 않는다.
// "다녀간 날" = 이 기기에서 정성 중 홈을 연 마지막 날(기기 저장)과 이 기간에 받은 책갈피의 마지막 날(서버) 중 늦은 날.
// 기기 기록이 없으면(새 기기·지운 뒤) 받은 날과 시작일로만 본다. 저장소는 없거나 던질 수 있어 모든 접근을 감싼다.
import { safeLocalStorage as storage } from "@/lib/safe-storage";

const SEEN_PREFIX = "hoondok:jeongseong-seen:";

/** 이틀 "넘게" 쉬었을 때 — 다녀간 날과 오늘 사이에 빈 날이 이 수 이상이면 묻는다. */
export const RETURN_REST_DAYS = 3;

/** ISO 날짜(YYYY-MM-DD) 두 개 사이 날 수(to - from). 형식이 틀리면 NaN. */
export function daysBetween(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

export type ReturnDayInput = {
  today: string;
  startedOn: string;
  /** 이 기기에서 이 정성 중 홈을 연 마지막 날 (없으면 null) */
  lastSeen: string | null;
  /** 받은 책갈피의 받은 날들 (기간 밖 날짜가 섞여도 된다) */
  receivedOn: readonly string[];
};

/** 다녀간 마지막 날 — 시작일, 기기 기록, 기간 안에서 받은 날 중 가장 늦은 날(오늘 넘는 값은 버린다). */
export function lastVisitDay({ today, startedOn, lastSeen, receivedOn }: ReturnDayInput): string {
  let last = startedOn;
  for (const day of [lastSeen, ...receivedOn]) {
    if (day && day >= startedOn && day <= today && day > last) last = day;
  }
  return last;
}

/**
 * 오늘 돌아온 날 시트를 띄울까. 시작 전·오늘 시작·오늘 이미 다녀감(홈을 열었거나 책갈피를 받음)이면 아니다 —
 * 그래서 같은 날 다시 열어도 한 번만 묻는다.
 */
export function shouldOfferReturnDay(input: ReturnDayInput): boolean {
  if (input.startedOn >= input.today) return false;
  const last = lastVisitDay(input);
  if (last >= input.today) return false;
  const rested = daysBetween(last, input.today) - 1;
  return Number.isFinite(rested) && rested >= RETURN_REST_DAYS;
}

export function readLastSeen(periodId: string): string | null {
  try {
    const value = storage()?.getItem(`${SEEN_PREFIX}${periodId}`) ?? null;
    return value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
  } catch {
    return null;
  }
}

export function writeLastSeen(periodId: string, today: string): void {
  try {
    storage()?.setItem(`${SEEN_PREFIX}${periodId}`, today);
  } catch {
    // 저장이 막혀도 이번 화면 상태로 한 번만 묻는다
  }
}
