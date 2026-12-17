// 이번 주 책갈피 기기 고정 (DEC-PWA-035·036). 같은 주(일요일 05시 KST 시작)에는 요즘 마음·관심을 바꿔도 처음 고른 장과 그때의 까닭을 그대로 둔다.
// 로그인이면 원본은 계정(API-HD-134·135)이고 이 값은 까닭 문장 캐시와 서버를 못 읽을 때의 대체다. 비로그인은 이 값이 원본이다.
// 로그인이면 키에 계정 id 를 붙여 계정끼리 섞이지 않게 한다(cards/storage.ts 받은 기록 키와 같은 방식).
// 키가 `hoondok:` 접두라 로그아웃 "이 기기 기록 지우기"·기기 주인 변경(clearHoondokStorage)이 함께 지운다.
// 계정 키는 까닭에 마음 이름이 들어 있어 지우기 설정과 상관없이 로그아웃·세션 만료(clearPersonalCache)가 지운다.
// 받은 기록·건네받은 카드(mark_shared)는 고정 근거로 쓰지 않는다 — 이 기기에서 홈이 고른 결과만 적는다.
// 저장소는 없거나 던질 수 있으므로(사생활 모드·차단) 모든 접근을 try/catch 로 감싼다.

import { safeLocalStorage as storage } from "@/lib/safe-storage";

const PREFIX = "hoondok:card:weekly-pick";
const CHANGE_EVENT = "hoondok:weekly-pick-change";

/** basis = 고를 때의 종류(계정에 늦게 넣을 때 쓴다). 옛 값에는 없다 */
export type WeeklyPick = {
  weekStart: string;
  cardId: string;
  reason: string;
  basis?: "jeongseong" | "woven" | "general";
};

/** 계정 키 접두(로그아웃 때 지울 키) */
export const ACCOUNT_WEEKLY_PICK_PREFIX = `${PREFIX}:`;
/** 하루 고정 시절(#577)의 계정 키 접두. 마음 이름이 든 까닭이 남아 있을 수 있어 로그아웃 때 함께 지운다 */
export const LEGACY_ACCOUNT_DAILY_PICK_PREFIX = "hoondok:card:daily-pick:";

function key(userId: string | null): string {
  return userId ? `${PREFIX}:${userId}` : PREFIX;
}

/** 원시 문자열(useSyncExternalStore 스냅샷 — 문자열이라 값 비교가 된다). 실패는 "" (없음). */
export function readWeeklyPickRaw(userId: string | null): string {
  try {
    return storage()?.getItem(key(userId)) ?? "";
  } catch {
    return "";
  }
}

/** 이번 주(weekStart = 그 주 일요일) 고정만 돌려준다. 다른 주·잘못된 값은 null. */
export function parseWeeklyPick(raw: string, weekStart: string): WeeklyPick | null {
  if (!raw) return null;
  try {
    const data: unknown = JSON.parse(raw);
    if (typeof data !== "object" || data === null) return null;
    const { weekStart: week, cardId, reason, basis } = data as Record<string, unknown>;
    if (week !== weekStart || typeof cardId !== "string" || !cardId || typeof reason !== "string") return null;
    if (basis === "jeongseong" || basis === "woven" || basis === "general")
      return { weekStart: week, cardId, reason, basis };
    return { weekStart: week, cardId, reason };
  } catch {
    return null;
  }
}

export function writeWeeklyPick(pick: WeeklyPick, userId: string | null): void {
  try {
    storage()?.setItem(key(userId), JSON.stringify(pick));
  } catch {
    // 저장 실패해도 화면은 지금 고른 장으로 이어간다(같은 주에 답을 바꾸면 다시 고를 뿐)
  }
  try {
    window.dispatchEvent(new Event(CHANGE_EVENT));
  } catch {
    // SSR
  }
}

/** useSyncExternalStore 용 구독 — 같은 탭 write 와 다른 탭 storage 이벤트. */
export function subscribeWeeklyPick(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}
