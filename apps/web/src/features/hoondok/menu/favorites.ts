// 전체 메뉴의 즐겨찾기. 로그인하면 계정에 둔다(API-HD-120·121, prefs/account-prefs.ts). 비로그인일 때만 이 기기의 localStorage 한 키에 둔다.
// 책(works) 핀은 로그인해야 켠다 — 서고·전체 메뉴 화면이 비로그인 핀을 막고 옛 기기 핀은 감춘다. 기기 값은 로그인 뒤 계정으로 올라간다.
// 저장소는 없거나 던질 수 있으므로(사생활 모드·차단) 모든 접근을 try/catch 로 감싼다. 순서는 추가한 순서다.
import { useSyncExternalStore } from "react";
import { safeLocalStorage as storage } from "@/lib/safe-storage";
import {
  EMPTY_FAVORITES,
  type Favorites,
  type FavoriteWork,
  FAVORITES_DEVICE_KEY as KEY,
  readAccountPrefs,
  subscribeAccountPrefs,
  toFavorites,
  updateAccountPrefs,
  WORKS_MAX,
} from "../prefs/account-prefs";

export { EMPTY_FAVORITES, type Favorites, type FavoriteWork };

/** 즐겨찾기 저작물 상한 — 계정 저장 상한과 같다. 넘는 핀은 보내기 전에 잘려 말없이 사라지므로 켜기 전에 막는다 */
export const FAVORITE_WORKS_MAX = WORKS_MAX;

const CHANGE_EVENT = "hoondok:favorites-change";

/** 저장값 검증. 모양이 틀린 항목은 버리고 나머지는 살린다 — 한 칸이 깨져도 전체를 잃지 않는다. */
export function parseFavorites(raw: string | null): Favorites {
  if (!raw) return EMPTY_FAVORITES;
  try {
    return toFavorites(JSON.parse(raw));
  } catch {
    return EMPTY_FAVORITES;
  }
}

function readRaw(): string | null {
  try {
    return storage()?.getItem(KEY) ?? null;
  } catch {
    return null;
  }
}

// useSyncExternalStore 는 같은 값이면 같은 객체를 돌려받아야 한다 — 원문 문자열이 같으면 파싱 결과를 재사용한다.
let cachedRaw: string | null = null;
let cachedValue: Favorites = EMPTY_FAVORITES;

export function readFavorites(): Favorites {
  const account = readAccountPrefs();
  if (account) return account.favorites;
  const raw = readRaw();
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedValue = parseFavorites(raw);
  }
  return cachedValue;
}

export function writeFavorites(next: Favorites): void {
  if (updateAccountPrefs({ favorites: next })) return;
  try {
    const store = storage();
    if (next.menu.length === 0 && next.works.length === 0) store?.removeItem(KEY);
    else store?.setItem(KEY, JSON.stringify(next));
  } catch {
    // 저장 실패(용량·차단)해도 화면은 멈추지 않는다 — 다음 읽기에서 이전 값으로 돌아간다
  }
  try {
    window.dispatchEvent(new Event(CHANGE_EVENT));
  } catch {
    // SSR·구형 환경
  }
}

export function toggleMenuFavorite(id: string): void {
  const current = readFavorites();
  const menu = current.menu.includes(id) ? current.menu.filter((item) => item !== id) : [...current.menu, id];
  writeFavorites({ ...current, menu });
}

/**
 * 켜거나 끈다. 상한에 닿았으면 켜지 않고 false 를 돌려준다 — 끄기는 언제나 된다.
 * shelfSeries 는 지금 서고에 있는 저작물 series 다(서고 목록을 받은 뒤에만 넘긴다). 있으면 그 안의 핀만 세고,
 * 새 핀을 켤 때 서고에서 빠진 옛 핀을 함께 정리한다. 없으면(받기 전·실패) 정리하지 않고 저장된 핀을 모두 센다.
 */
export function toggleWorkFavorite(work: FavoriteWork, shelfSeries?: ReadonlySet<string>): boolean {
  const current = readFavorites();
  const isSaved = current.works.some((item) => item.series === work.series);
  if (isSaved) {
    writeFavorites({ ...current, works: current.works.filter((item) => item.series !== work.series) });
    return true;
  }
  const kept = shelfSeries ? current.works.filter((item) => shelfSeries.has(item.series)) : current.works;
  if (kept.length >= FAVORITE_WORKS_MAX) return false;
  writeFavorites({ ...current, works: [...kept, { series: work.series, title: work.title }] });
  return true;
}

/** 서고 목록 응답에서 정리 기준 집합을 만든다. 성공한 응답에 저작물 목록이 있을 때만 — 아니면 정리하지 않는다 */
export function shelfSeriesOf(
  isSuccess: boolean,
  works: readonly { series: string }[] | undefined,
): ReadonlySet<string> | undefined {
  return isSuccess && works ? new Set(works.map((work) => work.series)) : undefined;
}

/** 같은 탭의 쓰기·계정 설정 바뀜과 다른 탭의 storage 이벤트를 함께 듣는다 */
function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange);
  const unsubscribe = subscribeAccountPrefs(onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    unsubscribe();
  };
}

export function useFavorites(): Favorites {
  return useSyncExternalStore(subscribe, readFavorites, () => EMPTY_FAVORITES);
}
