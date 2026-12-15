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
    // 화면 목록을 원본으로 두고 서버 id 만 채운다. 보내는 사이에 지운 말은 서버에서도 지운다.
    onSuccess: (saved, text) => {
      const current = client.getQueryData<RecentSearches>(key)?.items ?? [];
      const byQuery = new Map(saved.items.map((row) => [row.query, row]));
      client.setQueryData<RecentSearches>(key, { items: current.map((row) => byQuery.get(row.query) ?? row) });
      const dropped = byQuery.get(text);
      if (dropped && !current.some((row) => row.query === text)) remove.mutate(dropped.id);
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
      setItems((old) => old.filter((row) => row.query !== item.query));
      if (item.id) remove.mutate(item.id);
    },
    clear() {
      if (!userId) {
        clearRecentSearches();
        return;
      }
      setItems(() => []);
      clear.mutate();
    },
  };
}
