import * as React from "react";

export function useIsMobile(breakpoint = 768) {
  const subscribe = React.useCallback(
    (onChange: () => void) => {
      const mql = window.matchMedia(`(max-width: ${breakpoint - 1}px)`);
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    },
    [breakpoint],
  );
  // 서버 렌더·hydration 에서는 false, 마운트 뒤 실제 폭으로 맞춘다(종전 동작 유지).
  return React.useSyncExternalStore(
    subscribe,
    () => window.innerWidth < breakpoint,
    () => false,
  );
}
