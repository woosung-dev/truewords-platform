"use client";
import { useSyncExternalStore } from "react";
import { DAY_START_HOUR, formatKstDate } from "./today";

function subscribe(onChange: () => void) {
  let timer: ReturnType<typeof setTimeout>;
  const schedule = () => {
    clearTimeout(timer);
    const today = formatKstDate().iso;
    const tomorrow = new Date(`${today}T00:00:00+09:00`).getTime() + 86_400_000 + DAY_START_HOUR * 3_600_000;
    timer = setTimeout(
      () => {
        onChange();
        schedule();
      },
      Math.max(1, tomorrow - Date.now()),
    );
  };
  const refresh = () => {
    onChange();
    schedule();
  };
  schedule();
  window.addEventListener("focus", refresh);
  document.addEventListener("visibilitychange", refresh);
  return () => {
    clearTimeout(timer);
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
