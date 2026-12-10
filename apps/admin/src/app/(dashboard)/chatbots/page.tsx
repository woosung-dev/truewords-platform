"use client";

import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Pencil, Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { chatbotAPI, chatbotListKey } from "@/features/chatbot/api";

const PAGE_SIZE = 20;

export default function ChatbotsPage() {
  const [page, setPage] = useState(0);
  const [showInactive, setShowInactive] = useState(false);

  const activeOnly = !showInactive;
  const { data, isLoading, isError, refetch } = useQuery({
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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title">챗봇 관리</h1>
        <Link href="/chatbots/new" className={buttonVariants()}>
          <Plus aria-hidden="true" />새 챗봇
        </Link>
      </div>
      <div className="flex items-center justify-between gap-3 border-t pt-2">
        {data && (
          <p className="text-sm font-medium tabular-nums">
            {activeOnly ? `활성 ${data.total}개` : `전체 ${data.total}개`}
          </p>
        )}
        <button
          type="button"
          onClick={toggleInactive}
          aria-pressed={showInactive}
          className="ml-auto min-h-11 rounded-md px-2 text-sm font-medium text-primary hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring"
        >
          {showInactive ? "비활성 숨기기" : "비활성 포함해 보기"}
        </button>
      </div>

      {isLoading ? (
        <Card className="p-0 overflow-hidden">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className={`px-5 py-4 ${i !== 0 ? "border-t" : ""}`}>
              <Skeleton className="h-5 w-full" />
            </div>
          ))}
        </Card>
      ) : isError ? (
        <div className="rounded-xl border border-dashed p-10 text-center space-y-3">
          <p className="text-muted-foreground text-sm">목록을 불러올 수 없습니다.</p>
          <Button variant="outline" size="sm" onClick={() => refetch()}>
            다시 시도
          </Button>
        </div>
      ) : data && data.total === 0 && activeOnly ? (
        <div className="rounded-xl border border-dashed p-10 text-center space-y-3">
          <p className="text-muted-foreground text-sm">활성 챗봇이 없습니다.</p>
          <Button variant="outline" size="sm" onClick={toggleInactive}>
            비활성 포함해 보기
          </Button>
        </div>
      ) : data && data.total === 0 ? (
        <div className="rounded-xl border border-dashed p-10 text-center space-y-3">
          <p className="text-muted-foreground text-sm">등록된 챗봇이 없습니다. 첫 챗봇을 만들어보세요.</p>
          <Link href="/chatbots/new" className={buttonVariants({ variant: "outline", size: "sm" })}>
            <Plus className="w-4 h-4 mr-1.5" />새 챗봇 만들기
          </Link>
        </div>
      ) : (
        <>
          <div className="@container border-y">
            <Table className="@max-[36rem]:block">
              <TableHeader className="@max-[36rem]:sr-only">
                <TableRow className="bg-muted/60 hover:bg-muted/60">
                  <TableHead className="font-medium text-muted-foreground">이름</TableHead>
                  <TableHead className="font-medium text-muted-foreground">Chatbot ID</TableHead>
                  <TableHead className="font-medium text-muted-foreground">상태</TableHead>
                  <TableHead className="font-medium text-muted-foreground">티어</TableHead>
                  <TableHead className="font-medium text-muted-foreground">최근 수정</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="@max-[36rem]:block">
                {(data?.items ?? []).map((config) => (
                  <TableRow
                    key={config.id}
                    className="hover:bg-admin-muted/30 transition-colors @max-[36rem]:grid @max-[36rem]:grid-cols-[1fr_auto] @max-[36rem]:items-center @max-[36rem]:gap-x-2 @max-[36rem]:gap-y-1 @max-[36rem]:p-4 @max-[36rem]:[&>td]:p-0"
                  >
                    <TableCell className="font-medium @max-[36rem]:whitespace-normal">
                      <Link
                        href={`/chatbots/${config.id}/edit`}
                        aria-label={`${config.display_name} 편집`}
                        className="inline-flex min-h-11 items-center gap-2 font-semibold text-primary underline decoration-primary/30 underline-offset-4 hover:decoration-primary focus-visible:outline-2 focus-visible:outline-ring"
                      >
                        {config.display_name}
                        <Pencil aria-hidden="true" className="size-3.5 shrink-0" />
                      </Link>
                    </TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground break-all @max-[36rem]:col-start-1 @max-[36rem]:col-span-2 @max-[36rem]:row-start-2 @max-[36rem]:whitespace-normal">
                      {config.chatbot_id}
                    </TableCell>
                    <TableCell className="@max-[36rem]:col-start-2 @max-[36rem]:row-start-1 @max-[36rem]:justify-self-end">
                      {config.is_active ? (
                        <Badge className="bg-success-soft text-success hover:bg-success-soft border border-success-border">
                          활성
                        </Badge>
                      ) : (
                        <Badge className="bg-secondary text-muted-foreground hover:bg-secondary border border-border">
                          비활성
                        </Badge>
                      )}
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
            <div className="flex items-center justify-center gap-2">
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
    </div>
  );
}
