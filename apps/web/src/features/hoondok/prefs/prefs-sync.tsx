"use client";

// 화면 설정·최근 검색·맞춤 첫 말씀 답 계정 맞추기. 훈독 레이아웃에 하나만 둔다 — 어느 화면으로 들어와도 로그인이 확인되면
// 기기 값을 한 번 올리고(prefs·최근 검색·맞춤 답), 남은 outbox 를 보내고, 서버 값을 읽는다. 순서는 account-prefs.ts·account-personal.ts.
// 로그인이 아님이 확인되면(세션 만료 포함) 계정 설정·맞춤 답 캐시를 지운다. /me 가 네트워크 오류면 아무것도 바꾸지 않는다.
// 이 기기에서 로그인한 적이 없으면(주인 표시 없음) /me 를 직접 묻지 않는다 — 비로그인 화면이 서버 요청 없이 열린다.
// 그래도 로그인하면 completeSignIn 이 같은 캐시에 사용자를 넣으므로 바로 맞춘다.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useSyncExternalStore } from "react";
import { readDeviceOwner } from "@/features/identity/device-owner";
import { CURRENT_USER_KEY, fetchCurrentUser } from "@/features/identity/use-current-user";
import { uploadDeviceRecentSearches } from "../library/recent-searches";
import { clearPersonalCache, flushPersonal, sendPersonalOutbox, setPersonalUser } from "../personal/account-personal";
import { RECENT_SEARCHES_KEY } from "../query-keys";
import { clearPrefsCache, flushPrefs, sendPrefsOutbox, setPrefsUser } from "./account-prefs";

const noSubscribe = () => () => {};

export function HoondokPrefsSync() {
  const client = useQueryClient();
  // 서버 렌더는 false. 주인 표시는 로그인 때만 바뀌고 그때는 캐시가 먼저 채워지므로 따로 구독하지 않는다
  const owned = useSyncExternalStore(
    noSubscribe,
    () => readDeviceOwner() !== null,
    () => false,
  );
  // useCurrentUser 와 같은 키·옵션 — 주인 표시가 없으면 캐시만 본다
  const query = useQuery({
    queryKey: CURRENT_USER_KEY,
    queryFn: fetchCurrentUser,
    retry: false,
    staleTime: 5 * 60_000,
    enabled: owned,
  });
  const isLoading = query.isPending;
  const isError = query.isError;
  const userId = query.data?.id ?? null;

  useEffect(() => {
    if (isLoading || isError) return;
    if (!userId) {
      clearPrefsCache();
      clearPersonalCache();
      return;
    }
    setPrefsUser(userId);
    setPersonalUser(userId);
    const flush = () => {
      void flushPrefs(userId);
      void flushPersonal(userId);
      void uploadDeviceRecentSearches(userId).then((moved) => {
        if (moved) void client.invalidateQueries({ queryKey: RECENT_SEARCHES_KEY });
      });
    };
    const leave = () => {
      void sendPrefsOutbox(userId, { keepalive: true });
      void sendPersonalOutbox(userId, { keepalive: true });
    };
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
      void sendPersonalOutbox(userId);
    };
  }, [client, isLoading, isError, userId]);

  return null;
}
