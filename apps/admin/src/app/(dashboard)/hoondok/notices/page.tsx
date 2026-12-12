"use client";

import { useQuery } from "@tanstack/react-query";
import { Pin, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AdminPageHeader } from "@/components/admin-page-header";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { loadErrorMessage } from "@/features/hoondok/api-errors";
import { CATEGORIES_KEY, CategoryPanel, NOTICES_KEY } from "@/features/hoondok/notices/category-panel";
import { NOTICE_STATUS_BADGE } from "@/features/hoondok/notices/notice-form";
import { kstDateOf, NOTICE_STATUS_LABEL, type NoticeStatus, noticesAPI } from "@/features/hoondok/notices-api";

const FILTERS: { value: NoticeStatus | null; label: string }[] = [
  { value: null, label: "전체" },
  { value: "draft", label: NOTICE_STATUS_LABEL.draft },
  { value: "published", label: NOTICE_STATUS_LABEL.published },
];

/** API-HD-081 공지 목록 + API-HD-080 분류 관리. 사용자 앱 알림센터의 공지 탭에 게시판으로 보인다. */
export default function HoondokNoticesPage() {
  const router = useRouter();
  const [status, setStatus] = useState<NoticeStatus | null>(null);
  const [category, setCategory] = useState<string | null>(null);
  const [page, setPage] = useState(1);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: [...NOTICES_KEY, status, category, page],
    queryFn: () => noticesAPI.list(status, category, page),
  });
  const categories = useQuery({ queryKey: CATEGORIES_KEY, queryFn: () => noticesAPI.categories() });

  function changeStatus(next: NoticeStatus | null) {
    setStatus(next);
    setPage(1);
  }

  const items = data?.items ?? [];
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.page_size)) : 1;
  const filtered = status !== null || category !== null;

  return (
    <div className="space-y-5 page-wide">
      <AdminPageHeader
        title="공지사항"
        description="사용자 앱 알림센터의 공지 탭에 게시판으로 보여요. 게시한 글만 보이고, 고정한 글은 맨 위에 나와요."
        actions={
          <Link href="/hoondok/notices/new" className={buttonVariants()}>
            <Plus className="w-4 h-4 mr-1" aria-hidden />새 공지
          </Link>
        }
      />

      <CategoryPanel />

      <section aria-labelledby="notice-list-heading" className="min-w-0 overflow-hidden rounded-lg border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
          <h2 id="notice-list-heading" className="text-base font-semibold">
            공지 목록{" "}
            {data && !isError && (
              <span className="ml-1.5 text-sm font-normal text-muted-foreground">{data.total}건</span>
            )}
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <fieldset aria-label="상태 필터" className="flex flex-wrap gap-1.5">
              {FILTERS.map((f) => (
                <Button
                  key={f.label}
                  size="sm"
                  variant={status === f.value ? "secondary" : "ghost"}
                  aria-pressed={status === f.value}
                  onClick={() => changeStatus(f.value)}
                >
                  {f.label}
                </Button>
              ))}
            </fieldset>
            <div className="w-40">
              <NativeSelect
                aria-label="분류 필터"
                value={category ?? ""}
                onChange={(e) => {
                  setCategory(e.target.value || null);
                  setPage(1);
                }}
              >
                <option value="">모든 분류</option>
                {(categories.data?.items ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </NativeSelect>
            </div>
          </div>
        </div>

        {isLoading ? (
          <div>
            {["s1", "s2", "s3"].map((key, i) => (
              <div key={key} className={`px-5 py-4 ${i !== 0 ? "border-t" : ""}`}>
                <Skeleton className="h-5 w-full" />
              </div>
            ))}
          </div>
        ) : isError ? (
          <div role="alert" className="space-y-3 p-8 text-center">
            <p className="text-muted-foreground text-sm">
              {loadErrorMessage(error, "공지 목록을 불러올 수 없습니다.")}
            </p>
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              다시 시도
            </Button>
          </div>
        ) : items.length === 0 ? (
          <div className="space-y-3 p-8 text-center">
            <p className="text-muted-foreground text-sm">
              {filtered ? "조건에 맞는 공지가 없습니다." : "아직 공지가 없습니다. '새 공지'로 첫 글을 써 보세요."}
            </p>
            {filtered && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setStatus(null);
                  setCategory(null);
                  setPage(1);
                }}
              >
                전체 공지 보기
              </Button>
            )}
          </div>
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow className="bg-admin-muted/40 hover:bg-admin-muted/40">
                  <TableHead className="font-semibold text-foreground">제목</TableHead>
                  <TableHead className="font-semibold text-foreground">분류</TableHead>
                  <TableHead className="font-semibold text-foreground">상태</TableHead>
                  <TableHead className="font-semibold text-foreground">게시일</TableHead>
                  <TableHead className="font-semibold text-foreground">수정일</TableHead>
                  <TableHead className="w-20" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((notice) => (
                  <TableRow
                    key={notice.id}
                    data-id={notice.id}
                    className="cursor-pointer hover:bg-admin-muted/30 transition-colors"
                    onClick={() => router.push(`/hoondok/notices/${notice.id}`)}
                  >
                    <TableCell className="min-w-[14rem] max-w-[28rem] whitespace-normal">
                      <span className="inline-flex items-center gap-1.5 text-sm font-medium">
                        {notice.pinned && <Pin className="w-3.5 h-3.5 shrink-0" aria-label="상단 고정" />}
                        {notice.title}
                      </span>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {notice.category?.name ?? "분류 없음"}
                    </TableCell>
                    <TableCell>
                      <Badge className={NOTICE_STATUS_BADGE[notice.status]}>{NOTICE_STATUS_LABEL[notice.status]}</Badge>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground whitespace-nowrap">
                      {kstDateOf(notice.published_at) || "—"}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground whitespace-nowrap">
                      {kstDateOf(notice.updated_at)}
                    </TableCell>
                    <TableCell className="text-right">
                      <Link
                        href={`/hoondok/notices/${notice.id}`}
                        className={buttonVariants({ size: "sm", variant: "outline" })}
                        onClick={(e) => e.stopPropagation()}
                      >
                        고치기
                      </Link>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <nav
              aria-label="페이지"
              className="flex items-center justify-between gap-2 border-t px-4 py-2 text-sm text-muted-foreground"
            >
              <span>
                {page} / {totalPages}쪽
              </span>
              <div className="flex gap-1.5">
                <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                  이전
                </Button>
                <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
                  다음
                </Button>
              </div>
            </nav>
          </>
        )}
      </section>
    </div>
  );
}
