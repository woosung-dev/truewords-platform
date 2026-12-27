/** 브라우저 localStorage. 서버 렌더이거나 접근이 막혔으면(프라이빗 모드·차단된 사이트 데이터) null. */
export function safeLocalStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** 브라우저 sessionStorage(탭을 닫으면 사라진다). 서버 렌더이거나 접근이 막혔으면 null. */
export function safeSessionStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

/** localStorage 에서 prefix 로 시작하는 키들. 저장소가 없거나 막혔으면 빈 배열. */
export function localKeysWithPrefix(prefix: string): string[] {
  const keys: string[] = [];
  try {
    const store = safeLocalStorage();
    for (let i = 0; i < (store?.length ?? 0); i += 1) {
      const key = store?.key(i);
      if (key?.startsWith(prefix)) keys.push(key);
    }
  } catch {
    // 차단
  }
  return keys;
}

/** useSyncExternalStore 용 구독 함수를 만든다 — 같은 탭의 변경 이벤트(eventName)와 다른 탭의 storage 이벤트를 함께 듣는다.
 *  렌더마다 다시 구독하지 않도록 모듈 상수로 한 번만 만든다. */
export function subscribeStorageEvent(eventName: string): (onChange: () => void) => () => void {
  return (onChange) => {
    if (typeof window === "undefined") return () => {};
    window.addEventListener(eventName, onChange);
    window.addEventListener("storage", onChange);
    return () => {
      window.removeEventListener(eventName, onChange);
      window.removeEventListener("storage", onChange);
    };
  };
}
