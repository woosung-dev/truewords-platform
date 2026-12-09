"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { StatusBadge } from "@/components/status-badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { loadErrorMessage } from "@/features/hoondok/api-errors";
import { kstTodayIso } from "@/features/hoondok/dates";
import { aiDailyAPI, statusBadge } from "./api";

export function AiDailyList() {
  const today = kstTodayIso();
  const query = useQuery({
    queryKey: ["ai-daily", "list"],
    queryFn: aiDailyAPI.list,
    // 생성 중인 행이 있으면 5초마다 상태를 다시 읽는다
    refetchInterval: (q) => (q.state.data?.some((row) => row.status === "generating") ? 5000 : false),
  });
  const rows = query.data ?? [];
  return (
    <div className="page-wide space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">AI 훈독 콘텐츠</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            천성경 절의 말씀 범위로 AI가 훈독 4단계 글을 만들고, 편집한 뒤 편성표에 날짜를 정합니다.
          </p>
        </div>
        <Link href="/hoondok/ai-daily/new" className={buttonVariants()}>
          새 콘텐츠 만들기
        </Link>
      </header>
      {query.isPending && <p role="status">목록을 불러오고 있어요.</p>}
      {query.isError && (
        <div role="alert" className="space-y-3">
          <p>{loadErrorMessage(query.error, "목록을 불러오지 못했어요")}</p>
          <Button variant="outline" onClick={() => void query.refetch()}>
            다시 불러오기
          </Button>
        </div>
      )}
      {query.isSuccess && rows.length === 0 && (
        <p className="text-sm text-muted-foreground">아직 만든 콘텐츠가 없어요.</p>
      )}
      {rows.length > 0 && (
        <ul className="divide-y overflow-hidden rounded-xl border bg-card">
          {rows.map((row) => {
            const badge = statusBadge(row, today);
            return (
              <li key={row.id}>
                <Link
                  href={`/hoondok/ai-daily/${row.id}`}
                  className="flex min-h-11 flex-wrap items-center gap-3 px-4 py-3 hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <span className="min-w-0 basis-full sm:basis-auto sm:flex-1">
                    <span className="font-medium">{row.title ?? "(제목 없음)"}</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">{row.location_label}</span>
                  </span>
                  <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
                    <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
                    {row.status === "ready" && !row.quote_ok && (
                      <StatusBadge tone="danger">오늘의 문장 원문 불일치</StatusBadge>
                    )}
                    <span>{new Date(row.updated_at).toLocaleDateString("ko-KR")}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
