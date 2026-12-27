"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { AdminPageHeader } from "@/components/admin-page-header";
import { useLeaveGuard } from "@/components/leave-guard";
import { StatusBadge } from "@/components/status-badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { loadErrorMessage } from "@/features/hoondok/api-errors";
import { kstTodayIso } from "@/features/hoondok/dates";
import { DraftFields, Group, SourcePanel } from "./ai-daily-fields";
import { AiDailyImages } from "./ai-daily-images";
import {
  type AiDailyDraft,
  type AiDailyResponse,
  aiDailyAPI,
  mutationErrorText,
  sourceLabel,
  statusBadge,
} from "./api";
import { serverGenerationEnabled } from "./flags";
import { listQuery } from "./queries";

export function AiDailyEditor({ id }: { id: string }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["ai-daily", "detail", id],
    queryFn: () => aiDailyAPI.get(id),
    refetchInterval: (q) => (q.state.data?.status === "generating" ? 5000 : false),
  });
  const item = query.data;
  // 폴링으로 편집 중인 글을 덮지 않는다. 새 생성 결과(generated_at 변경)가 오거나, 보낸 글 그대로 저장됐을 때만 다시 채운다.
  const [form, setForm] = useState<AiDailyDraft | null>(null);
  const [formKey, setFormKey] = useState("");
  const key = item ? `${item.id}:${item.generated_at ?? ""}` : "";
  if (item && key !== formKey) {
    setFormKey(key);
    setForm(item.draft ?? null);
  }
  const [confirm, setConfirm] = useState<"regenerate" | "delete" | null>(null);
  const [error, setError] = useState("");
  const dirty = !!item && form !== null && JSON.stringify(form) !== JSON.stringify(item.draft);
  const { leave } = useLeaveGuard({ dirty });

  function applied(next: AiDailyResponse, message: string) {
    queryClient.setQueryData(["ai-daily", "detail", id], next);
    void queryClient.invalidateQueries({ queryKey: listQuery.queryKey });
    void queryClient.invalidateQueries({ queryKey: ["ai-daily", "schedule"] });
    setError("");
    setConfirm(null);
    toast.success(message);
  }
  // 409(버전 충돌·상태 충돌)·400(인용 불일치)·422 는 서버 문구가 더 정확하다
  const failed = (fallback: string) => (err: unknown) => setError(mutationErrorText(err, fallback, [400, 409, 422]));

  const save = useMutation({
    mutationFn: (draft: AiDailyDraft) => aiDailyAPI.update(id, item?.version ?? 0, draft),
    onSuccess: (next, sent) => {
      applied(next, next.quote_ok ? "저장했어요" : "저장했어요. 오늘의 문장이 원문과 달라요");
      // 서버가 앞뒤 공백을 지워, 저장된 글로 바꾸지 않으면 저장한 뒤에도 바꾼 것으로 남는다
      setForm((cur) => (cur === sent ? (next.draft ?? null) : cur));
    },
    onError: failed("저장하지 못했어요. 입력 내용은 그대로 있어요"),
  });
  const serverGeneration = serverGenerationEnabled();
  const regenerate = useMutation({
    mutationFn: () => aiDailyAPI.regenerate(id),
    onSuccess: (next) => applied(next, "다시 만들기를 시작했어요"),
    onError: failed("다시 만들기를 시작하지 못했어요"),
  });
  const remove = useMutation({
    mutationFn: () => aiDailyAPI.remove(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: listQuery.queryKey });
      void queryClient.invalidateQueries({ queryKey: ["ai-daily", "schedule"] });
      toast.success("삭제했어요");
      leave(() => router.push("/hoondok/ai-daily"));
    },
    onError: failed("삭제하지 못했어요"),
  });
  const busy = save.isPending || regenerate.isPending || remove.isPending;

  if (query.isPending) return <p role="status">콘텐츠를 불러오고 있어요.</p>;
  if (query.isError || !item)
    return (
      <div role="alert" className="space-y-3">
        <p>{loadErrorMessage(query.error, "콘텐츠를 불러오지 못했어요")}</p>
        <Link href="/hoondok/ai-daily" className="text-sm underline">
          목록으로
        </Link>
      </div>
    );

  const badge = statusBadge(item, kstTodayIso());
  const locked = item.status !== "ready";

  return (
    <div className="page-wide space-y-6">
      <AdminPageHeader
        title={form?.title || item.title || "AI 훈독 콘텐츠"}
        description={item.location_label}
        actions={
          <Link href="/hoondok/ai-daily" className={buttonVariants({ variant: "outline" })}>
            편성 달력
          </Link>
        }
      >
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
          <span>AI가 만든 글 · 공식 해설·기도문 아님</span> ·{" "}
          <span>
            {sourceLabel(item.model)}
            {item.generation_seconds != null && ` · 생성 ${Math.round(item.generation_seconds)}초`}
          </span>
        </div>
      </AdminPageHeader>
      {item.status === "generating" && (
        <p role="status" className="rounded-xl border bg-info-soft p-4 text-sm">
          AI가 글을 만들고 있어요. 보통 1–2분 걸리며, 이 화면은 5초마다 상태를 확인해요.
        </p>
      )}
      {item.status === "failed" && (
        <p role="alert" className="rounded-xl border border-danger-border bg-danger-soft p-4 text-sm">
          만들지 못했어요: {item.error_message ?? "알 수 없는 오류"}
        </p>
      )}
      {item.status === "ready" && !item.quote_ok && (
        <p role="alert" className="rounded-xl border border-danger-border bg-danger-soft p-4 text-sm">
          오늘의 문장이 원문 말씀과 글자 그대로 맞지 않아요. 원문에서 그대로 옮긴 뒤 저장해야 편성할 수 있어요.
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <SourcePanel
          from={item.paragraph_from}
          to={item.paragraph_to}
          paragraphs={item.source_paragraphs}
          compact
          className="self-start xl:sticky xl:top-4"
        />

        <div className="space-y-4">
          {form ? (
            <section
              aria-labelledby="draft-edit-heading"
              className="space-y-5 rounded-lg border bg-card px-4 pb-4 sm:px-5"
            >
              <div className="sticky top-0 z-10 flex flex-wrap items-center gap-x-3 gap-y-1 border-b bg-card py-3">
                <h2 id="draft-edit-heading" className="mr-auto text-lg font-semibold">
                  내용 편집
                </h2>
                {dirty && <span className="text-xs text-muted-foreground">저장하지 않은 변경이 있어요</span>}
                <Button disabled={locked || !dirty || busy} onClick={() => save.mutate(form)}>
                  {save.isPending ? "저장하는 중…" : "저장"}
                </Button>
              </div>
              <DraftFields
                form={form}
                disabled={locked}
                onChange={(update) => setForm((prev) => (prev ? update(prev) : prev))}
              />
            </section>
          ) : (
            item.status !== "generating" && <p className="text-sm text-muted-foreground">아직 만든 글이 없어요.</p>
          )}

          {item.draft && <AiDailyImages item={item} disabled={locked} />}

          <Group title="편성">
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-sm">
                편성 {item.air_count ?? 0}회{item.next_aired ? ` · 다음 ${item.next_aired}` : " · 다음 편성 없음"}
              </p>
              <Link href="/hoondok/ai-daily" className={buttonVariants({ variant: "outline", size: "sm" })}>
                달력에서 편성
              </Link>
            </div>
          </Group>

          {/* 오늘·앞으로 편성된 글은 서버가 다시 만들기·삭제를 막는다(409) */}
          {!(item.next_aired || item.last_aired === kstTodayIso()) && (
            <Group title={serverGeneration ? "다시 만들기·삭제" : "삭제"}>
              {confirm ? (
                <div role="alertdialog" aria-label="확인" className="space-y-3">
                  <p className="text-sm">
                    {confirm === "regenerate"
                      ? "같은 원문으로 AI가 글을 다시 만들어요. 지금 편집한 글은 사라져요. 다시 만들까요?"
                      : (item.air_count ?? 0) > 0
                        ? "이 콘텐츠와 지난 편성 기록을 함께 지워요. 되돌릴 수 없어요. 지울까요?"
                        : "이 콘텐츠를 지워요. 되돌릴 수 없어요. 지울까요?"}
                  </p>
                  <div className="flex gap-2">
                    <Button
                      variant={confirm === "delete" ? "destructive" : "default"}
                      disabled={busy}
                      onClick={() => (confirm === "regenerate" ? regenerate.mutate() : remove.mutate())}
                    >
                      {confirm === "regenerate" ? "다시 만들기" : "삭제"}
                    </Button>
                    <Button variant="outline" disabled={busy} onClick={() => setConfirm(null)}>
                      취소
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {/* 다시 만들기는 서버 생성(Gemini)을 부른다 — 플래그로 켤 때만 보인다 */}
                  {serverGeneration && (
                    <Button variant="outline" disabled={busy} onClick={() => setConfirm("regenerate")}>
                      다시 만들기
                    </Button>
                  )}
                  <Button variant="destructive" disabled={busy} onClick={() => setConfirm("delete")}>
                    삭제
                  </Button>
                </div>
              )}
            </Group>
          )}
        </div>
      </div>
    </div>
  );
}
