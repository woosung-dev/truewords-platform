"use client";

// 화면 설정·최근 검색 계정 맞추기. 훈독 레이아웃에 하나만 둔다 — 어느 화면으로 들어와도 로그인이 확인되면
// 기기 값을 한 번 올리고(prefs·최근 검색), 남은 설정 outbox 를 보내고, 서버 값을 읽는다. 순서는 account-prefs.ts.
// 로그인이 아님이 확인되면(세션 만료 포함) 계정 설정 캐시를 지운다. /me 가 네트워크 오류면 아무것도 바꾸지 않는다.
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { uploadDeviceRecentSearches } from "../library/recent-searches";
import { RECENT_SEARCHES_KEY } from "../query-keys";
import { clearPrefsCache, flushPrefs, sendPrefsOutbox, setPrefsUser } from "./account-prefs";

export function HoondokPrefsSync() {
  const client = useQueryClient();
  const { user, isLoading, isError } = useCurrentUser();
  const userId = user?.id ?? null;

  useEffect(() => {
    if (isLoading || isError) return;
    if (!userId) {
      clearPrefsCache();
      return;
    }
    setPrefsUser(userId);
    const flush = () => {
      void flushPrefs(userId);
      void uploadDeviceRecentSearches(userId).then((moved) => {
        if (moved) void client.invalidateQueries({ queryKey: RECENT_SEARCHES_KEY });
      });
    };
    const leave = () => void sendPrefsOutbox(userId, { keepalive: true });
    const onVisibility = () => {
      if (document.visibilityState === "hidden") leave();
    };
    flush();
    window.addEventListener("online", flush);
    window.addEventListener("pagehide", leave);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("online", flush);
      window.removeEventListener("pagehide", leave);
      document.removeEventListener("visibilitychange", onVisibility);
      void sendPrefsOutbox(userId);
    };
  }, [client, isLoading, isError, userId]);

  return null;
}
