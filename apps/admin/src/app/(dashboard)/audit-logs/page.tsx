"use client";

import { useQuery } from "@tanstack/react-query";
import type { AuditLogResponse as AuditLog } from "@truewords/api-client-ts/types";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { Fragment, useState } from "react";
import { AdminPageHeader } from "@/components/admin-page-header";
import { QueryErrorNotice } from "@/components/query-error-notice";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

import { fetchAPI } from "@/lib/api";

const PAGE_SIZE = 20;
const ACTION_LABELS: Record<string, string> = {
  create: "생성",
  update: "수정",
  delete: "삭제",
  login: "로그인",
  logout: "로그아웃",
};
const dateTimeFormat = new Intl.DateTimeFormat("ko-KR", { dateStyle: "short", timeStyle: "short" });

export default function AuditLogsPage() {
  const [offset, setOffset] = useState(0);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const {
    data: logs,
    isLoading,
    isError,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ["audit-logs", offset],
    queryFn: () => fetchAPI<AuditLog[]>(`/admin/audit-logs?limit=${PAGE_SIZE}&offset=${offset}`),
  });

  function movePage(next: number) {
    setExpandedId(null);
    setOffset(next);
  }

  return (
    <div className="page-wide space-y-5">
      <AdminPageHeader title="감사 로그" />
      {isError && (
        <QueryErrorNotice
          message="감사 로그를 불러오지 못했습니다."
          hasPreviousData={logs !== undefined}
          isRetrying={isFetching}
          onRetry={() => void refetch()}
        />
      )}
      {(!isError || logs !== undefined) && (
        <section
          aria-labelledby="audit-history"
          className="@container min-w-0 overflow-hidden rounded-lg border bg-card"
        >
          <header className="flex flex-wrap items-baseline justify-between gap-2 border-b px-4 py-3">
            <h2 id="audit-history" className="text-base font-semibold">
              작업 이력
            </h2>
            {logs !== undefined && (
              <p className="text-xs tabular-nums text-muted-foreground">
                {logs.length === 0 ? "0건" : `${offset + 1}–${offset + logs.length}건`}
              </p>
            )}
          </header>
          {isLoading ? (
            <div role="status" aria-label="작업 이력 불러오는 중" className="space-y-3 p-4">
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-8 w-full" />
            </div>
          ) : !logs?.length ? (
            <p className="p-8 text-center text-sm text-muted-foreground">감사 로그가 없습니다</p>
          ) : (
            <table aria-label="작업 이력" className="w-full text-sm @max-[40rem]:block">
              <thead className="border-b bg-muted/60 text-left text-xs text-muted-foreground @max-[40rem]:sr-only">
                <tr>
                  <th scope="col" className="w-48 px-4 py-2 font-medium">
                    시간
                  </th>
                  <th scope="col" className="w-24 px-4 py-2 font-medium">
                    작업
                  </th>
                  <th scope="col" className="px-4 py-2 font-medium">
                    대상
                  </th>
                  <th scope="col" className="w-36 px-4 py-2 font-medium">
                    변경 내용
                  </th>
                </tr>
              </thead>
              <tbody className="@max-[40rem]:block">
                {logs.map((log) => {
                  const expanded = expandedId === log.id;
                  const hasChanges = Object.keys(log.changes).length > 0;
                  return (
                    <Fragment key={log.id}>
                      <tr className="border-b align-middle last:border-0 @max-[40rem]:grid @max-[40rem]:grid-cols-[minmax(0,1fr)_auto] @max-[40rem]:items-center @max-[40rem]:gap-x-2 @max-[40rem]:gap-y-1 @max-[40rem]:px-4 @max-[40rem]:py-2 @max-[40rem]:[&>td]:p-0">
                        <td className="whitespace-nowrap px-4 py-2.5 text-xs tabular-nums text-muted-foreground @max-[40rem]:order-2 @max-[40rem]:text-right">
                          <time dateTime={log.created_at}>{dateTimeFormat.format(new Date(log.created_at))}</time>
                        </td>
                        <td className="px-4 py-2.5 @max-[40rem]:order-1">
                          <Badge variant={log.action === "delete" ? "destructive" : "secondary"}>
                            {ACTION_LABELS[log.action] ?? log.action}
                          </Badge>
                        </td>
                        <td className="px-4 py-2.5 @max-[40rem]:order-3">
                          <code className="break-all text-sm font-medium">{log.target_table}</code>
                        </td>
                        <td className="px-4 py-2 @max-[40rem]:order-4 @max-[40rem]:text-right">
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="text-xs"
                            aria-expanded={expanded}
                            aria-controls={expanded ? `audit-change-${log.id}` : undefined}
                            onClick={() => setExpandedId(expanded ? null : log.id)}
                          >
                            {expanded ? "상세 접기" : hasChanges ? "변경 내용 보기" : "상세 보기"}
                            <ChevronDown aria-hidden="true" className={expanded ? "rotate-180" : undefined} />
                          </Button>
                        </td>
                      </tr>
                      {expanded && (
                        <tr className="border-b bg-muted/30 @max-[40rem]:block">
                          <td colSpan={4} className="px-4 py-4 @max-[40rem]:block">
                            <div id={`audit-change-${log.id}`} className="space-y-3">
                              <dl className="grid gap-2 text-xs sm:grid-cols-2">
                                <div>
                                  <dt className="text-muted-foreground">관리자 ID</dt>
                                  <dd className="break-all font-mono">{log.admin_user_id}</dd>
                                </div>
                                <div>
                                  <dt className="text-muted-foreground">대상 ID</dt>
                                  <dd className="break-all font-mono">{log.target_id}</dd>
                                </div>
                              </dl>
                              {hasChanges ? (
                                // biome-ignore lint/a11y/useSemanticElements: 공백을 지키는 pre 그대로 이름 붙은 스크롤 영역으로 쓴다
                                <pre
                                  role="region"
                                  // biome-ignore lint/a11y/noNoninteractiveTabindex: 긴 변경 내용을 키보드로 스크롤하려면 포커스가 필요하다
                                  tabIndex={0}
                                  aria-label="전체 변경 내용"
                                  className="max-h-64 overflow-auto whitespace-pre-wrap break-all rounded-md border bg-card p-3 text-xs leading-relaxed focus-visible:outline-2 focus-visible:outline-ring"
                                >
                                  {JSON.stringify(log.changes, null, 2)}
                                </pre>
                              ) : (
                                <p className="text-xs text-muted-foreground">기록된 변경 항목이 없습니다.</p>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          )}
          {logs !== undefined && (
            <nav
              aria-label="작업 이력 페이지"
              className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2.5"
            >
              <span className="text-xs tabular-nums text-muted-foreground">{offset / PAGE_SIZE + 1}페이지</span>
              <div className="flex gap-1.5">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={offset === 0 || isFetching}
                  onClick={() => movePage(Math.max(0, offset - PAGE_SIZE))}
                >
                  <ChevronLeft aria-hidden="true" />
                  이전
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={logs.length < PAGE_SIZE || isFetching}
                  onClick={() => movePage(offset + PAGE_SIZE)}
                >
                  다음
                  <ChevronRight aria-hidden="true" />
                </Button>
              </div>
            </nav>
          )}
        </section>
      )}
    </div>
  );
}
