"use client";
import { useSyncExternalStore } from "react";
import { DAY_START_HOUR, formatKstDate } from "./today";

// 구독자가 몇이든 타이머 하나와 focus·visibilitychange 리스너 한 쌍만 둔다. 마지막 구독자가 떠나면 모두 정리한다.
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;

function notify() {
  for (const listener of listeners) listener();
}

function schedule() {
  clearTimeout(timer);
  const today = formatKstDate().iso;
  const tomorrow = new Date(`${today}T00:00:00+09:00`).getTime() + 86_400_000 + DAY_START_HOUR * 3_600_000;
  timer = setTimeout(
    () => {
      notify();
      schedule();
    },
    Math.max(1, tomorrow - Date.now()),
  );
}

function refresh() {
  notify();
  schedule();
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  if (listeners.size === 1) {
    schedule();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
  }
  return () => {
    listeners.delete(onChange);
    if (listeners.size > 0) return;
    clearTimeout(timer);
    timer = undefined;
    window.removeEventListener("focus", refresh);
    document.removeEventListener("visibilitychange", refresh);
  };
}

/** 열린 화면도 서비스 하루가 바뀌는 KST 05시와 백그라운드 복귀 때 새 날짜의 캐시·완료 상태를 읽는다. */
export function useKstDate(): string {
  return useSyncExternalStore(
    subscribe,
    () => formatKstDate().iso,
    () => formatKstDate().iso,
  );
}
