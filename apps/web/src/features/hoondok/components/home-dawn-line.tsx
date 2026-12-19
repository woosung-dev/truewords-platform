"use client";
import { MoonIcon } from "@phosphor-icons/react/dist/ssr/Moon";
import { useSyncExternalStore } from "react";
import { isBeforeDayStart, msUntilDawnChange } from "../today";

// KST 0~5시에만 홈에 보이는 한 줄. 이 시간의 읽기·질문은 전날 몫이라 오늘 말씀이 아직 어제 것이다(DEC-PWA-025).
// 서버 렌더는 보여 주지 않고, hydration 뒤 기기 시각으로 정한다. 0시·5시와 백그라운드 복귀 때 다시 본다.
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

export function HomeDawnLine() {
  const isDawn = useSyncExternalStore(
    subscribe,
    () => isBeforeDayStart(),
    () => false,
  );
  if (!isDawn) return null;
  return (
    <p className="home-dawn">
      <MoonIcon weight="fill" aria-hidden />
      <span>새 말씀은 새벽 5시에 열려요</span>
    </p>
  );
}
