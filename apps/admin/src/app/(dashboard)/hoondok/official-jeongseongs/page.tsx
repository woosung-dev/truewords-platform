"use client";

import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AdminPageHeader } from "@/components/admin-page-header";
import { StatusBadge } from "@/components/status-badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { loadErrorMessage } from "@/features/hoondok/api-errors";
import {
  OFFICIALS_KEY,
  officialJeongseongsAPI,
  officialPeriodLabel,
  officialStateBadge,
} from "@/features/hoondok/official-jeongseongs-api";

/** API-HD-129 공식 정성 목록. 사용자 홈 훈독 판 아래 한 줄로 알리고, 함께하기를 누른 사람만 참여한다. */
export default function OfficialJeongseongsPage() {
  const router = useRouter();
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: OFFICIALS_KEY,
    queryFn: () => officialJeongseongsAPI.list(),
  });
  const items = data?.items ?? [];

  return (
    <div className="space-y-5 page-wide">
      <AdminPageHeader
        title="공식 정성"
        description="협회가 정한 정성을 등록해요. 사용자 홈 판 아래 한 줄로 알리고, 함께하기를 누른 사람만 참여해요. 말씀은 그날의 공통 훈독을 그대로 써요."
        actions={
          <Link href="/hoondok/official-jeongseongs/new" className={buttonVariants()}>
            <Plus className="w-4 h-4 mr-1" aria-hidden />새 공식 정성
          </Link>
        }
      />

      <section aria-labelledby="official-list-heading" className="min-w-0 overflow-hidden rounded-lg border bg-card">
        <div className="border-b px-4 py-3">
          <h2 id="official-list-heading" className="text-base font-semibold">
            정성 목록{" "}
            {data && !isError && (
              <span className="ml-1.5 text-sm font-normal text-muted-foreground">{items.length}건</span>
            )}
          </h2>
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
              {loadErrorMessage(error, "공식 정성 목록을 불러올 수 없습니다.")}
            </p>
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              다시 시도
            </Button>
          </div>
        ) : items.length === 0 ? (
          <p className="p-8 text-center text-muted-foreground text-sm">
            아직 공식 정성이 없습니다. '새 공식 정성'으로 첫 정성을 등록해 보세요.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="bg-admin-muted/40 hover:bg-admin-muted/40">
                <TableHead className="font-semibold text-foreground">이름</TableHead>
                <TableHead className="font-semibold text-foreground">상태</TableHead>
                <TableHead className="font-semibold text-foreground">기간</TableHead>
                <TableHead className="font-semibold text-foreground text-right">참여</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) => {
                const badge = officialStateBadge(item);
                return (
                  <TableRow
                    key={item.id}
                    data-id={item.id}
                    className="cursor-pointer hover:bg-admin-muted/30 transition-colors"
                    onClick={() => router.push(`/hoondok/official-jeongseongs/${item.id}`)}
                  >
                    <TableCell className="min-w-[14rem] max-w-[28rem] whitespace-normal">
                      <Link
                        href={`/hoondok/official-jeongseongs/${item.id}`}
                        className="text-sm font-medium hover:underline"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {item.name}
                      </Link>
                      <small className="block text-xs text-muted-foreground">{item.intro}</small>
                    </TableCell>
                    <TableCell>
                      <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground whitespace-nowrap">
                      {officialPeriodLabel(item)}
                    </TableCell>
                    <TableCell className="text-sm text-right tabular-nums whitespace-nowrap">
                      {item.state === "upcoming" ? "—" : `${item.participants.toLocaleString("ko-KR")}명`}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </section>
      <p className="text-xs text-muted-foreground">
        참여는 익명 숫자만 보여요. 참여한 사람의 이름·계정은 관리자 화면에도 없어요.
      </p>
    </div>
  );
}
