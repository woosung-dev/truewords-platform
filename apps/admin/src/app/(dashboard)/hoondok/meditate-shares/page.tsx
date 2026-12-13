"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { AdminPageHeader } from "@/components/admin-page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { loadErrorMessage, mutationErrorMessage } from "@/features/hoondok/api-errors";
import {
  MEDITATION_SHARES_KEY,
  type MeditationShareAdminItem,
  meditationShareAPI,
  type ShareStatusFilter,
} from "@/features/hoondok/meditation-share-api";

const PAGE_SIZE = 50;

/** API-HD-089·090 훈독 나눔. 사용자가 네 단계 훈독을 마치고 스스로 고른 항목만 올라온다. 운영자는 숨기기만 한다. */
export default function HoondokMeditationSharesPage() {
  const [date, setDate] = useState("");
  const [status, setStatus] = useState<ShareStatusFilter>("");
  const [page, setPage] = useState(1);
  const query = { date, status, page };
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: [...MEDITATION_SHARES_KEY, query],
    queryFn: () => meditationShareAPI.list(query),
  });
  const items = data?.items ?? [];
  const pageCount = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;
  return (
    <div className="space-y-5 page-wide">
      <AdminPageHeader
        title="훈독 나눔"
        description="오늘 네 단계 훈독을 마친 사용자가 고른 밑줄·발견·실천만 올라와요. 같은 날 훈독을 마친 사용자에게만 보이고, 익명을 고른 글은 사용자 앱에서 “익명의 식구”로 보여요. 운영 원칙에 맞지 않는 글은 숨겨 주세요."
      />
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="share-date">날짜</Label>
          <Input
            id="share-date"
            type="date"
            value={date}
            onChange={(event) => {
              setDate(event.target.value);
              setPage(1);
            }}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="share-status">상태</Label>
          <NativeSelect
            id="share-status"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value as ShareStatusFilter);
              setPage(1);
            }}
          >
            <option value="">전체</option>
            <option value="visible">보이는 글</option>
            <option value="hidden">숨긴 글</option>
          </NativeSelect>
        </div>
      </div>

      <section aria-labelledby="share-list-heading" className="min-w-0 overflow-hidden rounded-lg border bg-card">
        <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
          <h2 id="share-list-heading" className="text-base font-semibold">
            나눔 목록
            {data && <span className="ml-1.5 text-sm font-normal text-muted-foreground">{data.total}건</span>}
          </h2>
        </div>
        {isLoading ? (
          <div className="space-y-3 p-4">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        ) : isError ? (
          <div role="alert" className="space-y-3 p-8 text-center">
            <p className="text-muted-foreground text-sm">
              {loadErrorMessage(error, "나눔 목록을 불러올 수 없습니다.")}
            </p>
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              다시 시도
            </Button>
          </div>
        ) : items.length === 0 ? (
          <p className="p-8 text-center text-muted-foreground text-sm">조건에 맞는 나눔이 없어요.</p>
        ) : (
          <ul className="divide-y">
            {items.map((item) => (
              <ShareRow key={item.id} item={item} />
            ))}
          </ul>
        )}
      </section>

      {pageCount > 1 && (
        <div className="flex items-center justify-end gap-2">
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            이전
          </Button>
          <span className="text-sm text-muted-foreground">
            {page} / {pageCount}
          </span>
          <Button variant="outline" size="sm" disabled={page >= pageCount} onClick={() => setPage((p) => p + 1)}>
            다음
          </Button>
        </div>
      )}
    </div>
  );
}

function ShareRow({ item }: { item: MeditationShareAdminItem }) {
  const queryClient = useQueryClient();
  const isHidden = item.status === "hidden";
  const toggle = useMutation({
    mutationFn: () => meditationShareAPI.setStatus(item.id, isHidden ? "visible" : "hidden"),
    onSuccess: () => {
      toast.success(isHidden ? "다시 보이게 했어요" : "숨겼어요");
      void queryClient.invalidateQueries({ queryKey: MEDITATION_SHARES_KEY });
    },
    onError: (error) => toast.error(mutationErrorMessage(error, "바꾸지 못했어요")),
  });
  return (
    <li className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-start">
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium">{item.display_name}</span>
          <Badge variant="outline">{item.show_name ? "이름 공개" : "익명"}</Badge>
          {isHidden && <Badge variant="secondary">숨김</Badge>}
          <span className="text-muted-foreground">
            {item.open_date} · {new Date(item.created_at).toLocaleString("ko-KR")}
          </span>
        </div>
        {item.marked.map((text) => (
          <blockquote key={text} className="border-l-2 pl-3 text-sm">
            {text}
          </blockquote>
        ))}
        {item.find_text && (
          <p className="text-sm">
            <b className="mr-1.5">발견</b>
            {item.find_text}
          </p>
        )}
        {item.act_text && (
          <p className="text-sm">
            <b className="mr-1.5">실천</b>
            {item.act_text}
          </p>
        )}
      </div>
      <Button
        variant={isHidden ? "outline" : "destructive"}
        size="sm"
        disabled={toggle.isPending}
        onClick={() => toggle.mutate()}
      >
        {isHidden ? "다시 보이기" : "숨기기"}
      </Button>
    </li>
  );
}
