// 읽음 표시·이어 읽기를 계정으로 보내는 순서 (API-HD-118·119·025). 로그인하면 원본은 계정이다.
// - 읽음 표시: 구간 끝을 지날 때마다 보내지 않고 outbox(localStorage, 사용자별 키)에 모았다가 잠시 뒤 한 번에 보낸다.
//   페이지를 떠날 때(pagehide·숨김·화면 나가기)와 연결이 돌아올 때도 보낸다. 실패해도 읽기는 막지 않고 outbox 에 남겨 다음에 다시 보낸다.
// - 비로그인 기기 값(hoondok:read:ranges·hoondok:read:last)은 로그인 뒤 한 번 올리고 지운다. 이 계정이 기기 주인일 때만 올린다.
//   읽음 표시는 합집합(서버가 합친다), 이어 읽기는 계정 기록보다 기기 값이 더 최근일 때만 올린다.
// 모든 보내기는 한 줄로 세운다(serial). 범위·권 이름은 로그·오류 수집에 싣지 않는다.
import { readDeviceOwner } from "@/features/identity/device-owner";
import { safeLocalStorage } from "@/lib/safe-storage";
import { isRetryable } from "../meditate/use-meditate-record";
import { libraryAPI } from "./api";
import { clearLastReading, parseLastReading, readLastReadingRaw } from "./last-reading";
import {
  clearDeviceRanges,
  parseStore,
  type ReadRange,
  type ReadStore,
  readDeviceRangesRaw,
  withRange,
} from "./read-ranges";

type SendResult = "saved" | "retry" | "failed";

const OUTBOX_PREFIX = "hoondok:outbox:read:";
/** outbox 가 바뀌었을 때(화면이 아직 못 보낸 범위를 함께 보이게) */
export const READ_OUTBOX_EVENT = "hoondok:read-outbox-change";
/** 서버가 합친 범위를 돌려줬을 때 — detail 은 ReadRangesSaved.items */
export const READ_RANGES_SAVED_EVENT = "hoondok:read-ranges-saved";
/** 마지막 읽음 표시 뒤 이만큼 조용하면 보낸다 */
export const SEND_DELAY_MS = 2000;

const outboxKey = (userId: string) => OUTBOX_PREFIX + userId;

export function readOutboxRaw(userId: string): string | null {
  try {
    return safeLocalStorage()?.getItem(outboxKey(userId)) ?? null;
  } catch {
    return null;
  }
}

function writeOutbox(userId: string, store: ReadStore | null): void {
  try {
    const storage = safeLocalStorage();
    if (store && store.order.length > 0) storage?.setItem(outboxKey(userId), JSON.stringify(store));
    else storage?.removeItem(outboxKey(userId));
  } catch {
    // 용량·차단 — 이번 범위는 표시만 빠진다
  }
  if (typeof window !== "undefined") window.dispatchEvent(new Event(READ_OUTBOX_EVENT));
}

function toItems(store: ReadStore) {
  return store.order
    .map((volume) => ({ volume, ranges: (store.ranges[volume] ?? []).map(([s, e]): [number, number] => [s, e]) }))
    .filter((item) => item.ranges.length > 0);
}

// 보내기 줄. 앞 작업이 실패해도 다음 작업은 돈다
let chain: Promise<unknown> = Promise.resolve();
function serial<T>(task: () => Promise<T>): Promise<T> {
  const run = chain.then(task, task);
  chain = run.catch(() => undefined);
  return run;
}

let timer: ReturnType<typeof setTimeout> | null = null;

async function sendOutboxNow(userId: string, keepalive: boolean): Promise<SendResult> {
  const raw = readOutboxRaw(userId);
  const items = toItems(parseStore(raw));
  if (items.length === 0) return "saved";
  let result: SendResult;
  try {
    const saved = await libraryAPI.addReadRanges({ items }, keepalive);
    if (typeof window !== "undefined")
      window.dispatchEvent(new CustomEvent(READ_RANGES_SAVED_EVENT, { detail: saved.items }));
    result = "saved";
  } catch (error) {
    result = isRetryable(error) ? "retry" : "failed";
  }
  // 보내는 동안 더 읽은 범위가 생겼으면 outbox 를 남긴다 — 다음 차례에 함께 보낸다(서버가 합치므로 겹쳐도 된다)
  if (result !== "retry" && readOutboxRaw(userId) === raw) writeOutbox(userId, null);
  return result;
}

/** outbox 를 지금 보낸다. 비어 있으면 요청하지 않는다. 던지지 않는다 */
export function sendReadOutbox(userId: string, options: { keepalive?: boolean } = {}): Promise<void> {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (!readOutboxRaw(userId)) return Promise.resolve();
  return serial(() => sendOutboxNow(userId, options.keepalive ?? false)).then(
    () => undefined,
    () => undefined,
  );
}

/** 로그인 사용자가 구간 끝까지 읽었다 — outbox 에 더하고 잠시 뒤 한 번에 보낸다 */
export function markReadForUser(userId: string, volume: string, start: number, end: number): void {
  writeOutbox(userId, withRange(parseStore(readOutboxRaw(userId)), volume, start, end));
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void sendReadOutbox(userId);
  }, SEND_DELAY_MS);
}

/** 아직 못 보낸 이 권의 범위 */
export function pendingRanges(raw: string | null, volume: string): readonly ReadRange[] {
  return parseStore(raw).ranges[volume] ?? [];
}

/** 서버 시각 문자열 → epoch ms. 시간대가 없으면 UTC 로 읽는다 */
function serverTime(value: string): number {
  return Date.parse(/[zZ]|[+-]\d{2}:?\d{2}$/.test(value) ? value : `${value}Z`);
}

async function uploadDeviceRanges(): Promise<number> {
  const raw = readDeviceRangesRaw();
  if (!raw) return 0;
  const items = toItems(parseStore(raw));
  if (items.length === 0) {
    clearDeviceRanges();
    return 0;
  }
  let result: SendResult;
  try {
    await libraryAPI.addReadRanges({ items });
    result = "saved";
  } catch (error) {
    result = isRetryable(error) ? "retry" : "failed";
  }
  if (result !== "retry") clearDeviceRanges();
  return result === "saved" ? items.length : 0;
}

async function uploadDeviceLast(): Promise<number> {
  const device = parseLastReading(readLastReadingRaw());
  if (!device) {
    if (readLastReadingRaw()) clearLastReading(); // 읽을 수 없는 값
    return 0;
  }
  let result: SendResult;
  let uploaded = false;
  try {
    const latest = (await libraryAPI.readingPositions(1)).items[0];
    // 계정이 비었으면 올린다. 계정 기록이 있으면 기기 값이 더 최근일 때만 — 시각이 없는 예전 기기 값은 올리지 않는다
    const isNewer = latest === undefined || (device.at !== undefined && device.at > serverTime(latest.updated_at));
    if (isNewer) {
      await libraryAPI.saveReadingPosition(device.volume, device.chunkIndex);
      uploaded = true;
    }
    result = "saved";
  } catch (error) {
    // 404(원문 공개가 끝난 권 등)는 다시 보내도 같다 — 지운다
    result = isRetryable(error) ? "retry" : "failed";
  }
  if (result !== "retry") clearLastReading();
  return uploaded ? 1 : 0;
}

/** 남은 outbox 와 비로그인 기기 값을 계정으로 보낸다. 올린 건수(다시 읽을지 판단). 던지지 않는다 */
export function flushReading(userId: string): Promise<number> {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  return serial(async () => {
    // outbox 결과는 READ_RANGES_SAVED_EVENT 로 화면 캐시에 바로 들어가 다시 읽을 필요가 없다
    await sendOutboxNow(userId, false);
    // 주인이 아직 이 계정이 아니면(로그인 정리 전·다른 계정 기기) 기기 값은 건드리지 않는다
    if (readDeviceOwner() !== userId) return 0;
    return (await uploadDeviceRanges()) + (await uploadDeviceLast());
  }).catch(() => 0);
}
