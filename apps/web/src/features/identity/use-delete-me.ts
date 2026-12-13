"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { clearLiveAsks } from "@/features/hoondok/ask/live";
import { identityAPI } from "./api";
import { CURRENT_USER_KEY } from "./use-current-user";

/** 훈독이 이 브라우저에 남기는 localStorage 키 접두 (pending·install·note·맞춤 첫 말씀 답과 한 줄). */
const HOONDOK_STORAGE_PREFIX = "hoondok:";

/** `hoondok:` 접두 키 전부 제거. 저장소는 없거나 던질 수 있으므로 try/catch — 실패해도 삭제 흐름은 계속된다. */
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

/**
 * 내 데이터 삭제 (API-HD-011). 성공 시:
 * 1. me 캐시를 null 로 세워 지금 화면의 관찰자가 재요청 없이 "미인증" 을 본다
 * 2. me 를 뺀 나머지 ["hoondok"] 접두 캐시 제거 (요약·정성·기록)
 * 3. localStorage 의 hoondok:* 제거
 * me 까지 지운 뒤 다시 세우면 이미 붙어 있는 관찰자는 지워진 쿼리를 계속 보고 옛 이름·기록이 새로고침 전까지 남는다 —
 * 그래서 로그아웃(use-logout)과 같은 순서로 me 를 먼저 null 로 바꾸고 나머지만 지운다.
 * 결과 안내는 호출자(설정 화면)가 한다. 실패(403 CSRF·5xx)는 error 로 남기고 아무것도 건드리지 않는다.
 */
export function useDeleteMe() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: identityAPI.deleteMe,
    onSuccess: () => {
      queryClient.setQueryData(CURRENT_USER_KEY, null);
      queryClient.removeQueries({
        predicate: (query) => query.queryKey[0] === "hoondok" && query.queryKey[1] !== "me",
      });
      clearHoondokStorage();
      clearLiveAsks();
    },
  });
}
