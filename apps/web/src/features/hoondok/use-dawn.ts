"use client";
import { useSyncExternalStore } from "react";
import { isBeforeDayStart, isDawnFor, msUntilDawnChange } from "./today";

// KST 0~5시(새벽) 여부를 0시·5시와 백그라운드 복귀 때 다시 본다. 서버 렌더는 새벽이 아닌 것으로 두고 hydration 뒤 기기 시각으로 정한다.
function subscribe(onChange: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(refresh, Math.max(1, msUntilDawnChange()));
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

/** 지금이 KST 0~5시인지. openDate 를 주면 그 편성 날짜가 지금 서비스 하루와 같을 때만 참이다(isDawnFor). */
export function useIsDawn(openDate?: string): boolean {
  return useSyncExternalStore(
    subscribe,
    () => (openDate === undefined ? isBeforeDayStart() : isDawnFor(openDate)),
    () => false,
  );
}
