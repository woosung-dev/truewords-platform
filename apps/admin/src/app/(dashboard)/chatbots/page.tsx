"use client";

import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Pencil, Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { AdminPageHeader } from "@/components/admin-page-header";
import { QueryErrorNotice } from "@/components/query-error-notice";
import { StatusBadge } from "@/components/status-badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { chatbotAPI, chatbotListKey } from "@/features/chatbot/api";

const PAGE_SIZE = 20;

export default function ChatbotsPage() {
  const [page, setPage] = useState(0);
  const [showInactive, setShowInactive] = useState(false);

  const activeOnly = !showInactive;
  const { data, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: chatbotListKey(PAGE_SIZE, page * PAGE_SIZE, activeOnly),
    queryFn: () => chatbotAPI.list(PAGE_SIZE, page * PAGE_SIZE, activeOnly),
  });

  const totalPages = data ? Math.ceil(data.total / PAGE_SIZE) : 0;

  // 필터가 바뀌면 페이지 수가 달라지므로 첫 페이지로 돌아간다.
  const toggleInactive = () => {
    setShowInactive((v) => !v);
    setPage(0);
  };

  return (
    <div className="space-y-5 page-wide">
      <AdminPageHeader
        title="챗봇 관리"
        actions={
          <Link href="/chatbots/new" className={buttonVariants()}>
            <Plus aria-hidden="true" />새 챗봇
          </Link>
        }
      />
      <section aria-label="챗봇 목록" className="overflow-hidden rounded-lg border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5">
          {data && (
            <p className="text-sm font-medium tabular-nums">
              {activeOnly ? `활성 ${data.total}개` : `전체 ${data.total}개`}
            </p>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={toggleInactive}
            aria-pressed={showInactive}
            className="ml-auto"
          >
            {showInactive ? "비활성 숨기기" : "비활성 포함해 보기"}
          </Button>
        </div>

        {isError && (
          <QueryErrorNotice
            message="목록을 불러올 수 없습니다."
            hasPreviousData={data !== undefined}
            isRetrying={isFetching}
            onRetry={() => void refetch()}
          />
        )}
        {isError && data === undefined ? null : isLoading ? (
          <div role="status" aria-label="챗봇 목록 불러오는 중">
            {Array.from({ length: 3 }).map((_, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: 개수만 정한 로딩 스켈레톤이라 순서가 바뀌지 않는다
              <div key={i} className={`px-5 py-4 ${i !== 0 ? "border-t" : ""}`}>
                <Skeleton className="h-5 w-full" />
              </div>
            ))}
          </div>
        ) : data && data.total === 0 && activeOnly ? (
          <div className="px-4 py-10 text-center">
            <p className="text-muted-foreground text-sm">활성 챗봇이 없습니다.</p>
          </div>
        ) : data && data.total === 0 ? (
          <div className="px-4 py-10 text-center">
            <p className="text-muted-foreground text-sm">등록된 챗봇이 없습니다. 첫 챗봇을 만들어보세요.</p>
          </div>
        ) : (
          <>
            <div className="@container">
              <Table className="@max-[36rem]:block">
                <TableHeader className="@max-[36rem]:sr-only">
                  <TableRow className="bg-muted/60 hover:bg-muted/60">
                    <TableHead className="font-medium text-muted-foreground">이름</TableHead>
                    <TableHead className="font-medium text-muted-foreground">챗봇 ID</TableHead>
                    <TableHead className="font-medium text-muted-foreground">상태</TableHead>
                    <TableHead className="font-medium text-muted-foreground">검색 티어</TableHead>
                    <TableHead className="font-medium text-muted-foreground">최근 수정</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="@max-[36rem]:block">
                  {(data?.items ?? []).map((config) => (
                    <TableRow
                      key={config.id}
                      className="hover:bg-admin-muted/30 transition-colors @max-[36rem]:grid @max-[36rem]:grid-cols-[1fr_auto] @max-[36rem]:items-center @max-[36rem]:gap-x-2 @max-[36rem]:gap-y-1 @max-[36rem]:p-4 @max-[36rem]:[&>td]:p-0"
                    >
                      <TableCell className="min-w-0 font-medium whitespace-normal">
                        <Link
                          href={`/chatbots/${config.id}/edit`}
                          aria-label={`${config.display_name} 편집`}
                          className="inline-flex min-h-11 max-w-full items-center gap-2 font-semibold text-primary underline decoration-primary/30 underline-offset-4 hover:decoration-primary focus-visible:outline-2 focus-visible:outline-ring"
                        >
                          <span className="[overflow-wrap:anywhere]">{config.display_name}</span>
                          <Pencil aria-hidden="true" className="size-3.5 shrink-0" />
                        </Link>
                      </TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground break-all @max-[36rem]:col-start-1 @max-[36rem]:col-span-2 @max-[36rem]:row-start-2 @max-[36rem]:whitespace-normal">
                        {config.chatbot_id}
                      </TableCell>
                      <TableCell className="@max-[36rem]:col-start-2 @max-[36rem]:row-start-1 @max-[36rem]:justify-self-end">
                        <StatusBadge tone={config.is_active ? "success" : "neutral"}>
                          {config.is_active ? "활성" : "비활성"}
                        </StatusBadge>
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground @max-[36rem]:col-start-2 @max-[36rem]:row-start-3 @max-[36rem]:text-right @max-[36rem]:text-xs">
                        <span className="hidden @max-[36rem]:inline">티어 · </span>
                        {config.search_tiers?.tiers?.length ?? 0}개
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground @max-[36rem]:col-start-1 @max-[36rem]:row-start-3">
                        <span className="hidden @max-[36rem]:inline">최근 수정 · </span>
                        {new Date(config.updated_at).toLocaleDateString("ko-KR")}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            {/* 페이지네이션 */}
            {totalPages > 1 && (
              <div className="flex items-center justify-end gap-2 border-t px-4 py-2.5">
                <Button
                  variant="outline"
                  size="sm"
                  aria-label="이전 페이지"
                  disabled={page === 0}
                  onClick={() => setPage((p) => p - 1)}
                >
                  <ChevronLeft className="w-4 h-4" />
                </Button>
                <span className="text-sm text-muted-foreground px-2">
                  {page + 1} / {totalPages}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  aria-label="다음 페이지"
                  disabled={page >= totalPages - 1}
                  onClick={() => setPage((p) => p + 1)}
                >
                  <ChevronRight className="w-4 h-4" />
                </Button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
