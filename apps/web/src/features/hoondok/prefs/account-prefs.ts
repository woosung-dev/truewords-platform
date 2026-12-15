// 화면 설정 3종(메뉴 즐겨찾기·카드 모양·형광펜 마지막 색)의 계정 저장 (API-HD-120·121). 로그인하면 원본은 계정이다.
// - 화면은 이 파일의 캐시(localStorage hoondok:prefs:{userId})를 읽는다. 새로 열 때 깜빡임을 막는 용도이고 서버 값이 오면 덮는다.
// - 바꾼 값은 캐시에 바로 반영하고 보낼 몫(outbox hoondok:outbox:prefs:{userId})에 모아 잠시 뒤 PATCH 한다.
//   네트워크·5xx 실패는 남겨 다음 진입·online 때 다시 보낸다. 사용은 막지 않는다.
// - 비로그인 기기 값(hoondok:favorites·hoondok:card:look:*·hoondok:hl-color)은 로그인 뒤 한 번 source=device 로 올리고 지운다.
// - 로그아웃·세션 만료가 확인되면 캐시를 지운다(clearPrefsCache) — 같은 기기를 쓰는 다음 사람에게 보이지 않게.
// 모든 보내기는 한 줄로 세운다(serial).
import type { UserPrefs, UserPrefsPatch } from "@truewords/api-client-ts/types";
import { readDeviceOwner } from "@/features/identity/device-owner";
import { safeLocalStorage } from "@/lib/safe-storage";
import { type CardLook, toLook } from "../cards/look";
import type { HighlightColor } from "../library/highlight-range";
import { isRetryable } from "../meditate/use-meditate-record";
import { prefsAPI } from "./prefs-api";

/** 칩 이름을 서고 응답 없이 그리려고 제목을 함께 저장한다 */
export type FavoriteWork = { series: string; title: string };
export type Favorites = { menu: readonly string[]; works: readonly FavoriteWork[] };
export const EMPTY_FAVORITES: Favorites = { menu: [], works: [] };
type Looks = Readonly<Record<string, CardLook>>;
export type AccountPrefs = { favorites: Favorites; cardLooks: Looks; highlightColor: HighlightColor | null };
/** 캐시·outbox 에 적는 모양 — 서버 본문과 같은 이름이다 */
type Wire = { favorites?: Favorites; card_looks?: Looks; highlight_color?: HighlightColor | null };

// 비로그인 기기 키. 각 화면 모듈이 비로그인일 때 그대로 쓴다
export const FAVORITES_DEVICE_KEY = "hoondok:favorites";
export const CARD_LOOK_DEVICE_PREFIX = "hoondok:card:look:";
export const HIGHLIGHT_COLOR_DEVICE_KEY = "hoondok:hl-color";

const CACHE_PREFIX = "hoondok:prefs:";
const OUTBOX_PREFIX = "hoondok:outbox:prefs:";
export const PREFS_CHANGE_EVENT = "hoondok:prefs-change";
/** 마지막으로 바꾼 뒤 이만큼 조용하면 보낸다 */
export const PREFS_SEND_DELAY_MS = 800;

// 서버 상한 (user_prefs_schemas.py) — 넘거나 모양이 틀린 기기 값은 보내기 전에 버려 422 로 전부 잃지 않게 한다
const MENU_MAX = 40;
const WORKS_MAX = 60;
const LOOKS_MAX = 200;
const MENU_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type SendResult = "saved" | "retry" | "failed";

function isFavoriteWork(value: unknown): value is FavoriteWork {
  if (typeof value !== "object" || value === null) return false;
  const { series, title } = value as Record<string, unknown>;
  return typeof series === "string" && series !== "" && typeof title === "string" && title !== "";
}

/** 즐겨찾기 검증. 모양이 틀린 항목은 버리고 나머지는 살린다 — 한 칸이 깨져도 전체를 잃지 않는다. 순서는 추가한 순서다 */
export function toFavorites(data: unknown): Favorites {
  if (typeof data !== "object" || data === null) return EMPTY_FAVORITES;
  const { menu, works } = data as Record<string, unknown>;
  const menuIds = Array.isArray(menu) ? menu.filter((id): id is string => typeof id === "string") : [];
  const workItems = Array.isArray(works) ? works.filter(isFavoriteWork) : [];
  const seen = new Set<string>();
  return {
    menu: [...new Set(menuIds)],
    works: workItems
      .filter((work) => !seen.has(work.series) && seen.add(work.series))
      .map(({ series, title }) => ({ series, title })),
  };
}

/** 계정에 보낼 수 있는 값만 남긴다(서버 형식·상한) */
function forAccount(favorites: Favorites): Favorites {
  return {
    menu: favorites.menu.filter((id) => MENU_ID.test(id)).slice(0, MENU_MAX),
    works: favorites.works.filter((work) => work.series.length <= 512 && work.title.length <= 200).slice(0, WORKS_MAX),
  };
}

function toLooks(value: unknown): Looks {
  if (typeof value !== "object" || value === null) return {};
  const looks: Record<string, CardLook> = {};
  for (const [cardId, raw] of Object.entries(value)) {
    const look = toLook(raw);
    if (UUID.test(cardId) && look) looks[cardId] = look;
  }
  return trimLooks(looks);
}

/** 마지막에 고른 카드부터 LOOKS_MAX 개(객체 순서 = 고른 순서) */
function trimLooks(looks: Looks): Looks {
  const entries = Object.entries(looks);
  return entries.length <= LOOKS_MAX ? looks : Object.fromEntries(entries.slice(-LOOKS_MAX));
}

function toColor(value: unknown): HighlightColor | null {
  return value === 1 || value === 2 || value === 3 ? value : null;
}

function toWire(data: unknown): Wire {
  if (typeof data !== "object" || data === null) return {};
  const box = data as Record<string, unknown>;
  const wire: Wire = {};
  if (box.favorites !== undefined) wire.favorites = forAccount(toFavorites(box.favorites));
  if (box.card_looks !== undefined) wire.card_looks = toLooks(box.card_looks);
  if (box.highlight_color !== undefined) wire.highlight_color = toColor(box.highlight_color);
  return wire;
}

/** PATCH 본문 — 생성 타입은 배열이 바뀔 수 있는(mutable) 모양이라 복사해 넘긴다 */
function toBody(wire: Wire, source: "user" | "device"): UserPrefsPatch {
  const body: UserPrefsPatch = { source };
  if (wire.favorites) body.favorites = { menu: [...wire.favorites.menu], works: [...wire.favorites.works] };
  if (wire.card_looks) body.card_looks = { ...wire.card_looks };
  if (wire.highlight_color !== undefined) body.highlight_color = wire.highlight_color;
  return body;
}

function isEmpty(wire: Wire): boolean {
  return wire.favorites === undefined && wire.card_looks === undefined && wire.highlight_color === undefined;
}

// --- 저장소
function readRaw(key: string): string | null {
  try {
    return safeLocalStorage()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function readWire(key: string): Wire {
  const raw = readRaw(key);
  if (!raw) return {};
  try {
    return toWire(JSON.parse(raw));
  } catch {
    return {};
  }
}

function writeWire(key: string, wire: Wire): void {
  try {
    if (isEmpty(wire)) safeLocalStorage()?.removeItem(key);
    else safeLocalStorage()?.setItem(key, JSON.stringify(wire));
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

function keysWithPrefix(prefix: string): string[] {
  const keys: string[] = [];
  try {
    const store = safeLocalStorage();
    for (let i = 0; i < (store?.length ?? 0); i += 1) {
      const key = store?.key(i);
      if (key?.startsWith(prefix)) keys.push(key);
    }
  } catch {
    // 차단
  }
  return keys;
}

function notify(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(PREFS_CHANGE_EVENT));
}

const cacheKey = (userId: string) => CACHE_PREFIX + userId;
const outboxKey = (userId: string) => OUTBOX_PREFIX + userId;

/** 앞 값에 바뀐 칸을 덮는다. 카드 모양은 다시 고른 카드를 맨 뒤(최근)로 옮긴다 */
function merge(base: Wire, change: Wire): Wire {
  const next: Wire = { ...base };
  if (change.favorites !== undefined) next.favorites = change.favorites;
  if (change.card_looks !== undefined) {
    const looks: Record<string, CardLook> = { ...base.card_looks };
    for (const [cardId, look] of Object.entries(change.card_looks)) {
      delete looks[cardId];
      looks[cardId] = look;
    }
    next.card_looks = trimLooks(looks);
  }
  if (change.highlight_color !== undefined) next.highlight_color = change.highlight_color;
  return next;
}

// --- 지금 화면이 보는 계정
// undefined = 아직 확인 전. 기기 주인의 캐시가 있으면 그것을 먼저 보여 새로 열 때 깜빡이지 않게 한다
let activeUser: string | null | undefined;

function currentUser(): string | null {
  if (activeUser !== undefined) return activeUser;
  const owner = readDeviceOwner();
  return owner && readRaw(cacheKey(owner)) !== null ? owner : null;
}

/** 로그인 확인 결과를 알린다. null 이면 비로그인(기기 값) */
export function setPrefsUser(userId: string | null): void {
  if (activeUser === userId) return;
  activeUser = userId;
  notify();
}

// useSyncExternalStore 는 같은 값이면 같은 객체를 돌려받아야 한다 — 사용자·원문이 같으면 파싱 결과를 재사용한다
let snapshot: { key: string | null; value: AccountPrefs | null } = { key: null, value: null };

/** 로그인 중이면 계정 설정(캐시), 아니면 null — 호출한 쪽이 기기 값을 읽는다 */
export function readAccountPrefs(): AccountPrefs | null {
  const user = currentUser();
  if (!user) return null;
  const key = `${user}\n${readRaw(cacheKey(user)) ?? ""}`;
  if (snapshot.key !== key) {
    const wire = readWire(cacheKey(user));
    snapshot = {
      key,
      value: {
        favorites: wire.favorites ?? EMPTY_FAVORITES,
        cardLooks: wire.card_looks ?? {},
        highlightColor: wire.highlight_color ?? null,
      },
    };
  }
  return snapshot.value;
}

/** 같은 탭의 바뀜과 다른 탭의 storage 이벤트를 함께 듣는다 */
export function subscribeAccountPrefs(onChange: () => void): () => void {
  window.addEventListener(PREFS_CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(PREFS_CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

let timer: ReturnType<typeof setTimeout> | null = null;

/** 로그인 중이면 계정 설정을 바꾸고(화면에 바로, 서버는 잠시 뒤) true. 비로그인이면 false — 호출한 쪽이 기기에 적는다 */
export function updateAccountPrefs(change: {
  favorites?: Favorites;
  cardLook?: { cardId: string; look: CardLook };
  highlightColor?: HighlightColor;
}): boolean {
  const user = currentUser();
  if (!user) return false;
  const wire: Wire = {};
  if (change.favorites) wire.favorites = forAccount(change.favorites);
  if (change.cardLook && UUID.test(change.cardLook.cardId))
    wire.card_looks = { [change.cardLook.cardId]: change.cardLook.look };
  if (change.highlightColor !== undefined) wire.highlight_color = change.highlightColor;
  if (isEmpty(wire)) return true;
  writeWire(cacheKey(user), merge(readWire(cacheKey(user)), wire));
  writeWire(outboxKey(user), merge(readWire(outboxKey(user)), wire));
  notify();
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void sendPrefsOutbox(user);
  }, PREFS_SEND_DELAY_MS);
  return true;
}

// --- 보내기
let chain: Promise<unknown> = Promise.resolve();
function serial<T>(task: () => Promise<T>): Promise<T> {
  const run = chain.then(task, task);
  chain = run.catch(() => undefined);
  return run;
}

/** 서버 값을 캐시로. 아직 못 보낸 칸은 그 위에 다시 얹어 되돌아가 보이지 않게 한다. 이미 떠난 계정이면 적지 않는다 */
function applyServer(userId: string, server: UserPrefs): void {
  if (currentUser() !== userId) return;
  writeWire(cacheKey(userId), merge(toWire(server), readWire(outboxKey(userId))));
  notify();
}

/** 보내는 동안 다시 바뀐 칸은 남기고 보낸 그대로인 칸만 뺀다 */
function withoutSent(now: Wire, sent: Wire): Wire {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const rest: Wire = {};
  if (now.favorites !== undefined && !same(now.favorites, sent.favorites)) rest.favorites = now.favorites;
  if (now.highlight_color !== undefined && now.highlight_color !== sent.highlight_color)
    rest.highlight_color = now.highlight_color;
  if (now.card_looks !== undefined) {
    const looks = Object.fromEntries(
      Object.entries(now.card_looks).filter(([cardId, look]) => !same(look, sent.card_looks?.[cardId])),
    );
    if (Object.keys(looks).length > 0) rest.card_looks = looks;
  }
  return rest;
}

async function sendOutboxNow(userId: string, keepalive: boolean): Promise<SendResult> {
  const pending = readWire(outboxKey(userId));
  if (isEmpty(pending)) {
    removeKeys([outboxKey(userId)]);
    return "saved";
  }
  let result: SendResult;
  let saved: UserPrefs | null = null;
  try {
    saved = await prefsAPI.patch(toBody(pending, "user"), keepalive);
    result = "saved";
  } catch (error) {
    // 4xx 는 다시 보내도 같다 — 버리고 서버 값으로 돌아간다
    result = isRetryable(error) ? "retry" : "failed";
  }
  if (result !== "retry") writeWire(outboxKey(userId), withoutSent(readWire(outboxKey(userId)), pending));
  if (saved) applyServer(userId, saved);
  return result;
}

/** outbox 를 지금 보낸다. 비어 있으면 요청하지 않는다. 던지지 않는다 */
export function sendPrefsOutbox(userId: string, options: { keepalive?: boolean } = {}): Promise<void> {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (!readRaw(outboxKey(userId))) return Promise.resolve();
  return serial(() => sendOutboxNow(userId, options.keepalive ?? false)).then(
    () => undefined,
    () => undefined,
  );
}

/** 비로그인 기기 값 — 올릴 본문과 지울 키 */
function readDevicePrefs(): { wire: Wire; keys: string[] } {
  const wire: Wire = {};
  const keys: string[] = [];
  const favoritesRaw = readRaw(FAVORITES_DEVICE_KEY);
  if (favoritesRaw !== null) {
    keys.push(FAVORITES_DEVICE_KEY);
    try {
      const favorites = forAccount(toFavorites(JSON.parse(favoritesRaw)));
      if (favorites.menu.length > 0 || favorites.works.length > 0) wire.favorites = favorites;
    } catch {
      // 깨진 값 — 지우기만 한다
    }
  }
  const looks: Record<string, CardLook> = {};
  for (const key of keysWithPrefix(CARD_LOOK_DEVICE_PREFIX)) {
    keys.push(key);
    try {
      const look = toLook(JSON.parse(readRaw(key) ?? "null"));
      const cardId = key.slice(CARD_LOOK_DEVICE_PREFIX.length);
      if (look && UUID.test(cardId)) looks[cardId] = look;
    } catch {
      // 깨진 값
    }
  }
  if (Object.keys(looks).length > 0) wire.card_looks = trimLooks(looks);
  const colorRaw = readRaw(HIGHLIGHT_COLOR_DEVICE_KEY);
  if (colorRaw !== null) {
    keys.push(HIGHLIGHT_COLOR_DEVICE_KEY);
    const color = toColor(Number(colorRaw));
    if (color) wire.highlight_color = color;
  }
  return { wire, keys };
}

/** 기기 값을 한 번 올린다(서버가 합친다). 성공하거나 다시 보내도 소용없는 4xx 면 기기 키를 지운다 */
async function uploadDevicePrefs(userId: string): Promise<void> {
  const { wire, keys } = readDevicePrefs();
  if (keys.length === 0) return;
  if (isEmpty(wire)) {
    removeKeys(keys);
    return;
  }
  try {
    applyServer(userId, await prefsAPI.patch(toBody(wire, "device")));
    removeKeys(keys);
  } catch (error) {
    if (!isRetryable(error)) removeKeys(keys);
  }
}

/** 들어올 때·연결이 돌아올 때: 기기 값 올리기 → 남은 outbox → 서버 값 읽기. 던지지 않는다 */
export function flushPrefs(userId: string): Promise<void> {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  return serial(async () => {
    // 기기 값은 이 계정이 주인일 때만 올린다 — 앞 사람이 남긴 값이 다른 계정에 들어가지 않게(주인 표시는 로그인 때 claimDeviceForUser)
    if (readDeviceOwner() === userId) await uploadDevicePrefs(userId);
    await sendOutboxNow(userId, false);
    applyServer(userId, await prefsAPI.get());
  }).catch(() => undefined);
}

/** 로그아웃·세션 만료: 계정 설정 캐시를 지운다. 못 보낸 outbox 는 읽음 표시·한 줄과 같이 계정 키로 남는다 */
export function clearPrefsCache(): void {
  activeUser = null;
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  removeKeys(keysWithPrefix(CACHE_PREFIX));
  notify();
}
