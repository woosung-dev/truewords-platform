import { safeLocalStorage as storage } from "@/lib/safe-storage";

// 설치 안내 카드 상태 (PLAN-HD-001 Phase 3 E). pending.ts 와 같은 규칙 — 저장소는 없거나 던질 수 있으므로 전부 try/catch.
// 키마다 한 의미다: hidden-until("나중에") · dismiss-count("나중에" 횟수, 숨김 기간 단계) · installed(설치 완료).
const KEY_HIDDEN_UNTIL = "hoondok:install:hidden-until";
const KEY_DISMISS_COUNT = "hoondok:install:dismiss-count";
const KEY_INSTALLED = "hoondok:install:installed";
// pending 의 이벤트와 분리한다 — 설치 상태 변경이 HomeMissions 를 다시 그리지 않게.
const CHANGE_EVENT = "hoondok:install-change";

// "나중에" 를 누를수록 길게 숨긴다 — 첫 거절 한 번으로 한 달을 잃지 않게. 마지막 단계(30일)가 상한이다.
export const INSTALL_DISMISS_SCHEDULE = [3, 7, 30] as const;
export const INSTALL_DISMISS_DAYS = 30;

function read(key: string): string | null {
  try {
    return storage()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    storage()?.setItem(key, value);
  } catch {
    // 저장 실패해도 화면 상태는 유지한다
  }
}

export function notifyInstallChange(): void {
  try {
    window.dispatchEvent(new Event(CHANGE_EVENT));
  } catch {
    // SSR·구형 환경
  }
}

/** 그동안 "나중에" 를 누른 횟수. 깨진 값은 0. */
function readDismissCount(): number {
  const count = Number.parseInt(read(KEY_DISMISS_COUNT) ?? "", 10);
  return Number.isFinite(count) && count > 0 ? count : 0;
}

/** "나중에" — days 를 주지 않으면 누른 횟수에 따라 3일 → 7일 → 30일 뒤까지 숨긴다. */
export function dismissInstallCard(days?: number, now: number = Date.now()): void {
  const count = readDismissCount();
  const span = days ?? INSTALL_DISMISS_SCHEDULE[Math.min(count, INSTALL_DISMISS_SCHEDULE.length - 1)];
  write(KEY_HIDDEN_UNTIL, new Date(now + span * 24 * 60 * 60 * 1000).toISOString());
  write(KEY_DISMISS_COUNT, String(count + 1));
  notifyInstallChange();
}

/** appinstalled 또는 prompt 수락 — 이 브라우저에서는 다시 보이지 않는다. */
export function markInstalled(): void {
  write(KEY_INSTALLED, "1");
  notifyInstallChange();
}

export type InstallState = { isHidden: boolean; isInstalled: boolean };

export function readInstallState(now: number = Date.now()): InstallState {
  const hiddenUntil = Date.parse(read(KEY_HIDDEN_UNTIL) ?? "");
  return {
    // 값이 깨졌으면(NaN) 숨김으로 보지 않는다
    isHidden: Number.isFinite(hiddenUntil) && hiddenUntil > now,
    isInstalled: read(KEY_INSTALLED) === "1",
  };
}

/** useSyncExternalStore 용 구독 — 같은 탭의 변경 이벤트와 다른 탭의 storage 이벤트. */
export function subscribeInstall(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}
