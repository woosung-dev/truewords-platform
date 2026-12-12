// 배경음 켬·고른 곡은 이 기기 localStorage 에만 둔다(서버로 보내지 않는다).
// 키가 "hoondok:" 로 시작해 기기 기록 지우기(clearHoondokStorage)가 함께 지운다.
export type BgmPrefs = { isOn: boolean; trackId: string | null };

const KEY = "hoondok:bgm";
const CHANGE_EVENT = "hoondok:bgm-change";
// [가정] 처음에는 켜 둔다(시안의 기본값). 소리는 사용자가 훈독을 시작하는 순간부터 난다.
export const DEFAULT_PREFS: BgmPrefs = { isOn: true, trackId: null };

export function readBgmRaw(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function parseBgmPrefs(raw: string | null): BgmPrefs {
  if (!raw) return DEFAULT_PREFS;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null) return DEFAULT_PREFS;
    const record = value as Record<string, unknown>;
    return {
      isOn: typeof record.isOn === "boolean" ? record.isOn : DEFAULT_PREFS.isOn,
      trackId: typeof record.trackId === "string" && record.trackId.length <= 64 ? record.trackId : null,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function writeBgmPrefs(prefs: BgmPrefs): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    // 저장이 막혀도 이번 화면에서는 고른 대로 튼다
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function subscribeBgmPrefs(onChange: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === KEY) onChange();
  };
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}
