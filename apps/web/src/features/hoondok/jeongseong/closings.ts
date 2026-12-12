// 정성 맺기 (방향 C). 맺은 정성은 이 기기에 한 줄씩 남는다 — 고른 책갈피와 "지금 마음 한 줄"은 나만 보는 기록이라
// 서버·분석·오류 수집으로 보내지 않는다. 키가 `hoondok:` 접두라 로그아웃 "이 기기 기록 지우기"·계정 삭제가 함께 지운다.
// 맺기 후보 고르기(closingCandidates)는 서버의 받은 책갈피(API-HD-051)에서 이 기간에 받은 장만 남기는 순수 함수다.
import type { CardReceiptItem } from "@truewords/api-client-ts/types";
import { safeLocalStorage as storage } from "@/lib/safe-storage";

export const CLOSINGS_KEY = "hoondok:jeongseong:closings";
const CHANGE_EVENT = "hoondok:jeongseong-closings-change";

/** 지금 마음 한 줄 최대 글자 수. */
export const CLOSING_NOTE_MAX_LENGTH = 40;
/** 기기에 남기는 맺은 정성 수 상한(오래된 것부터 버린다). */
export const MAX_CLOSINGS = 30;

export type ClosingWay = "share" | "keep";

export type JeongseongClosingRecord = {
  periodId: string;
  /** 정성 주제(서버 topic 그대로) */
  topic: string;
  durationDays: number;
  startedOn: string;
  /** 맺은 날(KST) */
  closedOn: string;
  /** 고른 책갈피. 받은 장이 없었으면 null */
  cardId: string | null;
  note: string;
  way: ClosingWay;
};

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

function isRecord(value: unknown): value is JeongseongClosingRecord {
  if (typeof value !== "object" || value === null) return false;
  const r = value as Record<string, unknown>;
  return (
    typeof r.periodId === "string" &&
    typeof r.topic === "string" &&
    typeof r.durationDays === "number" &&
    typeof r.startedOn === "string" &&
    ISO_DAY.test(r.startedOn) &&
    typeof r.closedOn === "string" &&
    ISO_DAY.test(r.closedOn) &&
    (r.cardId === null || typeof r.cardId === "string") &&
    typeof r.note === "string" &&
    (r.way === "share" || r.way === "keep")
  );
}

/** 저장 문자열 → 맺은 정성(최근 맺은 순). 잘못된 줄은 버린다. */
export function parseClosings(raw: string): JeongseongClosingRecord[] {
  if (!raw) return [];
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data
      .filter(isRecord)
      .map((r) => ({ ...r, note: r.note.slice(0, CLOSING_NOTE_MAX_LENGTH) }))
      .slice(0, MAX_CLOSINGS);
  } catch {
    return [];
  }
}

export function readClosingsRaw(): string {
  try {
    return storage()?.getItem(CLOSINGS_KEY) ?? "";
  } catch {
    return "";
  }
}

/** 맺은 정성 한 줄 더하기. 같은 기간을 다시 맺으면 앞의 기록을 바꾼다. 저장 실패는 조용히 넘긴다(화면은 다음으로 간다). */
export function addClosing(record: JeongseongClosingRecord): void {
  const next = [
    { ...record, note: record.note.trim().slice(0, CLOSING_NOTE_MAX_LENGTH) },
    ...parseClosings(readClosingsRaw()).filter((r) => r.periodId !== record.periodId),
  ].slice(0, MAX_CLOSINGS);
  try {
    storage()?.setItem(CLOSINGS_KEY, JSON.stringify(next));
  } catch {
    // 사생활 모드 등
  }
  try {
    window.dispatchEvent(new Event(CHANGE_EVENT));
  } catch {
    // SSR
  }
}

export function subscribeClosings(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/**
 * 맺기에서 고를 책갈피 후보 — 이 기간(시작일 ~ 끝날, 오늘을 넘지 않음)에 받은 장을 받은 날 순으로.
 * 같은 카드를 두 번 받았으면 처음 받은 날 한 번만 남긴다.
 */
export function closingCandidates(
  items: readonly CardReceiptItem[],
  period: { startedOn: string; endOn: string },
  today: string,
): CardReceiptItem[] {
  const last = period.endOn < today ? period.endOn : today;
  const inside = items
    .filter((item) => item.received_on >= period.startedOn && item.received_on <= last)
    .sort((a, b) => (a.received_on < b.received_on ? -1 : a.received_on > b.received_on ? 1 : 0));
  const seen = new Set<string>();
  return inside.filter((item) => {
    if (seen.has(item.card.id)) return false;
    seen.add(item.card.id);
    return true;
  });
}
