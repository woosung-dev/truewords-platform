import { useSyncExternalStore } from "react";

const subscribeNever = () => () => {};

/** 서버 렌더와 hydration 첫 렌더에서는 false, 그 뒤 브라우저에서는 true. 브라우저 저장소를 읽는 화면이 깜빡이지 않게 쓴다. */
export function useIsClient(): boolean {
  return useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false,
  );
}
