// 한 줄 보내기 순서·보낼 곳 (API-HD-113·115). 원본은 계정(서버)이고, 이 파일은 서버에 닿기 전의 글을 잃지 않게 붙잡아 둔다.
// - 로그인: 보낼 글을 먼저 outbox(localStorage, 사용자별 키)에 적고 보낸다. 성공하면 지우고, 네트워크·5xx 실패는 남겨 다음 진입·online 때 다시 보낸다.
// - 비로그인: 탭 임시본(sessionStorage "hoondok:guest:", 탭을 닫으면 사라진다). 로그인하면 계정으로 한 번 넘긴다.
// - 예전 기기 값(localStorage hoondok:note:*·hoondok:personal:note): 로그인하면 한 번 올리고 성공한 키만 지운다.
// - 탭 임시본·예전 기기 값은 이 계정이 기기 주인일 때만 올린다(identity/device-owner — 다른 계정 값이 섞이지 않게).
// 넘기기·예전 값 올리기는 keep_existing 이라 서버에 그날 한 줄이 이미 있으면 서버 것이 남는다.
// 모든 보내기는 한 줄로 세워(serial) 늦게 끝난 옛 글이 새 글을 덮지 않게 한다. 글 내용은 로그·오류 수집에 싣지 않는다.
import { readDeviceOwner } from "@/features/identity/device-owner";
import { safeLocalStorage, safeSessionStorage } from "@/lib/safe-storage";
import { isUuid } from "@/lib/uuid";
import { isRetryable } from "../api-errors";
import { GUEST_NOTE_PREFIX, GUEST_PREFIX } from "../meditate/guest-draft";
import { NOTE_KEY as LEGACY_PRAY_KEY, NOTE_MAX_LENGTH, parseNote } from "../personal/storage";
import { createSerial } from "../serial";
import { notesAPI } from "./notes-api";
import { NOTE_MAX, readAllNotes, writeNote as writeLegacyNote } from "./storage";

/** replaces 는 같은 자리에서 고치기 전에 이미 남긴 한 줄의 id — 새 글을 남긴 뒤 지운다 */
export type PrayDraft = { id: string; note_date: string; card_id: string | null; text: string; replaces?: string };
type Outbox = { daily: Record<string, string>; pray: PrayDraft[] };

/** 한 번 보낸 결과. retry 는 outbox 에 남아 나중에 다시 보낸다 */
export type SendResult = "saved" | "retry" | "failed";

/** 비로그인 화면의 안내. 다른 계정이 쓰던 기기거나 이미 있던 계정으로 처음 들어오면 섞이지 않게 지운다(identity/device-owner.ts) */
export const GUEST_MOVE_TEXT = "새로 가입하거나 이 기기에서 쓰던 계정으로 로그인할 때만 옮겨져요.";

const OUTBOX_PREFIX = "hoondok:outbox:notes:";
const GUEST_PRAY_KEY = `${GUEST_PREFIX}pray`;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const asUuid = (value: unknown): string | null => (typeof value === "string" && isUuid(value) ? value : null);

export function newNoteId(): string {
  return crypto.randomUUID();
}

function readJson(store: Storage | null, key: string): unknown {
  try {
    const raw = store?.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeJson(store: Storage | null, key: string, value: unknown): void {
  try {
    store?.setItem(key, JSON.stringify(value));
  } catch {
    // 용량·차단 — 화면 상태는 남아 있다
  }
}

function removeKey(store: Storage | null, key: string): void {
  try {
    store?.removeItem(key);
  } catch {
    // 차단
  }
}

function parsePray(value: unknown): PrayDraft | null {
  if (typeof value !== "object" || value === null) return null;
  const item = value as Record<string, unknown>;
  const id = asUuid(item.id);
  if (!id || typeof item.note_date !== "string" || typeof item.text !== "string") return null;
  const replaces = asUuid(item.replaces);
  return {
    id,
    note_date: item.note_date,
    card_id: asUuid(item.card_id),
    text: item.text.slice(0, NOTE_MAX_LENGTH),
    ...(replaces && { replaces }),
  };
}

function parsePrayList(value: unknown): PrayDraft[] {
  return Array.isArray(value) ? value.map(parsePray).filter((item): item is PrayDraft => item !== null) : [];
}

// --- outbox (로그인, 사용자별)
const outboxKey = (userId: string) => OUTBOX_PREFIX + userId;

export function readNoteOutbox(userId: string): Outbox {
  const data = readJson(safeLocalStorage(), outboxKey(userId));
  const box = typeof data === "object" && data !== null ? (data as Record<string, unknown>) : {};
  const daily: Record<string, string> = {};
  if (typeof box.daily === "object" && box.daily !== null) {
    for (const [date, text] of Object.entries(box.daily)) {
      if (DATE.test(date) && typeof text === "string") daily[date] = text.slice(0, NOTE_MAX);
    }
  }
  return { daily, pray: parsePrayList(box.pray) };
}

function writeOutbox(userId: string, box: Outbox): void {
  if (Object.keys(box.daily).length === 0 && box.pray.length === 0) removeKey(safeLocalStorage(), outboxKey(userId));
  else writeJson(safeLocalStorage(), outboxKey(userId), box);
}

// 보내기 줄. 앞 작업이 실패해도 다음 작업은 돈다
const serial = createSerial();

function outcome(error: unknown): SendResult {
  return isRetryable(error) ? "retry" : "failed";
}

async function sendDaily(userId: string, date: string): Promise<SendResult> {
  const text = readNoteOutbox(userId).daily[date];
  if (text === undefined) return "saved";
  let result: SendResult;
  try {
    await notesAPI.saveDaily(date, { text });
    result = "saved";
  } catch (error) {
    result = outcome(error);
  }
  // 보내는 동안 더 새 글이 적혔으면 그 글은 남겨 다음 차례에 보낸다
  const box = readNoteOutbox(userId);
  if (result !== "retry" && box.daily[date] === text) {
    delete box.daily[date];
    writeOutbox(userId, box);
  }
  return result;
}

/** 새 글을 먼저 남기고 고치기 전 글을 지운다 — 중간에 끊겨도 글이 사라지지 않는다. 다시 보내도 같은 id 라 한 건이다 */
async function addPray({ replaces, ...note }: PrayDraft): Promise<void> {
  await notesAPI.addPray(note);
  if (!replaces) return;
  try {
    await notesAPI.remove(replaces);
  } catch (error) {
    // 이미 없으면(404) 끝난 것이다. 연결 문제만 다음에 다시 보낸다
    if (isRetryable(error)) throw error;
  }
}

async function sendPray(userId: string, id: string): Promise<SendResult> {
  const item = readNoteOutbox(userId).pray.find((draft) => draft.id === id);
  if (!item) return "saved";
  let result: SendResult;
  try {
    await addPray(item);
    result = "saved";
  } catch (error) {
    result = outcome(error);
  }
  if (result !== "retry") {
    const box = readNoteOutbox(userId);
    writeOutbox(userId, { ...box, pray: box.pray.filter((draft) => draft.id !== id) });
  }
  return result;
}

/** 계정에서 그날 한 줄을 지웠을 때 아직 못 보낸 같은 날 글이 다시 올라가지 않게 outbox 에서 뺀다 */
export function dropDailyOutbox(userId: string, date: string): void {
  const box = readNoteOutbox(userId);
  if (!(date in box.daily)) return;
  delete box.daily[date];
  writeOutbox(userId, box);
}

/** 로그인 사용자의 오늘의 한 줄 저장. 먼저 outbox 에 적어 두므로 보내는 중 탭이 닫혀도 다음 진입 때 보낸다 */
export function saveDailyNote(userId: string, date: string, text: string): Promise<SendResult> {
  const box = readNoteOutbox(userId);
  box.daily[date] = text.slice(0, NOTE_MAX);
  writeOutbox(userId, box);
  return serial(() => sendDaily(userId, date));
}

/** 로그인 사용자의 마음 한 장 한 줄. id 는 이 기기에서 정해 재전송이 겹치지 않는다 */
export function savePrayNote(userId: string, draft: PrayDraft): Promise<SendResult> {
  const box = readNoteOutbox(userId);
  // 아직 못 보낸 앞 글은 보내지 않는다. 이미 보내는 중일 수 있어 replaces 는 그대로 둔다
  const others = box.pray.filter((item) => item.id !== draft.id && item.id !== draft.replaces);
  writeOutbox(userId, { ...box, pray: [...others, draft] });
  return serial(() => sendPray(userId, draft.id));
}

// --- 비로그인 탭 임시본
export function readGuestDaily(date: string): string {
  try {
    return (safeSessionStorage()?.getItem(GUEST_NOTE_PREFIX + date) ?? "").slice(0, NOTE_MAX);
  } catch {
    return "";
  }
}

export function writeGuestDaily(date: string, text: string): void {
  const value = text.slice(0, NOTE_MAX);
  try {
    if (value) safeSessionStorage()?.setItem(GUEST_NOTE_PREFIX + date, value);
    else safeSessionStorage()?.removeItem(GUEST_NOTE_PREFIX + date);
  } catch {
    // 차단 — 화면의 입력값은 그대로 둔다
  }
}

export function addGuestPray({ replaces, ...note }: PrayDraft): void {
  const list = parsePrayList(readJson(safeSessionStorage(), GUEST_PRAY_KEY));
  writeJson(safeSessionStorage(), GUEST_PRAY_KEY, [...list.filter((item) => item.id !== replaces), note]);
}

function guestDailyDates(): string[] {
  const store = safeSessionStorage();
  const dates: string[] = [];
  try {
    for (let i = 0; i < (store?.length ?? 0); i += 1) {
      const key = store?.key(i);
      const date = key?.startsWith(GUEST_NOTE_PREFIX) ? key.slice(GUEST_NOTE_PREFIX.length) : "";
      if (DATE.test(date)) dates.push(date);
    }
  } catch {
    // 차단
  }
  return dates;
}

// --- 로그인 뒤 한 번: 탭 임시본·예전 기기 값을 계정으로
async function keepDaily(date: string, text: string): Promise<SendResult> {
  if (!text.trim()) return "saved";
  try {
    await notesAPI.saveDaily(date, { text, keep_existing: true });
    return "saved";
  } catch (error) {
    return outcome(error);
  }
}

async function addOnce(draft: PrayDraft): Promise<SendResult> {
  try {
    // 같은 id 를 다시 보내면 서버가 처음 것을 돌려준다 — 응답을 못 받고 다시 보내도 한 건이다
    await notesAPI.addPray(draft);
    return "saved";
  } catch (error) {
    return outcome(error);
  }
}

/** 예전 마음 한 장 한 줄. 다시 시도해도 한 건이 되게 처음 정한 id 를 값에 적어 둔다 */
function legacyPray(): PrayDraft | null {
  const store = safeLocalStorage();
  const data = readJson(store, LEGACY_PRAY_KEY);
  if (typeof data !== "object" || data === null) return null;
  const note = parseNote(JSON.stringify(data));
  if (!note?.text.trim() || !DATE.test(note.date)) return null;
  let id = asUuid((data as Record<string, unknown>).uploadId);
  if (!id) {
    id = newNoteId();
    writeJson(store, LEGACY_PRAY_KEY, { ...data, uploadId: id });
  }
  return { id, note_date: note.date, card_id: asUuid(note.cardId), text: note.text.trim() };
}

async function handOff(userId: string): Promise<number> {
  let moved = 0;
  const box = readNoteOutbox(userId);
  for (const date of Object.keys(box.daily)) if ((await sendDaily(userId, date)) === "saved") moved += 1;
  for (const draft of box.pray) if ((await sendPray(userId, draft.id)) === "saved") moved += 1;
  // 주인이 아직 이 계정이 아니면(로그인 정리 전·다른 계정 기기) 비로그인 값은 건드리지 않는다
  if (readDeviceOwner() !== userId) return moved;

  // 탭 임시본: 실패해도 다시 보낼 수 없는 것(422 등)은 버린다 — 탭을 닫으면 어차피 사라진다
  for (const date of guestDailyDates()) {
    const result = await keepDaily(date, readGuestDaily(date));
    if (result !== "retry") writeGuestDaily(date, "");
    if (result === "saved") moved += 1;
  }
  const guestPray = parsePrayList(readJson(safeSessionStorage(), GUEST_PRAY_KEY));
  const left: PrayDraft[] = [];
  for (const draft of guestPray) {
    const result = await addOnce(draft);
    if (result === "retry") left.push(draft);
    if (result === "saved") moved += 1;
  }
  if (guestPray.length > 0) {
    if (left.length > 0) writeJson(safeSessionStorage(), GUEST_PRAY_KEY, left);
    else removeKey(safeSessionStorage(), GUEST_PRAY_KEY);
  }

  // 예전 기기 값: 성공한 키만 지운다
  for (const note of readAllNotes()) {
    if ((await keepDaily(note.date, note.text)) === "saved") {
      writeLegacyNote(note.date, "");
      moved += 1;
    }
  }
  const pray = legacyPray();
  if (pray && (await addOnce(pray)) === "saved") {
    removeKey(safeLocalStorage(), LEGACY_PRAY_KEY);
    moved += 1;
  }
  return moved;
}

/** 남은 outbox·탭 임시본·예전 기기 값을 계정으로 보낸다. 올린 건수(다시 읽을지 판단). 던지지 않는다 */
export function flushNotes(userId: string): Promise<number> {
  return serial(() => handOff(userId)).catch(() => 0);
}
