// 맞춤 첫 말씀 답(관심 주제·요즘 마음·읽는 때·분량)의 계정 저장 (API-HD-126~128). 로그인하면 원본은 계정이다.
// - 화면은 캐시(localStorage hoondok:personal:account:{userId})를 읽는다. 새로 열 때 깜빡임을 막는 용도이고 서버 값이 오면 덮는다.
// - 고른 답은 캐시에 바로 반영하고 보낼 몫(outbox hoondok:outbox:personal:{userId})에 마지막 값 하나만 두었다가 잠시 뒤 PUT 한다.
//   비우면 DELETE 를 보낸다. 네트워크·5xx 실패는 남겨 다음 진입·online 때 다시 보낸다. 사용은 막지 않는다.
// - 비로그인 답(hoondok:personal:answers)은 로그인 뒤 한 번 source=device 로 올리고 지운다 — 계정에 답이 있으면 계정 값이 이긴다.
//   올리기 전에는 그 기기 값을 화면에 그대로 보인다(가입 직후 방금 고른 답이 사라져 보이지 않게).
// - 로그아웃·세션 만료가 확인되면 캐시와 outbox 를 함께 지운다(clearPersonalCache) — 신앙·마음 값이라 다음 사람 기기에 남기지 않는다.
// 책갈피 고르기 계산(pick.ts)은 지금처럼 기기에서 한다. 모든 보내기는 한 줄로 세운다(serial).
import { readDeviceOwner } from "@/features/identity/device-owner";
import { localKeysWithPrefix, safeLocalStorage } from "@/lib/safe-storage";
import { isRetryable } from "../api-errors";
import { createSerial } from "../serial";
import { type AccountAnswers, type PersonalAnswersPut, personalAPI } from "./personal-api";
import {
  ANSWERS_KEY,
  clearAnswers,
  EMPTY_ANSWERS,
  hasAnswers,
  notifyPersonal,
  type PersonalAnswers,
  parseAnswers,
  readAnswers,
  readRaw,
  writeAnswers,
} from "./storage";
import { ACCOUNT_WEEKLY_PICK_PREFIX, LEGACY_ACCOUNT_DAILY_PICK_PREFIX } from "./weekly-pick";

const CACHE_PREFIX = "hoondok:personal:account:";
const OUTBOX_PREFIX = "hoondok:outbox:personal:";
/** outbox 에 이 값이 있으면 지우기(DELETE)를 보낸다 */
const CLEAR_MARK = "clear";
/** 마지막으로 바꾼 뒤 이만큼 조용하면 보낸다 */
export const PERSONAL_SEND_DELAY_MS = 800;

const cacheKey = (userId: string) => CACHE_PREFIX + userId;
const outboxKey = (userId: string) => OUTBOX_PREFIX + userId;

function setRaw(key: string, value: string): void {
  try {
    safeLocalStorage()?.setItem(key, value);
  } catch {
    // 용량·차단 — 화면 값은 이번 탭에서만 남는다
  }
}

function removeKeys(keys: readonly string[]): void {
  try {
    for (const key of keys) safeLocalStorage()?.removeItem(key);
  } catch {
    // 차단
  }
}

/** 저장 모양(storage.ts parseAnswers 가 읽는 모양)으로. 모르는 값은 parseAnswers 가 버린다 */
function serialize(answers: Partial<PersonalAnswers>): string {
  return JSON.stringify(parseAnswers(JSON.stringify({ ...EMPTY_ANSWERS, ...answers })));
}

function fromServer(server: AccountAnswers): string {
  return serialize({
    interests: server.interests,
    moods: server.moods,
    readingTime: server.reading_time,
    readingLength: server.reading_length,
  });
}

/** PUT 본문 — 서버 목록의 고정 키만 남는다(parseAnswers 로 거른 값) */
function toBody(raw: string, source: "user" | "device"): PersonalAnswersPut {
  const answers = parseAnswers(raw);
  return {
    interests: answers.interests as PersonalAnswersPut["interests"],
    moods: answers.moods as PersonalAnswersPut["moods"],
    reading_time: answers.readingTime as PersonalAnswersPut["reading_time"],
    reading_length: answers.readingLength as PersonalAnswersPut["reading_length"],
    source,
  };
}

// --- 지금 화면이 보는 계정
// undefined = 아직 확인 전. 기기 주인의 캐시가 있으면 그것을 먼저 보여 새로 열 때 깜빡이지 않게 한다
let activeUser: string | null | undefined;

function currentUser(): string | null {
  if (activeUser !== undefined) return activeUser;
  const owner = readDeviceOwner();
  return owner && readRaw(cacheKey(owner)) !== "" ? owner : null;
}

/** 로그인 확인 결과를 알린다. null 이면 비로그인(기기 값) */
export function setPersonalUser(userId: string | null): void {
  if (activeUser === userId) return;
  activeUser = userId;
  loadedUser = null;
  notifyPersonal();
}

// 이번 세션에 서버 답을 받아 캐시에 둔 계정. 이번 주 말씀 카드 고정(weekly-pick.ts)은 이 값이 지금 계정일 때만 적는다 —
// 예전 캐시·빈 답으로 고른 장이 한 주 내내 남지 않게.
let loadedUser: string | null = null;

/** 서버 답을 받아 둔 계정 id(useSyncExternalStore 스냅샷). 아직이면 null */
export function readPersonalLoadedUser(): string | null {
  return loadedUser;
}

/** 지금 화면에 보일 답의 원문(useSyncExternalStore 스냅샷 — 문자열이라 값 비교가 된다).
 *  로그인: 계정 캐시 → (아직 못 올린) 이 계정 기기의 답 → 없음. 비로그인: 기기 답 */
export function readPersonalRaw(): string {
  const user = currentUser();
  if (!user) return readRaw(ANSWERS_KEY);
  const cached = readRaw(cacheKey(user));
  if (cached) return cached;
  return readDeviceOwner() === user ? readRaw(ANSWERS_KEY) : "";
}

/** 가입 전 답 업로드가 실패한 뒤 계정에서 빈 답을 받더라도 같은 질문을 반복하지 않는다. */
export function hasSignupAnswers(userId: string): boolean {
  if (hasAnswers(parseAnswers(readRaw(cacheKey(userId))))) return true;
  return readDeviceOwner() === userId && hasAnswers(readAnswers());
}

let timer: ReturnType<typeof setTimeout> | null = null;

function schedule(userId: string): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void sendPersonalOutbox(userId);
  }, PERSONAL_SEND_DELAY_MS);
}

/** 답 저장. 로그인이면 계정(화면엔 바로, 서버는 잠시 뒤), 아니면 이 기기 */
export function savePersonalAnswers(answers: Partial<PersonalAnswers>): void {
  const user = currentUser();
  if (!user) {
    writeAnswers(answers);
    return;
  }
  const raw = serialize(answers);
  setRaw(cacheKey(user), raw);
  // 모두 비운 저장은 지우기와 같다(서버도 빈 PUT 이면 행을 지운다)
  setRaw(outboxKey(user), raw === serialize(EMPTY_ANSWERS) ? CLEAR_MARK : raw);
  notifyPersonal();
  schedule(user);
}

/** 답 지우기. 로그인이면 계정에서도 지운다(DELETE), 아니면 이 기기에서 */
export function clearPersonalAnswers(): void {
  const user = currentUser();
  if (!user) {
    clearAnswers();
    return;
  }
  setRaw(cacheKey(user), serialize(EMPTY_ANSWERS));
  setRaw(outboxKey(user), CLEAR_MARK);
  // 아직 못 올린 기기 답도 버린다 — 지운 뒤 다시 올라가지 않게
  if (readDeviceOwner() === user) removeKeys([ANSWERS_KEY]);
  notifyPersonal();
  schedule(user);
}

// --- 보내기
const serial = createSerial();

/** 서버 값을 캐시로. 아직 못 보낸 값이 있으면 그것을 둔다(되돌아가 보이지 않게). 이미 떠난 계정이면 적지 않는다 */
function applyServer(userId: string, server: string): void {
  if (currentUser() !== userId) return;
  const pending = readRaw(outboxKey(userId));
  setRaw(cacheKey(userId), pending === CLEAR_MARK ? serialize(EMPTY_ANSWERS) : pending || server);
  loadedUser = userId;
  notifyPersonal();
}

async function sendOutboxNow(userId: string, keepalive: boolean): Promise<void> {
  const pending = readRaw(outboxKey(userId));
  if (!pending) return;
  let saved: string | null = null;
  let retry = false;
  try {
    if (pending === CLEAR_MARK) {
      await personalAPI.clear(keepalive);
      saved = serialize(EMPTY_ANSWERS);
    } else {
      saved = fromServer(await personalAPI.put(toBody(pending, "user"), keepalive));
    }
  } catch (error) {
    // 4xx 는 다시 보내도 같다 — 버리고 서버 값으로 돌아간다
    retry = isRetryable(error);
  }
  // 보내는 동안 다시 바뀌었으면 남긴다
  if (!retry && readRaw(outboxKey(userId)) === pending) removeKeys([outboxKey(userId)]);
  if (saved !== null) applyServer(userId, saved);
}

/** outbox 를 지금 보낸다. 비어 있으면 요청하지 않는다. 던지지 않는다 */
export function sendPersonalOutbox(userId: string, options: { keepalive?: boolean } = {}): Promise<void> {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (!readRaw(outboxKey(userId))) return Promise.resolve();
  return serial(() => sendOutboxNow(userId, options.keepalive ?? false)).catch(() => undefined);
}

/** 비로그인 때 고른 답을 한 번 올린다(계정 값 우선). 성공하거나 다시 보내도 소용없는 4xx 면 기기 키를 지운다 */
async function uploadDeviceAnswers(userId: string): Promise<void> {
  const raw = readRaw(ANSWERS_KEY);
  if (!raw) return;
  if (serialize(parseAnswers(raw)) === serialize(EMPTY_ANSWERS)) {
    removeKeys([ANSWERS_KEY]);
    return;
  }
  try {
    applyServer(userId, fromServer(await personalAPI.put(toBody(raw, "device"))));
    removeKeys([ANSWERS_KEY]);
  } catch (error) {
    if (!isRetryable(error)) removeKeys([ANSWERS_KEY]);
  }
  notifyPersonal();
}

/** 들어올 때·연결이 돌아올 때: 기기 답 올리기 → 남은 outbox → 서버 값 읽기. 던지지 않는다 */
export function flushPersonal(userId: string): Promise<void> {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  return serial(async () => {
    // 기기 답은 이 계정이 주인일 때만 올린다 — 앞 사람이 고른 답이 다른 계정에 들어가지 않게(주인 표시는 로그인 때 claimDeviceForUser)
    if (readDeviceOwner() === userId) await uploadDeviceAnswers(userId);
    await sendOutboxNow(userId, false);
    applyServer(userId, fromServer(await personalAPI.get()));
  }).catch(() => undefined);
}

/** 로그아웃·세션 만료: 계정 답 캐시와 못 보낸 outbox, 계정 책갈피 하루 고정(까닭에 마음 이름이 있다)을 지운다 */
export function clearPersonalCache(): void {
  activeUser = null;
  loadedUser = null;
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  removeKeys([
    ...localKeysWithPrefix(CACHE_PREFIX),
    ...localKeysWithPrefix(OUTBOX_PREFIX),
    ...localKeysWithPrefix(ACCOUNT_WEEKLY_PICK_PREFIX),
    ...localKeysWithPrefix(LEGACY_ACCOUNT_DAILY_PICK_PREFIX),
  ]);
  notifyPersonal();
}
