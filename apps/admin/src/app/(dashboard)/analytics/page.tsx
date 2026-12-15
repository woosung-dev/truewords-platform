"use client";

import { useQuery } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { AdminPageHeader } from "@/components/admin-page-header";
import { Metric, MetricStrip } from "@/components/metric-strip";
import { QueryErrorNotice } from "@/components/query-error-notice";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { analyticsAPI } from "@/features/analytics/api";
import DailyTrendBars from "@/features/analytics/components/daily-trend-bars";
import { ModesChart } from "@/features/analytics/components/modes-chart";

import type { SearchStats, TopQuery } from "@/features/analytics/types";

const QueryDetailModal = dynamic(() => import("@/features/analytics/components/query-detail-modal"));

// ─────────────────────────────────────────────
// 검색 결과 처리 유형 — CSS 수평 바
// ─────────────────────────────────────────────
function FallbackDistribution({ stats, loading }: { stats?: SearchStats; loading: boolean }) {
  const total = stats ? stats.fallback_none + stats.fallback_relaxed + stats.fallback_suggestions : 0;

  const rows: {
    label: string;
    key: keyof Pick<SearchStats, "fallback_none" | "fallback_relaxed" | "fallback_suggestions">;
  }[] = [
    { label: "정상", key: "fallback_none" },
    { label: "완화 검색", key: "fallback_relaxed" },
    { label: "질문 제안", key: "fallback_suggestions" },
  ];

  return (
    <Card className="space-y-4">
      <h2 className="text-base font-semibold">검색 결과 처리 유형</h2>
      {loading ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-6 w-full" />
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          {rows.map(({ label, key }) => {
            const count = stats?.[key] ?? 0;
            const pct = total > 0 ? Math.round((count / total) * 100) : 0;
            return (
              <div key={key} className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-muted-foreground">{label}</span>
                  <span className="font-medium">
                    {count.toLocaleString()}
                    <span className="text-muted-foreground ml-1">({pct}%)</span>
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-admin-muted overflow-hidden">
                  <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}

// ─────────────────────────────────────────────
// Top 10 쿼리 테이블
// ─────────────────────────────────────────────
function TopQueriesTable({
  days,
  queries,
  loading,
  onSelect,
}: {
  days: number;
  queries?: TopQuery[];
  loading: boolean;
  onSelect: (queryText: string) => void;
}) {
  return (
    <Card className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold">자주 검색한 질문</h2>
        <Link
          href={`/analytics/queries?days=${days}`}
          className="inline-flex min-h-11 items-center text-sm text-primary hover:underline"
        >
          모두 보기 →
        </Link>
      </div>
      {loading ? (
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: 개수만 정한 로딩 스켈레톤이라 순서가 바뀌지 않는다
            <Skeleton key={i} className="h-8 w-full" />
          ))}
        </div>
      ) : !queries || queries.length === 0 ? (
        <p className="text-sm text-muted-foreground py-4 text-center">인기 질문이 없습니다</p>
      ) : (
        <div className="overflow-hidden rounded-lg border">
          <table className="w-full table-fixed text-sm">
            <thead>
              <tr className="bg-admin-muted/50 border-b">
                <th className="py-2 px-3 text-left text-xs font-medium text-muted-foreground w-14 whitespace-nowrap">
                  순위
                </th>
                <th className="py-2 px-3 text-left text-xs font-medium text-muted-foreground">질문</th>
                <th className="py-2 px-3 text-right text-xs font-medium text-muted-foreground w-16 whitespace-nowrap">
                  횟수
                </th>
              </tr>
            </thead>
            <tbody>
              {queries.map((q, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: 순위 순서대로 받은 읽기 전용 목록이라 순서가 바뀌지 않는다
                <tr key={i} className={`${i !== 0 ? "border-t " : ""}hover:bg-admin-muted/40 transition-colors`}>
                  <td className="py-2 px-3 text-muted-foreground font-mono text-xs">{i + 1}</td>
                  <td className="py-2 px-3">
                    <button
                      type="button"
                      className="block min-h-11 w-full truncate text-left hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                      title={q.query_text}
                      aria-label={`${q.query_text} 상세 보기`}
                      onClick={() => onSelect(q.query_text)}
                    >
                      {q.query_text}
                    </button>
                  </td>
                  <td className="py-2 px-3 text-right font-medium tabular-nums">{q.count.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

// ─────────────────────────────────────────────
// 메인 페이지
// ─────────────────────────────────────────────
// 조회 조건이 응답을 정하므로 쿼리 키에 함께 넣는다. 같은 키를 다른 조건으로 쓰면 캐시가 섞인다.

const TOP_QUERY_LIMIT = 10;

export default function AnalyticsPage() {
  return (
    <Suspense fallback={<Skeleton className="h-52 w-full" />}>
      <SearchAnalytics />
    </Suspense>
  );
}

function SearchAnalytics() {
  const router = useRouter();
  const days = useSearchParams().get("days") === "7" ? 7 : 30;
  const [selectedQuery, setSelectedQuery] = useState<{ query: string; open: boolean } | null>(null);

  const {
    data: stats,
    isLoading: statsLoading,
    isError: statsError,
    isFetching: statsFetching,
    refetch: refetchStats,
  } = useQuery({
    queryKey: ["search-stats", days],
    queryFn: () => analyticsAPI.getSearchStats(days),
  });

  const {
    data: trend,
    isLoading: trendLoading,
    isError: trendError,
    isFetching: trendFetching,
    refetch: refetchTrend,
  } = useQuery({
    queryKey: ["daily-trend", days],
    queryFn: () => analyticsAPI.getDailyTrend(days),
  });

  const {
    data: topQueries,
    isLoading: topQueriesLoading,
    isError: topQueriesError,
    isFetching: topQueriesFetching,
    refetch: refetchTopQueries,
  } = useQuery({
    queryKey: ["top-queries", days, TOP_QUERY_LIMIT],
    queryFn: () => analyticsAPI.getTopQueries(days, TOP_QUERY_LIMIT),
  });

  const {
    data: dailyModes,
    isLoading: dailyModesLoading,
    isError: dailyModesError,
    isFetching: dailyModesFetching,
    refetch: refetchDailyModes,
  } = useQuery({
    queryKey: ["daily-modes", days],
    queryFn: () => analyticsAPI.getDailyModes(days),
  });

  const chartData = trend ?? [];

  return (
    <div className="space-y-6 page-wide">
      <AdminPageHeader
        title="검색 분석"
        description={`최근 ${days}일의 검색량과 응답 품질 · UTC 집계`}
        actions={
          // biome-ignore lint/a11y/useSemanticElements: fieldset 은 기본 테두리·여백·min-width 가 생겨 배치가 바뀌므로 div 에 묶음 역할과 이름만 준다
          <div role="group" aria-label="조회 기간" className="inline-flex gap-1 rounded-md border bg-card p-1">
            {[7, 30].map((period) => (
              <Button
                key={period}
                type="button"
                variant={days === period ? "secondary" : "ghost"}
                className="min-h-8 aria-pressed:font-semibold"
                size="sm"
                aria-pressed={days === period}
                onClick={() => router.replace(`/analytics?days=${period}`, { scroll: false })}
              >
                최근 {period}일
              </Button>
            ))}
          </div>
        }
      />

      {/* 통계 카드 4개 */}
      {statsError && (
        <QueryErrorNotice
          message="검색 통계를 불러오지 못했습니다."
          hasPreviousData={stats !== undefined}
          isRetrying={statsFetching}
          onRetry={() => void refetchStats()}
        />
      )}
      <div className="rounded-lg border bg-card px-4 sm:px-5 [&_dl]:border-0">
        <MetricStrip>
          <Metric label="총 검색 수" value={stats?.total_searches.toLocaleString() ?? "—"} loading={statsLoading} />
          <Metric
            label="쿼리 재작성률"
            value={stats ? `${(stats.rewrite_rate * 100).toFixed(1)}%` : "—"}
            loading={statsLoading}
          />
          <Metric
            label="결과 없음 비율"
            value={stats ? `${(stats.zero_result_rate * 100).toFixed(1)}%` : "—"}
            loading={statsLoading}
          />
          <Metric
            label="평균 지연 시간"
            value={stats ? `${Math.round(stats.avg_latency_ms).toLocaleString()} ms` : "—"}
            loading={statsLoading}
          />
        </MetricStrip>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {/* 일별 트렌드 차트 */}
        <Card className="min-w-0 space-y-4">
          <div>
            <h2 className="text-base font-semibold">일별 검색량</h2>
            <p className="mt-1 text-xs text-muted-foreground">검색이 기록된 날짜별 건수 · UTC</p>
          </div>
          {trendError && (
            <QueryErrorNotice
              message="일별 검색량을 불러오지 못했습니다."
              hasPreviousData={trend !== undefined}
              isRetrying={trendFetching}
              onRetry={() => void refetchTrend()}
            />
          )}
          {trendError && trend === undefined ? null : trendLoading ? (
            <Skeleton className="h-52 w-full" />
          ) : chartData.length === 0 ? (
            <div className="min-h-24 flex items-center justify-center">
              <p className="text-sm text-muted-foreground">데이터가 없습니다</p>
            </div>
          ) : (
            <DailyTrendBars data={chartData} />
          )}
        </Card>

        {/* BL-6 — 일별 모드 분포 차트 (4주 시범 운영 baseline) */}
        <div className="min-w-0 space-y-3">
          {dailyModesError && (
            <QueryErrorNotice
              message="일별 모드 분포를 불러오지 못했습니다."
              hasPreviousData={dailyModes !== undefined}
              isRetrying={dailyModesFetching}
              onRetry={() => void refetchDailyModes()}
            />
          )}
          {!(dailyModesError && dailyModes === undefined) && (
            <ModesChart rows={dailyModes} loading={dailyModesLoading} />
          )}
        </div>
      </div>

      {/* 하단 2열 */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {!(statsError && stats === undefined) && <FallbackDistribution stats={stats} loading={statsLoading} />}
        <div className="space-y-3">
          {topQueriesError && (
            <QueryErrorNotice
              message="인기 질문을 불러오지 못했습니다."
              hasPreviousData={topQueries !== undefined}
              isRetrying={topQueriesFetching}
              onRetry={() => void refetchTopQueries()}
            />
          )}
          {!(topQueriesError && topQueries === undefined) && (
            <TopQueriesTable
              days={days}
              queries={topQueries}
              loading={topQueriesLoading}
              onSelect={(q) => setSelectedQuery({ query: q, open: true })}
            />
          )}
        </div>
      </div>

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
