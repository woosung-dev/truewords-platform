"use client";

// 북마크(API-HD-155) React Query 어댑터. 로그인 전용이라 비로그인은 요청을 보내지 않는다.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { BookmarkInput, BookmarkItem } from "@truewords/api-client-ts/types";
import { PASSAGE_BOOKMARKS_KEY, passageBookmarksKey } from "../query-keys";
import { libraryAPI } from "./api";

const NO_BOOKMARKS: BookmarkItem[] = [];
const EXCERPT_MAX = 200;

/** 북마크 목록(최신순). volume 을 주면 그 권만, 없으면 전체다. */
export function useBookmarks(isEnabled: boolean, volume?: string) {
  const query = useQuery({
    queryKey: passageBookmarksKey(volume),
    queryFn: () => libraryAPI.bookmarks(volume),
    enabled: isEnabled,
    retry: false,
    staleTime: 0,
  });
  return {
    items: query.data?.items ?? NO_BOOKMARKS,
    isPending: query.isPending,
    isError: query.isError,
    refetch: query.refetch,
  };
}

/** 북마크 더하기·빼기. 끝나면 권별 목록과 전체 목록을 함께 다시 읽고, 다 읽을 때까지 isPending 이다. */
export function useBookmarkWriter() {
  const client = useQueryClient();
  const onSettled = () => client.invalidateQueries({ queryKey: PASSAGE_BOOKMARKS_KEY });
  const add = useMutation({ mutationFn: (input: BookmarkInput) => libraryAPI.addBookmark(input), onSettled });
  const remove = useMutation({
    mutationFn: (ids: readonly string[]) => Promise.all(ids.map((id) => libraryAPI.removeBookmark(id))),
    onSettled,
  });
  return { add, remove, isPending: add.isPending || remove.isPending };
}

/** 목록에 보일 본문 앞부분. 보이는 글이 없으면 대신할 이름을 쓴다(서버는 빈 글을 받지 않는다). */
export function bookmarkExcerpt(text: string, fallback: string): string {
  return (text.replace(/\s+/g, " ").trim() || fallback).slice(0, EXCERPT_MAX);
}
