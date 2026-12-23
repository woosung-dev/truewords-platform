import type {
  BookmarkInput,
  BookmarkItem,
  BookmarksResponse,
  HighlightInput,
  HighlightItem,
  HighlightPatch,
  HighlightsResponse,
  LibraryResponse,
  ReadingPositionItem,
  ReadingPositionsResponse,
  ReadRanges,
  ReadRangesInput,
  ReadRangesSaved,
  RecentSearches,
  SectionsResponse,
  SeriesDetailResponse,
  WordSearchResponse,
  WordsResponse,
} from "@truewords/api-client-ts/types";
import { hoondokRequest as request } from "../api-client";

/** 원문 요청의 위치 지정 — 모두 없으면 1구간. 우선순위는 chunkId > section > at > page 다.
 *  구간 경계는 목차에 따라 서버가 정한다(API-HD-016). 청크 번호만 알면 `at` 으로 그 청크의 구간을 연다. */
export type WordsQuery = { chunkId?: string; section?: number; at?: number };

export const libraryAPI = {
  list: () => request<LibraryResponse>("/hoondok/library", { cache: "no-store" }),
  search: (query: string, signal?: AbortSignal) =>
    request<WordSearchResponse>(`/hoondok/search?q=${encodeURIComponent(query)}`, { signal, cache: "no-store" }),
  words: (volume: string, page: number, query: WordsQuery = {}, signal?: AbortSignal) => {
    const params = new URLSearchParams({ page: String(page) });
    if (query.chunkId) params.set("chunk_id", query.chunkId);
    if (query.section !== undefined) params.set("section", String(query.section));
    if (query.at !== undefined) params.set("at", String(query.at));
    return request<WordsResponse>(`/hoondok/words/${encodeURIComponent(volume)}?${params}`, {
      signal,
      cache: "no-store",
    });
  },
  /** API-HD-023 저작물 한 건의 권 목록. 허용 0건이면 404 다. */
  series: (series: string, signal?: AbortSignal) =>
    request<SeriesDetailResponse>(`/hoondok/library/${encodeURIComponent(series)}`, { signal, cache: "no-store" }),
  /** API-HD-024 장 목차. 0건이면 빈 배열이고 화면은 "원문 구간 N" 으로 폴백한다. */
  sections: (volume: string, signal?: AbortSignal) =>
    request<SectionsResponse>(`/hoondok/sections/${encodeURIComponent(volume)}`, { signal, cache: "no-store" }),
  // --- 아래는 모두 로그인(`hoondok_token`) 필요. 쓰기는 SDK 전송층이 X-Requested-With 를 붙인다.
  readingPositions: (limit = 5) =>
    request<ReadingPositionsResponse>(`/hoondok/me/reading-positions?limit=${limit}`, { cache: "no-store" }),
  /** API-HD-118 이 권에서 끝까지 읽은 범위(로그인). 없으면 ranges=[] */
  readRanges: (volume: string) =>
    request<ReadRanges>(`/hoondok/me/read-ranges?volume=${encodeURIComponent(volume)}`, { cache: "no-store" }),
  /** API-HD-119 읽은 범위 더하기 — 서버 범위와 합친 값을 돌려준다. keepalive 는 페이지를 떠나는 순간 보내기용 */
  addReadRanges: (body: ReadRangesInput, keepalive = false) =>
    request<ReadRangesSaved>("/hoondok/me/read-ranges", { method: "POST", body: JSON.stringify(body), keepalive }),
  /** API-HD-122 내 최근 검색(최근 것이 앞) */
  recentSearches: () => request<RecentSearches>("/hoondok/me/recent-searches", { cache: "no-store" }),
  /** API-HD-123 검색어 더하기 — 검색어는 주소가 아니라 본문으로 보낸다(접근 로그). 저장 뒤 목록을 돌려준다 */
  addRecentSearches: (queries: string[]) =>
    request<RecentSearches>("/hoondok/me/recent-searches", { method: "POST", body: JSON.stringify({ queries }) }),
  /** API-HD-124 한 개 지우기(행 id). 없으면 404 */
  removeRecentSearch: (id: string) =>
    request<void>(`/hoondok/me/recent-searches/${encodeURIComponent(id)}`, { method: "DELETE" }),
  /** API-HD-125 모두 지우기 */
  clearRecentSearches: () => request<void>("/hoondok/me/recent-searches", { method: "DELETE" }),
  saveReadingPosition: (volume: string, chunkIndex: number) =>
    request<ReadingPositionItem>(`/hoondok/me/reading-position/${encodeURIComponent(volume)}`, {
      method: "PUT",
      body: JSON.stringify({ chunk_index: chunkIndex }),
    }),
  /** API-HD-155 북마크 목록(최신순, 서버 상한 500건) */
  bookmarks: (volume?: string) =>
    request<BookmarksResponse>(`/hoondok/me/bookmarks${volume ? `?volume=${encodeURIComponent(volume)}` : ""}`, {
      cache: "no-store",
    }),
  addBookmark: (input: BookmarkInput) =>
    request<BookmarkItem>("/hoondok/me/bookmarks", { method: "POST", body: JSON.stringify(input) }),
  removeBookmark: (id: string) =>
    request<void>(`/hoondok/me/bookmarks/${encodeURIComponent(id)}`, { method: "DELETE" }),
  /** API-HD-053 구절 형광펜 목록(최신순, 서버 상한 500건). */
  highlights: (query: { volume?: string; limit?: number } = {}) => {
    const params = new URLSearchParams();
    if (query.volume) params.set("volume", query.volume);
    if (query.limit !== undefined) params.set("limit", String(query.limit));
    const suffix = params.size > 0 ? `?${params}` : "";
    return request<HighlightsResponse>(`/hoondok/me/highlights${suffix}`, { cache: "no-store" });
  },
  createHighlight: (input: HighlightInput) =>
    request<HighlightItem>("/hoondok/me/highlights", { method: "POST", body: JSON.stringify(input) }),
  /** 보낸 필드만 바꾼다. `note: null` 이면 메모만 지우고 형광펜은 남는다. */
  updateHighlight: (id: string, patch: HighlightPatch) =>
    request<HighlightItem>(`/hoondok/me/highlights/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    }),
  deleteHighlight: (id: string) =>
    request<void>(`/hoondok/me/highlights/${encodeURIComponent(id)}`, { method: "DELETE" }),
};

/** searchQuery 는 원문 뷰가 검색어에 밑줄을 긋는 데만 쓴다 — 원문 API 로는 보내지 않는다. */
export function wordsHref(volume: string, chunkId?: string | null, searchQuery?: string): string {
  const base = `/words/${encodeURIComponent(volume)}`;
  if (!chunkId) return base;
  const q = searchQuery ? `&q=${encodeURIComponent(searchQuery)}` : "";
  return `${base}?chunk_id=${encodeURIComponent(chunkId)}${q}`;
}
export function wordsPageHref(volume: string, page: number): string {
  return `${wordsHref(volume)}?page=${page}`;
}
/** 청크 번호를 품는 구간. 이어 읽기처럼 chunk_index 만 아는 곳이 쓴다 — 구간 번호는 서버만 안다. */
export function wordsAtHref(volume: string, chunkIndex: number): string {
  return `${wordsHref(volume)}?at=${chunkIndex}`;
}
export function wordsSectionHref(volume: string, position: number): string {
  return `${wordsHref(volume)}?section=${position}`;
}
export function seriesHref(series: string): string {
  return `/library/${encodeURIComponent(series)}`;
}
/** 사람에게 보이는 단락 번호(1부터). 저장·API 키는 0부터인 chunk_index 그대로다(PLAN-HD-008). */
export function verseNumber(chunkIndex: number): number {
  return chunkIndex + 1;
}
