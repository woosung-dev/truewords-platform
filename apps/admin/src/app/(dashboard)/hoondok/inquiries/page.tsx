"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import type { InquiryDetail, InquiryPage } from "@truewords/api-client-ts/types";
import { ChevronDown, Paperclip, RefreshCw } from "lucide-react";
import { useState } from "react";
import { AdminPageHeader } from "@/components/admin-page-header";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { useIsViewer } from "@/features/auth/hooks";
import { fetchAPI } from "@/lib/api";

const base = "/admin/hoondok/inquiries";
const kinds: Record<string, string> = { question: "질문", problem: "오류 신고", idea: "개선 제안" };
function InquiryBody({ id, onSaved }: { id: string; onSaved: () => void }) {
  const path = base + "/" + id;
  const detail = useQuery({
    queryKey: [base, id],
    queryFn: () => fetchAPI<InquiryDetail>(path, { cache: "no-store" }),
    gcTime: 0,
    retry: false,
  });
  const change = useMutation({
    mutationFn: (resolved: boolean | null) =>
      fetchAPI<void>(
        path,
        resolved === null ? { method: "DELETE" } : { method: "PATCH", body: JSON.stringify({ resolved }) },
      ),
    onSuccess: onSaved,
  });
  const item = detail.data;
  if (detail.isError)
    return (
      <Button variant="outline" onClick={() => detail.refetch()}>
        상세 다시 불러오기
      </Button>
    );
  if (!item) return <p role="status">내용을 불러오는 중…</p>;
  return (
    <section className="space-y-4 bg-muted/40 p-5">
      <p className="whitespace-pre-wrap break-words text-base leading-7">{item.message}</p>
      {item.image && (
        <figure>
          <figcaption className="mb-2 text-sm font-semibold">첨부 화면</figcaption>
          <img
            className="max-h-[80vh] max-w-full rounded-md border"
            src={"data:image/jpeg;base64," + item.image}
            alt="사용자가 직접 첨부한 화면"
          />
        </figure>
      )}
      {change.isError && <p role="alert">변경하지 못했습니다. 새로고침 후 다시 시도해 주세요.</p>}
      <div className="flex flex-wrap justify-between gap-3">
        <Button disabled={change.isPending} onClick={() => change.mutate(!item.resolved)}>
          {item.resolved ? "미처리로 되돌리기" : "처리 완료"}
        </Button>
        <Button
          variant="outline"
          disabled={change.isPending}
          onClick={() => {
            if (window.confirm("문의와 첨부 화면을 영구 삭제할까요? 복구할 수 없습니다.")) change.mutate(null);
          }}
        >
          문의 삭제
        </Button>
      </div>
    </section>
  );
}

export default function Inquiries() {
  const viewer = useIsViewer();
  const [offset, setOffset] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const list = useQuery({
    queryKey: [base, offset],
    queryFn: () => fetchAPI<InquiryPage>(base + "?offset=" + offset, { cache: "no-store" }),
    enabled: !viewer,
    retry: false,
    gcTime: 0,
  });
  function move(next: number) {
    setOpen(null);
    setOffset(next);
  }
  function refresh() {
    setOpen(null);
    void list.refetch();
  }
  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="사용자 문의"
        description="부엉이 도우미로 받은 익명 문의입니다. 처리 상태는 운영팀에만 표시됩니다. 조치를 마친 문의와 첨부는 삭제해 주세요."
        actions={
          !viewer && (
            <Button variant="outline" disabled={list.isFetching} onClick={refresh}>
              <RefreshCw />
              새로고침
            </Button>
          )
        }
      />
      {viewer ? (
        <p>관리자 권한이 필요합니다.</p>
      ) : list.isError ? (
        <p role="alert">문의 목록을 불러오지 못했습니다. 권한을 확인하고 다시 시도해 주세요.</p>
      ) : !list.data ? (
        <p role="status">문의를 불러오는 중…</p>
      ) : (
        <>
          <div className="divide-y overflow-hidden rounded-xl border bg-card">
            {!list.data.items.length && (
              <p className="p-10 text-center text-muted-foreground">이 페이지에 접수된 문의가 없습니다.</p>
            )}
            {list.data.items.map((item) => (
              <article key={item.id}>
                <button
                  className="flex w-full items-center gap-4 p-4 text-left hover:bg-muted/60"
                  type="button"
                  aria-expanded={open === item.id}
                  onClick={() => setOpen(open === item.id ? null : item.id)}
                >
                  <StatusBadge tone={item.resolved ? "success" : "warning"}>
                    {item.resolved ? "처리 완료" : "미처리"}
                  </StatusBadge>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                      {kinds[item.kind] ?? "기타"} ·{" "}
                      {new Date(item.created_at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })}
                      {item.has_image && <Paperclip aria-label="첨부 있음" size={15} />}
                    </span>
                    <span className="block truncate font-medium">{item.preview}</span>
                  </span>
                  <ChevronDown className={open === item.id ? "rotate-180" : ""} size={18} />
                </button>
                {open === item.id && <InquiryBody id={item.id} onSaved={refresh} />}
              </article>
            ))}
          </div>
          <div className="flex items-center justify-end gap-3">
            <Button variant="outline" disabled={!offset} onClick={() => move(offset - 20)}>
              이전
            </Button>
            {1 + offset / 20}쪽
            <Button variant="outline" disabled={!list.data.more} onClick={() => move(offset + 20)}>
              다음
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
