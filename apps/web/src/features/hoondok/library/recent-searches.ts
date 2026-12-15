import { readDeviceOwner } from "@/features/identity/device-owner";
import { safeLocalStorage, safeSessionStorage } from "@/lib/safe-storage";
import { GUEST_PREFIX } from "../meditate/guest-draft";
import { isRetryable } from "../meditate/use-meditate-record";
import { libraryAPI } from "./api";

// SCR-PWA-008 최근 검색. 로그인하면 계정에 둔다(API-HD-122~125, use-recent-searches.ts) — 기기에는 남기지 않는다(공용 컴퓨터).
// 이 파일은 비로그인 탭 임시본(sessionStorage, 탭을 닫으면 사라진다)과 로그인 뒤 한 번 올리기를 맡는다.
// 검색어는 로그·오류 수집에 싣지 않는다. 저장소는 없거나 던질 수 있으므로 모든 접근을 try/catch 로 감싼다.

const GUEST_KEY = `${GUEST_PREFIX}search:recent`;
/** 예전 기기 값(localStorage). 로그인하면 계정으로 한 번 올리고 지운다 */
const LEGACY_KEY = "hoondok:search:recent";
// 다른 화면(질문 기록·오늘의 한 줄)의 이벤트와 분리한다.
const CHANGE_EVENT = "hoondok:search-recent-change";

/** 보관 상한 — 계정(API-HD-122)과 같다. 넘으면 오래된 것부터 버린다(배열 앞이 최신). */
export const RECENT_MAX = 10;
/** 검색어 길이 상한 — 검색 입력·서버와 같다 */
const QUERY_MAX = 200;

/** SSR·저장소 없음의 스냅샷. useSyncExternalStore 가 같은 참조를 봐야 한다. */
export const EMPTY_RECENT: readonly string[] = [];

function readRaw(store: Storage | null, key: string): string | null {
  try {
    return store?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function parse(raw: string | null): string[] {
  if (!raw) return EMPTY_RECENT as string[];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return EMPTY_RECENT as string[];
    // 깨진 항목이 섞여도 화면이 죽지 않게 문자열만 남긴다.
    const items = parsed
      .filter((item): item is string => typeof item === "string")
      .map((item) => item.trim())
      .filter((item) => item !== "" && item.length <= QUERY_MAX);
    return [...new Set(items)].slice(0, RECENT_MAX);
  } catch {
    return EMPTY_RECENT as string[];
  }
}

// 저장된 문자열이 그대로면 같은 배열을 돌려줘야 useSyncExternalStore 가 무한 렌더하지 않는다.
let snapshot: { raw: string | null; items: string[] } = { raw: null, items: EMPTY_RECENT as string[] };

/** 비로그인 탭의 최근 검색 */
export function readRecentSearches(): string[] {
  const raw = readRaw(safeSessionStorage(), GUEST_KEY);
  if (raw !== snapshot.raw) snapshot = { raw, items: parse(raw) };
  return snapshot.items;
}

function notify(): void {
  try {
    window.dispatchEvent(new Event(CHANGE_EVENT));
  } catch {
    // SSR·구형 환경
  }
}

function writeAll(items: string[]): void {
  try {
    const store = safeSessionStorage();
    if (items.length === 0) store?.removeItem(GUEST_KEY);
    else store?.setItem(GUEST_KEY, JSON.stringify(items.slice(0, RECENT_MAX)));
  } catch {
    // 저장 실패(용량 초과·차단)해도 화면의 값은 그대로 둔다
  }
  notify();
}

/** 검색어를 맨 앞에 넣는다. 같은 말은 한 번만 남고 빈 말은 무시한다. */
export function appendRecentSearch(query: string): void {
  const text = query.trim();
  if (!text) return;
  writeAll([text, ...readRecentSearches().filter((old) => old !== text)]);
}

export function removeRecentSearch(query: string): void {
  writeAll(readRecentSearches().filter((old) => old !== query));
}

export function clearRecentSearches(): void {
  writeAll([]);
}

/** useSyncExternalStore 용 구독 — 같은 탭의 쓰기. sessionStorage 는 탭마다 따로라 다른 탭을 듣지 않는다. */
export function subscribeRecentSearches(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => window.removeEventListener(CHANGE_EVENT, onChange);
}

/**
 * 로그인 뒤 한 번: 이 탭 임시본과 예전 기기 값을 계정으로 올리고 지운다(최근 것이 앞).
 * 이 계정이 기기 주인일 때만 올린다(앞 사람 검색어가 다른 계정에 들어가지 않게).
 * 네트워크·5xx 실패면 남겨 다음 진입 때 다시 올린다. 올렸으면 true(목록을 다시 읽을지 판단).
 */
export async function uploadDeviceRecentSearches(userId: string): Promise<boolean> {
  if (readDeviceOwner() !== userId) return false;
  const guestRaw = readRaw(safeSessionStorage(), GUEST_KEY);
  const legacyRaw = readRaw(safeLocalStorage(), LEGACY_KEY);
  if (guestRaw === null && legacyRaw === null) return false;
  const queries = [...new Set([...parse(guestRaw), ...parse(legacyRaw)])].slice(0, RECENT_MAX);
  const clear = () => {
    try {
      safeLocalStorage()?.removeItem(LEGACY_KEY);
    } catch {
      // 차단
    }
    writeAll([]);
  };
  if (queries.length === 0) {
    clear();
    return false;
  }
  try {
    await libraryAPI.addRecentSearches(queries);
  } catch (error) {
    if (!isRetryable(error)) clear();
    return false;
  }
  clear();
  return true;
}
