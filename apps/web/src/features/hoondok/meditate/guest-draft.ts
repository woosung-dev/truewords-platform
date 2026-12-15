// 비로그인 네 단계 훈독의 탭 임시본. 진행의 원본은 화면 상태이고, 새로고침에 대비해 sessionStorage 에만 둔다
// (탭을 닫으면 사라진다 — localStorage 에 두지 않는다). 로그인하면 handoff.ts 가 이 임시본을 계정으로 한 번 넘기고 지운다.
// 키가 "hoondok:guest:" 로 시작해 로그아웃이 함께 지운다(clearGuestStorage). 기기 주인 정리(claimDeviceForUser)가 다른 탭 임시본을
// 지울 때도 이 임시본은 남긴다 — 마친 뒤 '로그인하고 남기기'를 눌러 본인이 넘기기로 고른 값이다.
// 저장소는 없거나 던질 수 있으므로(사생활 모드·차단) 모든 접근을 try/catch 로 감싸고, 실패해도 화면은 이어진다.

import { safeLocalStorage, safeSessionStorage } from "@/lib/safe-storage";
import { hasProgress, type Progress, parseProgress, readProgress } from "./progress";

export const GUEST_PREFIX = "hoondok:guest:";
const DRAFT_KEY = `${GUEST_PREFIX}meditate`;
const CHANGE_EVENT = "hoondok:guest-meditate-change";
/** 로그인하러 갔다 돌아오기까지 넉넉히 잡은 시간. 이보다 오래된 임시본은 넘기지 않는다 */
export const DRAFT_TTL_MS = 2 * 60 * 60 * 1000;

export type GuestDraft = { content_id: string; open_date: string; progress: Progress; saved_at: number };
type ContentRef = { id: string; open_date: string };

function notify(): void {
  try {
    window.dispatchEvent(new Event(CHANGE_EVENT));
  } catch {
    // SSR·구형 환경
  }
}

/** useSyncExternalStore 스냅샷용 원문. 읽기 실패는 null */
export function readGuestDraftRaw(): string | null {
  try {
    return safeSessionStorage()?.getItem(DRAFT_KEY) ?? null;
  } catch {
    return null;
  }
}

export function parseGuestDraft(raw: string | null): GuestDraft | null {
  if (!raw) return null;
  try {
    const data: unknown = JSON.parse(raw);
    if (typeof data !== "object" || data === null) return null;
    const record = data as Record<string, unknown>;
    const { content_id, open_date, saved_at } = record;
    if (typeof content_id !== "string" || typeof open_date !== "string" || typeof saved_at !== "number") return null;
    return { content_id, open_date, saved_at, progress: readProgress(record.progress) };
  } catch {
    return null;
  }
}

export const readGuestDraft = (): GuestDraft | null => parseGuestDraft(readGuestDraftRaw());

/** 같은 날 같은 글의 임시본인지 */
export const isDraftFor = (draft: GuestDraft | null, content: ContentRef): draft is GuestDraft =>
  draft !== null && draft.content_id === content.id && draft.open_date === content.open_date;

/** 로그인 뒤 계정으로 넘길 만한지 — 같은 글·두 시간 안·시작한 진행 */
export const canHandOff = (draft: GuestDraft | null, content: ContentRef, now = Date.now()): draft is GuestDraft =>
  isDraftFor(draft, content) &&
  now - draft.saved_at >= 0 &&
  now - draft.saved_at < DRAFT_TTL_MS &&
  hasProgress(draft.progress);

export function writeGuestDraft(content: ContentRef, progress: Progress): boolean {
  let saved = false;
  try {
    const draft: GuestDraft = { content_id: content.id, open_date: content.open_date, progress, saved_at: Date.now() };
    safeSessionStorage()?.setItem(DRAFT_KEY, JSON.stringify(draft));
    saved = true;
  } catch {
    // 용량·차단 — 화면 상태는 그대로 이어진다. 적은 글을 로그로 보내지 않는다.
  }
  notify();
  return saved;
}

export function clearGuestDraft(): void {
  try {
    safeSessionStorage()?.removeItem(DRAFT_KEY);
  } catch {
    // 차단 — 탭을 닫으면 어차피 사라진다
  }
  notify();
}

export function subscribeGuestDraft(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** 로그아웃 — 이 탭의 비로그인 임시본(hoondok:guest:*)을 모두 지운다 */
export function clearGuestStorage(options: { keepMeditateDraft?: boolean } = {}): void {
  const store = safeSessionStorage();
  if (!store) return;
  try {
    const names: string[] = [];
    for (let i = 0; i < store.length; i += 1) {
      const name = store.key(i);
      if (options.keepMeditateDraft && name === DRAFT_KEY) continue;
      if (name?.startsWith(GUEST_PREFIX)) names.push(name);
    }
    for (const name of names) store.removeItem(name);
  } catch {
    // 차단 — 탭을 닫으면 사라진다
  }
  notify();
}

// --- 예전 기기 진행(localStorage "hoondok:meditate:v2:{공개 날짜}:{글 id}"). 이 기기에는 하루치만 있었다.
const LEGACY_PREFIX = "hoondok:meditate:";
const legacyKey = (content: ContentRef) => `${LEGACY_PREFIX}v2:${content.open_date}:${content.id}`;

/** 오늘 글의 예전 기기 진행. 없거나 시작 전이면 null */
export function readLegacyProgress(content: ContentRef): Progress | null {
  try {
    const raw = safeLocalStorage()?.getItem(legacyKey(content)) ?? null;
    const progress = parseProgress(raw);
    return raw && hasProgress(progress) ? progress : null;
  } catch {
    return null;
  }
}

/** 예전 기기 진행 키(hoondok:meditate:*)를 모두 지운다 */
export function clearLegacyProgress(): void {
  const store = safeLocalStorage();
  if (!store) return;
  try {
    const names: string[] = [];
    for (let i = 0; i < store.length; i += 1) {
      const name = store.key(i);
      if (name?.startsWith(LEGACY_PREFIX)) names.push(name);
    }
    for (const name of names) store.removeItem(name);
  } catch {
    // 차단 — 다음 진입 때 다시 지운다
  }
}
