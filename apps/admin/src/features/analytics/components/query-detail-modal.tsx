"use client";

import { Dialog } from "@base-ui/react/dialog";
import { skipToken, useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { DialogContent } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { analyticsAPI } from "@/features/analytics/api";
import QueryDetailOccurrence from "./query-detail-occurrence";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  queryText: string | null;
  days?: number;
}

export default function QueryDetailModal({ open, onOpenChange, queryText, days = 30 }: Props) {
  const enabled = open && !!queryText;

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["query-details", queryText, days],
    queryFn: queryText ? () => analyticsAPI.getQueryDetails(queryText, days) : skipToken,
    enabled,
    staleTime: 30_000,
  });

  // 모달이 열리거나 데이터가 바뀌면 렌더 중에 펼침 상태를 첫 발생만 펼친 상태로 되돌린다.
  const [expanded, setExpanded] = useState((): Record<number, boolean> => (open && data ? { 0: true } : {}));
  const [seen, setSeen] = useState({ open, data });
  if (seen.open !== open || seen.data !== data) {
    setSeen({ open, data });
    if (open && data) setExpanded({ 0: true });
  }

  const toggle = (i: number) => setExpanded((prev) => ({ ...prev, [i]: !prev[i] }));

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] max-w-3xl max-md:h-dvh max-md:max-h-dvh max-md:w-full max-md:rounded-none">
        {/* 헤더 */}
        <div className="flex shrink-0 items-start justify-between gap-3 border-b px-4 py-4 sm:px-6">
          <div className="min-w-0 flex-1">
            <Dialog.Title className="text-base font-semibold line-clamp-2 break-words">
              {queryText ?? "질문 상세"}
            </Dialog.Title>
            <Dialog.Description className="text-xs text-muted-foreground mt-1">
              {data
                ? `총 ${data.total_count}건 발생 · 최근 ${data.days}일` +
                  (data.total_count > data.returned_count ? ` (상위 ${data.returned_count}건만 표시)` : "")
                : isError
                  ? "질문 상세 조회 실패"
                  : "불러오는 중..."}
            </Dialog.Description>
          </div>
          <Dialog.Close
            aria-label="닫기"
            className="inline-flex max-md:size-11 items-center justify-center rounded-lg p-1 text-muted-foreground hover:bg-admin-muted hover:text-foreground transition-colors shrink-0"
          >
            <X className="h-4 w-4" />
          </Dialog.Close>
        </div>

        {/* 본문 */}
        <div className="min-h-0 space-y-3 overflow-y-auto px-4 py-4 sm:px-6">
          {isLoading && (
            <div className="space-y-3">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-20 w-full" />
              ))}
            </div>
          )}

          {isError && (
            <div className="flex flex-col items-center gap-3 py-10">
              <p className="text-sm text-muted-foreground">상세 정보를 불러오지 못했습니다</p>
              <Button size="sm" variant="outline" onClick={() => refetch()}>
                다시 시도
              </Button>
            </div>
          )}

          {!isLoading && !isError && data && data.occurrences.length === 0 && (
            <p className="text-sm text-muted-foreground py-10 text-center">최근 {days}일 내 발생이 없습니다</p>
          )}

          {!isLoading &&
            !isError &&
            data?.occurrences.map((occ, i) => (
              <QueryDetailOccurrence
                key={occ.search_event_id}
                index={i}
                occurrence={occ}
                expanded={!!expanded[i]}
                onToggle={() => toggle(i)}
              />
            ))}
        </div>
      </DialogContent>
    </Dialog.Root>
  );
}
