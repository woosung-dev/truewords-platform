"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { AdminPageHeader } from "@/components/admin-page-header";
import { QueryErrorNotice } from "@/components/query-error-notice";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { analyticsAPI } from "@/features/analytics/api";

import { formatDateTime } from "@/features/analytics/format";
import type { QuerySortKey } from "@/features/analytics/types";

const QueryDetailModal = dynamic(() => import("@/features/analytics/components/query-detail-modal"));

const DAYS_OPTIONS = [7, 30, 90, 365];
const SORT_LABEL: Record<QuerySortKey, string> = {
  count_desc: "횟수 많은 순",
  count_asc: "횟수 적은 순",
  recent_desc: "최신순",
  recent_asc: "오래된 순",
};

function updateParams(changes: Record<string, string | number>) {
  const params = new URLSearchParams(window.location.search);
  for (const [key, value] of Object.entries(changes)) {
    if (value === "") params.delete(key);
    else params.set(key, String(value));
  }
  window.history.pushState(null, "", `/analytics/queries?${params.toString()}`);
}

export default function QueriesExplorerPage() {
  const sp = useSearchParams();

  const q = sp.get("q") ?? "";
  const days = DAYS_OPTIONS.find((option) => option === Number(sp.get("days"))) ?? 30;
  const sort = (Object.keys(SORT_LABEL) as QuerySortKey[]).find((option) => option === sp.get("sort")) ?? "count_desc";
  const pageParam = Number(sp.get("page"));
  const page = Number.isSafeInteger(pageParam) && pageParam > 0 ? pageParam : 1;
  const size = 50;

  const [selectedQuery, setSelectedQuery] = useState<{ query: string; open: boolean } | null>(null);
  const search = useCallback((value: string) => updateParams({ q: value, page: 1 }), []);

  const { data, isLoading, isError, isFetching, isPlaceholderData, refetch } = useQuery({
    queryKey: ["queries", q, days, sort, page, size],
    queryFn: () => analyticsAPI.getQueries({ q, days, sort, page, size }),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });

  const totalPages = data ? Math.max(1, Math.ceil(data.total / size)) : 1;

  return (
    <div className="space-y-6 page-wide">
      <AdminPageHeader
        title="질문 탐색"
        actions={
          <Link
            href={days === 7 ? "/analytics?days=7" : "/analytics"}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <ChevronLeft aria-hidden="true" />
            검색 분석
          </Link>
        }
      />
      <section
        aria-labelledby="query-results"
        aria-busy={isFetching}
        className="min-w-0 overflow-hidden rounded-lg border bg-card"
      >
        <header className="flex flex-wrap items-baseline gap-2 border-b px-4 py-3">
          <h2 id="query-results" className="text-base font-semibold">
            검색된 질문
          </h2>
          {data && !isPlaceholderData && (
            <span className="text-xs tabular-nums text-muted-foreground">{data.total.toLocaleString()}건</span>
          )}
        </header>
        <div className="flex flex-wrap items-end gap-3 border-b p-4">
          <div className="min-w-0 w-full space-y-1 md:w-auto md:min-w-48 md:flex-1">
            <label htmlFor="query-search" className="block text-xs font-medium text-muted-foreground">
              질문 검색
            </label>
            <span className="relative block">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <QuerySearchInput query={q} onSearch={search} />
            </span>
          </div>
          <div className="min-w-0 flex-1 space-y-1 md:max-w-36">
            <label htmlFor="query-days" className="block text-xs font-medium text-muted-foreground">
              기간
            </label>
            <NativeSelect
              id="query-days"
              value={days}
              onChange={(e) => updateParams({ days: Number(e.target.value), page: 1 })}
            >
              {DAYS_OPTIONS.map((d) => (
                <option key={d} value={d}>
                  최근 {d}일
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="min-w-0 flex-1 space-y-1 md:max-w-40">
            <label htmlFor="query-sort" className="block text-xs font-medium text-muted-foreground">
              정렬
            </label>
            <NativeSelect
              id="query-sort"
              value={sort}
              onChange={(e) => updateParams({ sort: e.target.value, page: 1 })}
            >
              {(Object.keys(SORT_LABEL) as QuerySortKey[]).map((k) => (
                <option key={k} value={k}>
                  {SORT_LABEL[k]}
                </option>
              ))}
            </NativeSelect>
          </div>
        </div>

        {isLoading && !data ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 10 }).map((_, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: 개수만 정한 로딩 스켈레톤이라 순서가 바뀌지 않는다
              <Skeleton key={i} className="h-8 w-full" />
            ))}
          </div>
        ) : isError ? (
          <div className="p-4">
            <QueryErrorNotice
              message="질문 목록을 불러오지 못했습니다."
              isRetrying={isFetching}
              onRetry={() => void refetch()}
            />
          </div>
        ) : !data || data.items.length === 0 ? (
          <div className="space-y-2 py-8 text-center">
            <p className="text-sm text-muted-foreground">조건에 맞는 질문이 없습니다</p>
            {q && (
              <Button size="sm" variant="outline" onClick={() => updateParams({ q: "", page: 1 })}>
                검색어 지우기
              </Button>
            )}
          </div>
        ) : (
          <section className="@container min-w-0" aria-label="질문 목록">
            <table className="w-full text-sm @max-[40rem]:block">
              <thead className="@max-[40rem]:sr-only">
                <tr className="bg-admin-muted/50 border-b">
                  <th className="py-2 px-3 text-left text-xs font-medium text-muted-foreground min-w-12 whitespace-nowrap">
                    순위
                  </th>
                  <th className="py-2 px-3 text-left text-xs font-medium text-muted-foreground">질문</th>
                  <th className="py-2 px-3 text-right text-xs font-medium text-muted-foreground min-w-16 whitespace-nowrap">
                    횟수
                  </th>
                  <th className="py-2 px-3 text-right text-xs font-medium text-muted-foreground whitespace-nowrap">
                    부정 피드백
                  </th>
                  <th className="py-2 px-3 text-right text-xs font-medium text-muted-foreground min-w-36 whitespace-nowrap">
                    최근 발생
                  </th>
                </tr>
              </thead>
              <tbody className="@max-[40rem]:block">
                {data.items.map((item, i) => {
                  const rank = (page - 1) * size + i + 1;
                  return (
                    <tr
                      // biome-ignore lint/suspicious/noArrayIndexKey: 순위 순서대로 받은 읽기 전용 목록이라 순서가 바뀌지 않는다
                      key={`${item.query_text}-${i}`}
                      className={
                        (i !== 0 ? "border-t " : "") +
                        "cursor-pointer hover:bg-admin-muted/40 transition-colors @max-[40rem]:grid @max-[40rem]:grid-cols-[2rem_1fr_1fr] @max-[40rem]:items-center @max-[40rem]:gap-x-2 @max-[40rem]:p-3 @max-[40rem]:[&>td]:p-0"
                      }
                      onClick={() => setSelectedQuery({ query: item.query_text, open: true })}
                    >
                      <td className="py-2 px-3 text-muted-foreground font-mono text-xs whitespace-nowrap">{rank}</td>
                      <td className="py-2 px-3 max-w-0 w-full @max-[40rem]:col-span-2 @max-[40rem]:max-w-none">
                        <button
                          type="button"
                          title={item.query_text}
                          aria-label={`${item.query_text} 상세 보기`}
                          className="block w-full truncate rounded-sm text-left text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring @max-[40rem]:min-h-11 @max-[40rem]:whitespace-normal @max-[40rem]:font-semibold"
                          onClick={(event) => {
                            event.stopPropagation();
                            setSelectedQuery({ query: item.query_text, open: true });
                          }}
                        >
                          {item.query_text}
                        </button>
                      </td>
                      <td className="py-2 px-3 text-right font-medium whitespace-nowrap @max-[40rem]:col-start-2 @max-[40rem]:text-left @max-[40rem]:text-xs">
                        <span className="hidden text-muted-foreground @max-[40rem]:inline">질문 횟수 · </span>
                        {item.count.toLocaleString()}
                      </td>
                      <td className="py-2 px-3 text-right whitespace-nowrap @max-[40rem]:col-start-3 @max-[40rem]:text-left @max-[40rem]:text-xs">
                        <span className="hidden text-muted-foreground @max-[40rem]:inline">부정 피드백 · </span>
                        {item.negative_feedback_count > 0 ? (
                          <span className="text-destructive font-medium">{item.negative_feedback_count}</span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="py-2 px-3 text-right text-xs text-muted-foreground whitespace-nowrap @max-[40rem]:col-span-2 @max-[40rem]:col-start-2 @max-[40rem]:text-left">
                        <span className="hidden @max-[40rem]:inline">최근 발생 · </span>
                        {formatDateTime(item.latest_at)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        )}

        {/* 페이지네이션 */}
        {data && data.total > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2.5 text-xs">
            <span className="text-muted-foreground">페이지당 {size}개</span>
            <div className="flex items-center gap-1">
              <Button
                size="sm"
                variant="outline"
                aria-label="이전 페이지"
                disabled={page <= 1 || isFetching}
                onClick={() => updateParams({ page: page - 1 })}
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </Button>
              <span className="px-2 font-mono">
                {page} / {totalPages}
              </span>
              <Button
                size="sm"
                variant="outline"
                aria-label="다음 페이지"
                disabled={page >= totalPages || isFetching}
                onClick={() => updateParams({ page: page + 1 })}
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        )}
      </section>

      {/* 질문 상세 모달 (기존 재사용) */}
      {selectedQuery !== null && (
        <QueryDetailModal
          open={selectedQuery.open}
          onOpenChange={(open) => {
            setSelectedQuery((current) => (current ? { ...current, open } : null));
          }}
          queryText={selectedQuery.query}
          days={days}
        />
      )}
    </div>
  );
}

/** URL의 검색 결과가 갱신돼도 입력 포커스는 유지하고, 뒤로 가면 당시 검색어를 복원한다. */
function QuerySearchInput({ query, onSearch }: { query: string; onSearch: (value: string) => void }) {
  const [draft, setDraft] = useState({ url: query, value: query, sent: null as string | null });
  if (draft.url !== query) {
    setDraft({ url: query, value: query === draft.sent ? draft.value : query, sent: null });
  }
  useEffect(() => {
    if (draft.value === query || draft.value === draft.sent) return;
    const timer = setTimeout(() => {
      setDraft((current) => ({ ...current, sent: draft.value }));
      onSearch(draft.value);
    }, 300);
    return () => clearTimeout(timer);
  }, [draft.value, draft.sent, query, onSearch]);
  return (
    <Input
      id="query-search"
      aria-label="질문 검색"
      type="text"
      value={draft.value}
      onChange={(event) => setDraft({ ...draft, value: event.target.value })}
      placeholder="질문 검색..."
      className="pl-9"
    />
  );
}
