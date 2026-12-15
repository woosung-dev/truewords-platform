// 정성 맺기 (방향 C). 맺은 정성은 내 계정에 남는다(API-HD-097~099) — 고른 책갈피와 "지금 마음 한 줄"은 본인만 읽는 기록이라
// 분석·오류 수집으로 보내지 않는다.
// 계정 저장 전에는 이 기기(CLOSINGS_KEY)에만 남겼다. 그 기록은 로그인한 기기에서 한 번 계정으로 올리고(uploadDeviceClosings)
// 다 처리되면 키를 지운다. 새 맺기는 기기에 쓰지 않는다 — 쉬기까지 된 뒤 저장만 실패한 맺기만 예외로 잠시 남긴다(keepDeviceClosing). 키가 `hoondok:` 접두라 로그아웃 "이 기기 기록 지우기"도 함께 지운다.
// 맺기 후보 고르기(closingCandidates)는 서버의 받은 책갈피(API-HD-051)에서 이 기간에 받은 장만 남기는 순수 함수다.
import { ApiError } from "@truewords/api-client-ts";
import type { CardReceiptItem, JeongseongClosingInput } from "@truewords/api-client-ts/types";
import { safeLocalStorage as storage } from "@/lib/safe-storage";

export const CLOSINGS_KEY = "hoondok:jeongseong:closings";

/** 지금 마음 한 줄 최대 글자 수. */
export const CLOSING_NOTE_MAX_LENGTH = 40;
/** 예전 기기 기록에서 읽는 맺은 정성 수 상한. */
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

/** 남은 기기 기록을 다시 쓴다. 남은 것이 없으면 키를 지운다. 저장 실패는 조용히 넘긴다(다음에 다시 올린다). */
export function writeDeviceClosings(records: readonly JeongseongClosingRecord[]): void {
  try {
    if (records.length === 0) storage()?.removeItem(CLOSINGS_KEY);
    else storage()?.setItem(CLOSINGS_KEY, JSON.stringify(records));
  } catch {
    // 사생활 모드 등
  }
}

/**
 * 일찍 맺기에서 쉬기는 됐는데 저장만 실패한 맺기를 기기에 남긴다. 화면을 떠나면 그 정성을 다시 맺을 길이 없어서,
 * 다음에 맺은 목록을 읽을 때 uploadDeviceClosings 가 올린다. 같은 기간은 새 것으로 바꾼다.
 */
export function keepDeviceClosing(record: JeongseongClosingRecord): void {
  const rest = parseClosings(readClosingsRaw()).filter((r) => r.periodId !== record.periodId);
  writeDeviceClosings([record, ...rest]);
}

/** 다시 올려도 결과가 같은 실패 — 남의 기간(404)·끝나기 전(409)·검증(422). 기기 기록을 버린다. */
function isFinalRejection(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 404 || error.status === 409 || error.status === 422);
}

/**
 * 기기에만 남은 맺기를 계정으로 한 번 올린다. 서버에 이미 있는 기간은 덮어쓰지 않고 버린다.
 * 404·409·422 는 버리고(다른 계정 기록일 수 있다), 고른 장이 422 면 장 없이 한 번 더 보낸다.
 * 네트워크·5xx 등은 다음에 다시 올리도록 kept 로 돌려준다.
 */
export async function uploadDeviceClosings(
  records: readonly JeongseongClosingRecord[],
  serverIds: ReadonlySet<string>,
  save: (periodId: string, body: JeongseongClosingInput) => Promise<unknown>,
): Promise<{ kept: JeongseongClosingRecord[]; saved: number }> {
  const kept: JeongseongClosingRecord[] = [];
  let saved = 0;
  for (const record of records) {
    if (serverIds.has(record.periodId)) continue;
    const body: JeongseongClosingInput = {
      note: record.note,
      card_id: record.cardId,
      way: record.way,
      closed_on: record.closedOn,
    };
    try {
      await save(record.periodId, body);
      saved += 1;
    } catch (error) {
      if (error instanceof ApiError && error.status === 422 && record.cardId !== null) {
        try {
          await save(record.periodId, { ...body, card_id: null });
          saved += 1;
        } catch (retryError) {
          if (!isFinalRejection(retryError)) kept.push(record);
        }
      } else if (!isFinalRejection(error)) {
        kept.push(record);
      }
    }
  }
  return { kept, saved };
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
