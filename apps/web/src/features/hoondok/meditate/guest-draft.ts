// 비로그인 네 단계 훈독의 탭 임시본. 진행의 원본은 화면 상태이고, 새로고침에 대비해 sessionStorage 에만 둔다
// (탭을 닫으면 사라진다 — localStorage 에 두지 않는다). 계정으로 넘기는 것은 간직하기 버튼(마침 시트·마친 화면)으로 시작한 로그인뿐이다 —
// 그 버튼이 같은 탭 sessionStorage 에 간직 표시를 남기고(OAuth 로 다른 주소를 거쳐 돌아와도 남는다), 로그인하면 레이아웃(prefs-sync.tsx)·/meditate 가
// 표시가 있을 때만 handoff.ts 로 한 번 넘기고 임시본과 표시를 함께 지운다. 다른 길로 로그인하면 넘기지 않고 임시본도 그대로 둔다.
// 넘길 수 있는 기간은 같은 훈독 날짜(open_date, 05시 경계)뿐이다 — 날짜가 바뀐 임시본은 서버도 409 로 거절한다.
// 키가 "hoondok:guest:" 로 시작해 로그아웃이 함께 지운다(clearGuestStorage). 기기 주인 정리(claimDeviceForUser)가 다른 탭 임시본을
// 지울 때도 이 임시본과 간직 표시는 남긴다 — 간직하기 버튼으로 시작한 로그인이면 같은 날 이 탭에서 하던 훈독을 로그인한 계정으로 넘긴다(QE).
// 그때는 같은 화면에서 적은 그날의 "오늘의 한 줄"도 함께 남겨 넘긴다(note/note-sync.ts 가 올린다).
// 저장소는 없거나 던질 수 있으므로(사생활 모드·차단) 모든 접근을 try/catch 로 감싸고, 실패해도 화면은 이어진다.

import { safeLocalStorage, safeSessionStorage, subscribeStorageEvent } from "@/lib/safe-storage";
import { formatKstDate } from "../today";
import { hasProgress, type Progress, parseProgress, readProgress } from "./progress";

export const GUEST_PREFIX = "hoondok:guest:";
const DRAFT_KEY = `${GUEST_PREFIX}meditate`;
const KEEP_KEY = `${GUEST_PREFIX}meditate-keep`;
/** 묵상 답(요약 물음) 중 로그인하러 떠나며 맡긴 글 — library/meditate-drafts.ts 가 쓰고 읽는다 */
export const ANSWER_DRAFTS_KEY = `${GUEST_PREFIX}meditate-answers`;
const CHANGE_EVENT = "hoondok:guest-meditate-change";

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

/** 로그인 뒤 계정으로 넘길 만한지 — 오늘 글(같은 open_date)·시작한 진행 */
export const canHandOff = (draft: GuestDraft | null, content: ContentRef): draft is GuestDraft =>
  isDraftFor(draft, content) && hasProgress(draft.progress);

/** 오늘 글을 받기 전(레이아웃)에 넘길 만한지 — 이 기기 시계의 훈독 날짜(05시 경계)와 같은 날·시작한 진행 */
export const canHandOffToday = (draft: GuestDraft | null, now: Date = new Date()): draft is GuestDraft =>
  draft !== null && draft.open_date === formatKstDate(now).iso && hasProgress(draft.progress);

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

/** 간직하기 버튼(마침 시트·마친 화면) — 로그인하고 돌아오면 이 탭의 임시본을 계정으로 넘기라는 표시 */
export function markKeepIntent(): void {
  try {
    safeSessionStorage()?.setItem(KEEP_KEY, "1");
  } catch {
    // 차단 — 로그인해도 넘기지 않는다(임시본은 이 탭에 남는다)
  }
}

/** 간직하기 버튼으로 로그인하러 갔는가. 읽기 실패는 false */
export function hasKeepIntent(): boolean {
  try {
    return safeSessionStorage()?.getItem(KEEP_KEY) === "1";
  } catch {
    return false;
  }
}

/** 간직하기로 시작한 로그인을 그만두었거나 다른 길로 로그인한다 — 임시본은 두고 표시만 지운다 */
export function clearKeepIntent(): void {
  try {
    safeSessionStorage()?.removeItem(KEEP_KEY);
  } catch {
    // 차단 — 표시도 남아 있지 않다
  }
}

/** 임시본을 지운다. 간직 표시도 함께 지운다 — 넘기고 나면 다음 로그인에서는 다시 넘기지 않는다 */
export function clearGuestDraft(): void {
  try {
    safeSessionStorage()?.removeItem(DRAFT_KEY);
    safeSessionStorage()?.removeItem(KEEP_KEY);
  } catch {
    // 차단 — 탭을 닫으면 어차피 사라진다
  }
  notify();
}

export const subscribeGuestDraft = subscribeStorageEvent(CHANGE_EVENT);

/** 비로그인 "오늘의 한 줄" 임시본 접두(뒤에 훈독 날짜) — note/note-sync.ts 가 쓰고 읽는다 */
export const GUEST_NOTE_PREFIX = `${GUEST_PREFIX}note:`;

/** 간직하기 버튼으로 시작한 로그인이고 오늘 훈독이면 그 화면에서 함께 적은 "오늘의 한 줄" 키. 아니면 null */
function keptNoteKey(): string | null {
  const draft = hasKeepIntent() ? readGuestDraft() : null;
  return canHandOffToday(draft) ? GUEST_NOTE_PREFIX + draft.open_date : null;
}

/**
 * 로그아웃 — 이 탭의 비로그인 임시본(hoondok:guest:*)을 모두 지운다.
 * keepMeditateDraft(기기 주인 정리)면 네 단계 임시본·간직 표시·맡긴 묵상 답을 남기고, 간직하기로 시작한 로그인이면 같은 날 한 줄도 남긴다.
 */
export function clearGuestStorage(options: { keepMeditateDraft?: boolean } = {}): void {
  const store = safeSessionStorage();
  if (!store) return;
  try {
    const kept = options.keepMeditateDraft ? [DRAFT_KEY, KEEP_KEY, ANSWER_DRAFTS_KEY, keptNoteKey()] : [];
    const names: string[] = [];
    for (let i = 0; i < store.length; i += 1) {
      const name = store.key(i);
      if (name?.startsWith(GUEST_PREFIX) && !kept.includes(name)) names.push(name);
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
