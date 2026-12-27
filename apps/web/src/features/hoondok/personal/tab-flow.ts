"use client";

// 한 화면 안에서 단계가 바뀌는 흐름(첫 말씀 고르기·마음 한 장)을 폰의 뒤로 가기·새로고침과 맞춘다.
// - 단계: 앞으로 갈 때마다 기록 한 칸을 넣고 그 칸에 단계 번호를 적는다. 뒤로 가면 앞 단계, 새로고침하면 같은 단계다.
//   주소는 그대로라 Next 라우터는 같은 화면으로 본다(pushState 가 Next 내부 상태를 이어 붙인다). 새로 들어온 칸에는 번호가 없어 처음부터다.
// - 고른 답·적은 글: 이 탭에만 둔다(sessionStorage). 키가 hoondok:guest: 로 시작해 로그아웃·계정 바뀜이 함께 지운다. 마치면 지운다.
import { useCallback, useMemo, useSyncExternalStore } from "react";
import { safeSessionStorage } from "@/lib/safe-storage";
import { GUEST_PREFIX } from "../meditate/guest-draft";

const STEP_KEY = "hoondokStep";
const STEP_EVENT = "hoondok:step-change";

function subscribeStep(onChange: () => void): () => void {
  window.addEventListener("popstate", onChange);
  window.addEventListener(STEP_EVENT, onChange);
  return () => {
    window.removeEventListener("popstate", onChange);
    window.removeEventListener(STEP_EVENT, onChange);
  };
}

function readStep(): number {
  const value: unknown = window.history.state?.[STEP_KEY];
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : 0;
}

/** 지금 단계 번호(0부터)와 옮기기. 앞으로는 한 단계씩만 간다 — 그래야 뒤로 갈 칸 수가 단계 차이와 같다. */
export function useStepHistory(): [number, (next: number) => void] {
  // 서버와 첫 렌더는 0 — 기록은 브라우저에만 있다
  const step = useSyncExternalStore(subscribeStep, readStep, () => 0);
  const go = useCallback((next: number) => {
    const current = readStep();
    if (next < current) {
      window.history.go(next - current);
      return;
    }
    window.history.pushState({ [STEP_KEY]: next }, "");
    window.dispatchEvent(new Event(STEP_EVENT));
  }, []);
  return [step, go];
}

const subscribeNever = () => () => {};
const flowKey = (name: string) => `${GUEST_PREFIX}flow:${name}`;

/** 흐름을 다시 열었을 때(새로고침 등) 이어 갈 탭 임시본. 없거나 읽을 수 없으면 null. parse 는 모듈 함수로 넘긴다 */
export function useFlowDraft<T>(name: string, parse: (raw: string) => T | null): T | null {
  const raw = useSyncExternalStore(
    subscribeNever,
    () => {
      try {
        return safeSessionStorage()?.getItem(flowKey(name)) ?? null;
      } catch {
        return null;
      }
    },
    () => null,
  );
  return useMemo(() => (raw ? parse(raw) : null), [raw, parse]);
}

/** 탭 임시본을 적는다. null 이면 지운다. 저장소가 막혀도 화면 상태는 이어진다 */
export function writeFlowDraft(name: string, value: unknown): void {
  try {
    if (value === null) safeSessionStorage()?.removeItem(flowKey(name));
    else safeSessionStorage()?.setItem(flowKey(name), JSON.stringify(value));
  } catch {
    // 용량·차단 — 적은 글을 로그로 보내지 않는다
  }
}
