"use client";

// 최근 검색의 로그인/비로그인 갈래. 로그인: 계정 목록(API-HD-122~125)을 React Query 로 읽고 바꾼 값은 화면에 바로 반영한다.
// 기기에는 남기지 않는다 — 보내기 실패는 메모리에서 몇 번 다시 시도하고 그래도 안 되면 다음에 서버 목록으로 돌아간다.
// 비로그인: 이 탭 임시본(recent-searches.ts). 검색어는 로그·오류 수집에 싣지 않는다.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { RecentSearches } from "@truewords/api-client-ts/types";
import { useSyncExternalStore } from "react";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { recentSearchesKey } from "../query-keys";
import { libraryAPI } from "./api";
import {
  appendRecentSearch,
  clearRecentSearches,
  EMPTY_RECENT,
  RECENT_MAX,
  readRecentSearches,
  removeRecentSearch,
  subscribeRecentSearches,
} from "./recent-searches";

/** id 는 계정 행 id. 비로그인이거나 아직 저장 전이면 null */
export type RecentItem = { id: string | null; query: string };

const EMPTY_ITEMS: readonly RecentItem[] = [];

// 사용자가 지운 말 — 저장 응답이 늦게 와도 다시 보이지 않게 한다. 검색창·목록이 다른 훅 인스턴스라 모듈에서 함께 본다.
// 같은 말을 다시 찾으면 표시를 푼다. 브라우저 메모리에만 있고 검색어를 어디에도 보내지 않는다.
const removedQueries = new Set<string>();

export function useRecentSearches() {
  const { user, isLoading } = useCurrentUser();
  const userId = user?.id ?? null;
  const client = useQueryClient();
  const key = recentSearchesKey(userId);
  const guest = useSyncExternalStore(subscribeRecentSearches, readRecentSearches, () => EMPTY_RECENT as string[]);
  const query = useQuery({
    queryKey: key,
    queryFn: () => libraryAPI.recentSearches(),
    enabled: Boolean(userId),
    retry: 1,
  });

  const setItems = (update: (items: RecentSearches["items"]) => RecentSearches["items"]) =>
    client.setQueryData<RecentSearches>(key, (old) => ({ items: update(old?.items ?? []) }));

  const add = useMutation({
    mutationFn: (text: string) => libraryAPI.addRecentSearches([text]),
    retry: 2,
    // 서버 목록이 원본이다. 그 사이 지운 말은 빼고, 이 말을 지웠다면 서버에서도 지운다.
    // 아직 저장 응답을 기다리는 다른 말(id "")은 앞에 남긴다.
    onSuccess: (saved, text) => {
      const savedQueries = new Set(saved.items.map((row) => row.query));
      const waiting = (client.getQueryData<RecentSearches>(key)?.items ?? []).filter(
        (row) => row.id === "" && !savedQueries.has(row.query) && !removedQueries.has(row.query),
      );
      const visible = saved.items.filter((row) => !removedQueries.has(row.query));
      client.setQueryData<RecentSearches>(key, { items: [...waiting, ...visible].slice(0, RECENT_MAX) });
      const own = saved.items.find((row) => row.query === text);
      if (own && removedQueries.has(text)) remove.mutate(own.id);
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => libraryAPI.removeRecentSearch(id),
    retry: 2,
    // 실패하면(이미 지워진 404 포함) 서버 목록으로 맞춘다
    onError: () => void client.invalidateQueries({ queryKey: key }),
  });
  const clear = useMutation({
    mutationFn: () => libraryAPI.clearRecentSearches(),
    retry: 2,
    onError: () => void client.invalidateQueries({ queryKey: key }),
  });

  const items: readonly RecentItem[] = userId
    ? (query.data?.items.map((item) => ({ id: item.id, query: item.query })) ?? EMPTY_ITEMS)
    : isLoading
      ? EMPTY_ITEMS
      : guest.map((text) => ({ id: null, query: text }));

  return {
    items,
    /** 찾기를 눌렀을 때 — 같은 말은 맨 앞으로 */
    remember(text: string) {
      if (!userId) {
        appendRecentSearch(text);
        return;
      }
      removedQueries.delete(text);
      // 늦게 도착하는 목록 응답이 방금 넣은 말을 덮지 않게 한다
      void client.cancelQueries({ queryKey: key });
      setItems((old) =>
        [{ id: "", query: text, searched_at: "" }, ...old.filter((item) => item.query !== text)].slice(0, RECENT_MAX),
      );
      add.mutate(text);
    },
    remove(item: RecentItem) {
      if (!userId) {
        removeRecentSearch(item.query);
        return;
      }
      removedQueries.add(item.query);
      setItems((old) => old.filter((row) => row.query !== item.query));
      if (item.id) remove.mutate(item.id);
    },
    clear() {
      if (!userId) {
        clearRecentSearches();
        return;
      }
      for (const row of client.getQueryData<RecentSearches>(key)?.items ?? []) removedQueries.add(row.query);
      setItems(() => []);
      clear.mutate();
    },
  };
}
