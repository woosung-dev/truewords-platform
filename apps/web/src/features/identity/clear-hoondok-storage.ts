/** 훈독이 이 브라우저에 남기는 localStorage 키 접두 (pending·install·note·맞춤 첫 말씀 답과 한 줄). */
const HOONDOK_STORAGE_PREFIX = "hoondok:";

/** `hoondok:` 접두 키 전부 제거. 저장소는 없거나 던질 수 있으므로 try/catch — 실패해도 호출 흐름은 계속된다. */
export function clearHoondokStorage(): void {
  try {
    const store = window.localStorage;
    const keys: string[] = [];
    for (let i = 0; i < store.length; i += 1) {
      const key = store.key(i);
      if (key?.startsWith(HOONDOK_STORAGE_PREFIX)) keys.push(key);
    }
    for (const key of keys) store.removeItem(key);
  } catch {
    // 사생활 모드·차단 — 무시
  }
}
