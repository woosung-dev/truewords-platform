import { READER_PREFS_KEY } from "@/features/hoondok/library/reader-prefs";

/** 훈독이 이 브라우저에 남기는 localStorage 키 접두 (pending·install·note·맞춤 첫 말씀 답과 한 줄). */
const HOONDOK_STORAGE_PREFIX = "hoondok:";
// [가정] 원문 읽기 설정(글꼴·크기 등)은 계정 정보가 없는 화면 환경이라 로그아웃·계정 바뀜에도 이 기기에 남긴다
const KEPT_KEYS = new Set([READER_PREFS_KEY]);

/** `hoondok:` 접두 키를 지운다(읽기 설정 제외). 저장소는 없거나 던질 수 있으므로 try/catch — 실패해도 호출 흐름은 계속된다. */
export function clearHoondokStorage(): void {
  try {
    const store = window.localStorage;
    const keys: string[] = [];
    for (let i = 0; i < store.length; i += 1) {
      const key = store.key(i);
      if (key?.startsWith(HOONDOK_STORAGE_PREFIX) && !KEPT_KEYS.has(key)) keys.push(key);
    }
    for (const key of keys) store.removeItem(key);
  } catch {
    // 사생활 모드·차단 — 무시
  }
}
