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
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">챗봇 관리</h1>
          {data && (
            <p className="text-sm text-muted-foreground mt-1">
              {activeOnly ? `활성 ${data.total}개` : `전체 ${data.total}개`}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleInactive}
            className="text-xs text-muted-foreground hover:text-foreground transition-colors"
          >
            {showInactive ? "비활성 숨기기" : "비활성 포함해 보기"}
          </button>
          <Link href="/chatbots/new" className={buttonVariants({ size: "sm" })}>
            <Plus className="w-4 h-4 mr-1.5" />새 챗봇
          </Link>
        </div>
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
          <Card className="@container p-0">
            <Table className="@max-[36rem]:block">
              <TableHeader className="@max-[36rem]:sr-only">
                <TableRow className="bg-admin-muted/40 hover:bg-admin-muted/40">
                  <TableHead className="font-semibold text-foreground">이름</TableHead>
                  <TableHead className="font-semibold text-foreground">Chatbot ID</TableHead>
                  <TableHead className="font-semibold text-foreground">상태</TableHead>
                  <TableHead className="font-semibold text-foreground">티어</TableHead>
                  <TableHead className="font-semibold text-foreground">최근 수정</TableHead>
                  <TableHead className="w-20" />
                </TableRow>
              </TableHeader>
              <TableBody className="@max-[36rem]:block">
                {(data?.items ?? []).map((config) => (
                  <TableRow
                    key={config.id}
                    className="hover:bg-admin-muted/30 transition-colors @max-[36rem]:grid @max-[36rem]:grid-cols-[1fr_auto] @max-[36rem]:items-center @max-[36rem]:gap-x-2 @max-[36rem]:gap-y-1 @max-[36rem]:p-4 @max-[36rem]:[&>td]:p-0"
                  >
                    <TableCell className="font-medium @max-[36rem]:whitespace-normal">
                      <div className="flex items-center gap-2">
                        <div
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            config.is_active ? "bg-success" : "bg-muted-foreground/40"
                          }`}
                        />
                        {config.display_name}
                      </div>
                    </TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground @max-[36rem]:col-start-1 @max-[36rem]:row-start-2 @max-[36rem]:whitespace-normal">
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
                    <TableCell className="text-sm text-muted-foreground @max-[36rem]:text-xs">
                      <span className="hidden @max-[36rem]:inline">티어 · </span>
                      {config.search_tiers?.tiers?.length ?? 0}개
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground @max-[36rem]:col-start-1">
                      <span className="hidden @max-[36rem]:inline">최근 수정 · </span>
                      {new Date(config.updated_at).toLocaleDateString("ko-KR")}
                    </TableCell>
                    <TableCell className="@max-[36rem]:col-start-2 @max-[36rem]:row-span-3 @max-[36rem]:row-start-2 @max-[36rem]:justify-self-end">
                      <Link
                        href={`/chatbots/${config.id}/edit`}
                        className={buttonVariants({
                          variant: "ghost",
                          size: "sm",
                          className: "text-muted-foreground hover:text-foreground",
                        })}
                      >
                        <Pencil className="w-3.5 h-3.5 mr-1.5" />
                        편집
                      </Link>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>

          {/* 페이지네이션 */}
          {totalPages > 1 && (
            <div className="flex items-center justify-center gap-2">
              <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
                <ChevronLeft className="w-4 h-4" />
              </Button>
              <span className="text-sm text-muted-foreground px-2">
                {page + 1} / {totalPages}
              </span>
              <Button
                variant="outline"
                size="sm"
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
