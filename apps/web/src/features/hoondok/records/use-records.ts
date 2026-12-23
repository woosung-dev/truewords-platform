"use client";

import { useQuery } from "@tanstack/react-query";
import { libraryAPI } from "../library/api";
import { useBookmarks } from "../library/use-bookmarks";
import { highlightsKey } from "../query-keys";
import { type RecordSet, toRecords } from "./records";

/**
 * 내 형광펜·노트(API-HD-053)와 북마크(API-HD-155). 각각 상한 500, 최신순.
 * 정원 '나의 기록'과 나의 기록 화면이 같은 캐시를 본다. 원문에서 기록을 바꾸면 접두 무효화로 함께 새로 읽는다.
 * 기록은 로그인 전용이라 비로그인은 요청을 보내지 않는다 — 401 을 오류로 쌓지 않기 위해서다.
 */
export function useRecords(isEnabled: boolean) {
  const highlights = useQuery({
    queryKey: highlightsKey(),
    queryFn: () => libraryAPI.highlights(),
    enabled: isEnabled,
    retry: false,
    staleTime: 0,
  });
  const bookmarks = useBookmarks(isEnabled);
  const data: RecordSet | undefined =
    highlights.data && !bookmarks.isPending ? toRecords(highlights.data.items, bookmarks.items) : undefined;
  return {
    data,
    isError: highlights.isError,
    /** 북마크만 못 읽은 경우 — 형광펜·노트는 그대로 보이고 북마크 탭에서만 알린다 */
    isBookmarkError: bookmarks.isError,
    refetch: () => {
      void highlights.refetch();
      void bookmarks.refetch();
    },
  };
}
