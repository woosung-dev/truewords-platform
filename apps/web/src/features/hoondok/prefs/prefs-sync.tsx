"use client";

// 비로그인 값 계정 맞추기. 훈독 레이아웃에 하나만 둔다 — 어느 화면으로 들어와도 로그인이 확인되면
// 기기·탭 값(화면 설정·최근 검색·맞춤 답·한 줄·읽음 표시·이어 읽기)을 한 번 올리고, 남은 outbox 를 보내고, 서버 값을 읽는다.
// 순서는 account-prefs.ts·account-personal.ts·note-sync.ts·read-sync.ts. 비로그인 값은 각 파일이 기기 주인일 때만 올린다.
// 비로그인 네 단계 훈독 임시본(탭 sessionStorage)은 간직하기 버튼(마침 시트·마친 화면)으로 시작한 로그인일 때(간직 표시)만, 같은 날(05시 경계)이고 시작한 진행이면 handOffDraft 로 한 번 넘긴다 —
// /meditate 로 돌아가지 않아도 홈 별·이번 주 기록이 바로 맞춰진다. 표시가 없거나 날짜가 다른 임시본은 두고(다른 날 것은 /meditate 가 지운다), 서버 409 가 마지막 막이다.
// 로그인이 아님이 확인되면(세션 만료 포함) 계정 설정·맞춤 답 캐시를 지운다. /me 가 네트워크 오류면 아무것도 바꾸지 않는다.
// 이 컴포넌트는 주인 표시가 없으면 /me 를 직접 묻지 않는다(다른 화면이 useCurrentUser 로 물으면 같은 캐시를 함께 본다).
// 로그인하면 completeSignIn 이 같은 캐시에 사용자를 넣으므로 그때 맞춘다.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useSyncExternalStore } from "react";
import { OWNER_KEY, readDeviceOwner } from "@/features/identity/device-owner";
import { currentUserQueryOptions } from "@/features/identity/use-current-user";
import { flushReading } from "../library/read-sync";
import { uploadDeviceRecentSearches } from "../library/recent-searches";
import { canHandOffToday, hasKeepIntent, readGuestDraft } from "../meditate/guest-draft";
import { handOffDraft } from "../meditate/handoff";
import { flushNotes } from "../note/note-sync";
import { clearPersonalCache, flushPersonal, sendPersonalOutbox, setPersonalUser } from "../personal/account-personal";
import { NOTES_KEY, READ_RANGES_KEY, READING_POSITIONS_KEY, RECENT_SEARCHES_KEY } from "../query-keys";
import { pageReload } from "../service-worker";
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
  const query = useQuery({ ...currentUserQueryOptions, enabled: owned });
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
      const draft = readGuestDraft();
      if (hasKeepIntent() && canHandOffToday(draft)) void handOffDraft(client, userId, draft);
      void flushPrefs(userId);
      void flushPersonal(userId);
      void uploadDeviceRecentSearches(userId).then((moved) => {
        if (moved) void client.invalidateQueries({ queryKey: RECENT_SEARCHES_KEY });
      });
      void flushNotes(userId).then((moved) => {
        if (moved > 0) void client.invalidateQueries({ queryKey: NOTES_KEY });
      });
      void flushReading(userId).then((moved) => {
        if (moved === 0) return;
        void client.invalidateQueries({ queryKey: READ_RANGES_KEY });
        void client.invalidateQueries({ queryKey: READING_POSITIONS_KEY });
      });
    };
    // 다른 탭에서 다른 계정이 로그인하면 쿠키는 이미 그 계정 것이다. 이 탭에서 적는 글이 그 계정에 저장되지 않게 새로고침하고,
    // 남은 대기열도 보내지 않는다.
    let isSwitched = false;
    const onOwnerChange = (event: StorageEvent) => {
      if (event.key !== OWNER_KEY || !event.newValue || event.newValue === userId) return;
      isSwitched = true;
      pageReload.run();
    };
    const leave = () => {
      if (isSwitched) return;
      void sendPrefsOutbox(userId, { keepalive: true });
      void sendPersonalOutbox(userId, { keepalive: true });
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") leave();
    };
    flush();
    window.addEventListener("online", flush);
    window.addEventListener("pagehide", leave);
    window.addEventListener("storage", onOwnerChange);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("online", flush);
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("storage", onOwnerChange);
      document.removeEventListener("visibilitychange", onVisibility);
      if (isSwitched) return;
      void sendPrefsOutbox(userId);
      void sendPersonalOutbox(userId);
    };
  }, [client, isLoading, isError, userId]);

  return null;
}
