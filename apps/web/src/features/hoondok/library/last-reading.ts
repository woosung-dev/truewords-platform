// 이어 읽기는 기기에 마지막 volume·원문 구간 첫 단락만 남긴다. 본문·검색어·계정 정보는 저장하지 않는다.
// 구간 경계는 목차에 따라 서버가 정하므로 구간 번호가 아니라 청크 번호(chunk_index)를 남긴다.
const KEY = "hoondok:read:last";
const CHANGE_EVENT = "hoondok:last-reading-change";
/** 예전 저장값 `{ page }` 은 청크 20개씩 고정 구간이었다 — 그 구간 첫 단락으로 읽는다. */
const LEGACY_PAGE_SIZE = 20;
export type LastReading = { volume: string; chunkIndex: number };

export function readLastReadingRaw(): string | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}
export function parseLastReading(raw: string | null): LastReading | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null || !("volume" in value)) return null;
    if (typeof value.volume !== "string" || !value.volume.trim()) return null;
    if ("chunk_index" in value) {
      const index = value.chunk_index;
      if (typeof index !== "number" || !Number.isSafeInteger(index) || index < 0) return null;
      return { volume: value.volume, chunkIndex: index };
    }
    if (!("page" in value)) return null;
    const page = value.page;
    if (typeof page !== "number" || !Number.isSafeInteger(page) || page < 1) return null;
    return { volume: value.volume, chunkIndex: (page - 1) * LEGACY_PAGE_SIZE };
  } catch {
    return null;
  }
}
export function writeLastReading(reading: LastReading): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ volume: reading.volume, chunk_index: reading.chunkIndex }));
    window.dispatchEvent(new Event(CHANGE_EVENT));
  } catch {
    /* 저장소가 차단돼도 원문 읽기는 계속한다. */
  }
}
export function subscribeLastReading(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}
