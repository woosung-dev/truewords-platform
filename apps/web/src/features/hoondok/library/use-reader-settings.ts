"use client";

// 읽기 설정 상태. 고르는 즉시 본문에 미리 보이고(draft), "설정 저장"을 눌러야 이 기기에 남는다(saved).
// 시트를 닫아도 이번 화면에서는 고른 값이 유지되고 "저장 안 됨" 이 남는다 — 저장하지 않은 값은 다음 방문에 사라진다.
// 저장 값은 useSyncExternalStore 로 읽는다 — 서버 렌더·hydration 은 기본값, 그다음 기기 값이며 다른 탭의 저장도 따라온다.
import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import { safeLocalStorage } from "@/lib/safe-storage";
import {
  DEFAULT_READER_PREFS,
  isSameReaderPrefs,
  READER_PREFS_KEY,
  type ReaderPrefs,
  toReaderPrefs,
  writeReaderPrefs,
} from "./reader-prefs";

const listeners = new Set<() => void>();

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === READER_PREFS_KEY) onChange();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onStorage);
  };
}

function readRaw(): string | null {
  try {
    return safeLocalStorage()?.getItem(READER_PREFS_KEY) ?? null;
  } catch {
    return null;
  }
}

function parse(raw: string | null): ReaderPrefs {
  if (!raw) return DEFAULT_READER_PREFS;
  try {
    return toReaderPrefs(JSON.parse(raw));
  } catch {
    return DEFAULT_READER_PREFS;
  }
}

export type ReaderSettings = {
  /** 지금 본문에 걸린 값(저장 전 미리 보기 포함) */
  prefs: ReaderPrefs;
  /** 고른 값이 이 기기에 저장된 값과 다른가 */
  isDirty: boolean;
  update: (patch: Partial<ReaderPrefs>) => void;
  /** 기본값으로 되돌린다. 저장하기 전까지는 미리 보기다 */
  reset: () => void;
  /** 이 기기에 남긴다. 저장이 막힌 브라우저면 false */
  save: () => boolean;
  /** 막대 대신 −, + 버튼으로 조절한다. [가정] 화면 동안만 기억하고 저장하지 않는다 */
  isStepMode: boolean;
  setStepMode: (on: boolean) => void;
};

export function useReaderSettings(): ReaderSettings {
  const raw = useSyncExternalStore(subscribe, readRaw, () => null);
  const saved = useMemo(() => parse(raw), [raw]);
  const [draft, setDraft] = useState<ReaderPrefs | null>(null);
  const [isStepMode, setStepMode] = useState(false);
  const prefs = draft ?? saved;

  const update = useCallback(
    (patch: Partial<ReaderPrefs>) => setDraft((current) => ({ ...(current ?? saved), ...patch })),
    [saved],
  );
  const reset = useCallback(() => setDraft(DEFAULT_READER_PREFS), []);
  const save = useCallback(() => {
    if (!writeReaderPrefs(prefs)) return false;
    // 같은 탭에는 storage 이벤트가 오지 않는다 — 직접 알린다
    for (const listener of listeners) listener();
    setDraft(null);
    return true;
  }, [prefs]);

  return { prefs, isDirty: !isSameReaderPrefs(prefs, saved), update, reset, save, isStepMode, setStepMode };
}
