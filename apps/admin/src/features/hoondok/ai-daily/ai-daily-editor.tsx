"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useState } from "react";
import { toast } from "sonner";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { loadErrorMessage, mutationErrorMessage } from "@/features/hoondok/api-errors";
import { kstTodayIso } from "@/features/hoondok/dates";
import { ApiError } from "@/lib/api";
import { type AiDailyDraft, type AiDailyResponse, aiDailyAPI, isSubtitle, sourceLabel, statusBadge } from "./api";

// Textarea primitive 가 없어 기본 <textarea> 에 Input 과 같은 토큰 클래스를 쓴다(rag-trace 와 같은 방식).
export const TEXTAREA_CLASS =
  "min-h-24 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-base transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm";

type Triple = [string, string, string];

function errorText(err: unknown, fallback: string): string {
  // 409(버전 충돌·상태 충돌)·400(인용 불일치)·422 는 서버 문구가 더 정확하다
  if (err instanceof ApiError && [400, 409, 422].includes(err.status)) return err.message;
  return mutationErrorMessage(err, fallback);
}

function Group({ step, title, children }: { step?: string; title: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-3 rounded-xl border bg-card p-4">
      <legend className="px-1 text-sm font-semibold">
        {step && <span className="mr-1.5 text-muted-foreground tabular-nums">{step}</span>}
        {title}
      </legend>
      {children}
    </fieldset>
  );
}

function TextField(props: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  multiline?: boolean;
  maxLength?: number;
  disabled?: boolean;
}) {
  const { id, label, value, onChange, multiline, maxLength, disabled } = props;
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {multiline ? (
        <textarea
          id={id}
          className={TEXTAREA_CLASS}
          value={value}
          maxLength={maxLength}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <Input
          id={id}
          value={value}
          maxLength={maxLength}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </div>
  );
}

export function AiDailyEditor({ id }: { id: string }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["ai-daily", "detail", id],
    queryFn: () => aiDailyAPI.get(id),
    refetchInterval: (q) => (q.state.data?.status === "generating" ? 5000 : false),
  });
  const item = query.data;
  // 폴링·저장 응답으로 편집 중인 글을 덮지 않는다. 새 생성 결과(generated_at 변경)가 올 때만 다시 채운다.
  const [form, setForm] = useState<AiDailyDraft | null>(null);
  const [formKey, setFormKey] = useState("");
  const key = item ? `${item.id}:${item.generated_at ?? ""}` : "";
  if (item && key !== formKey) {
    setFormKey(key);
    setForm(item.draft ?? null);
  }
  const [openDate, setOpenDate] = useState(kstTodayIso());
  const [confirm, setConfirm] = useState<"regenerate" | "delete" | null>(null);
  const [error, setError] = useState("");

  function applied(next: AiDailyResponse, message: string) {
    queryClient.setQueryData(["ai-daily", "detail", id], next);
    void queryClient.invalidateQueries({ queryKey: ["ai-daily", "list"] });
    setError("");
    setConfirm(null);
    toast.success(message);
  }
  const failed = (fallback: string) => (err: unknown) => setError(errorText(err, fallback));

  const save = useMutation({
    mutationFn: () => aiDailyAPI.update(id, item?.version ?? 0, form as AiDailyDraft),
    onSuccess: (next) => applied(next, next.quote_ok ? "저장했어요" : "저장했어요. 오늘의 문장이 원문과 달라요"),
    onError: failed("저장하지 못했어요. 입력 내용은 그대로 있어요"),
  });
  const regenerate = useMutation({
    mutationFn: () => aiDailyAPI.regenerate(id),
    onSuccess: (next) => applied(next, "다시 만들기를 시작했어요"),
    onError: failed("다시 만들기를 시작하지 못했어요"),
  });
  const publish = useMutation({
    mutationFn: () => aiDailyAPI.publish(id, openDate),
    onSuccess: (next) => applied(next, `${next.open_date} 공개로 정했어요`),
    onError: failed("공개하지 못했어요"),
  });
  const unpublish = useMutation({
    mutationFn: () => aiDailyAPI.unpublish(id),
    onSuccess: (next) => applied(next, "공개를 내렸어요"),
    onError: failed("공개를 내리지 못했어요"),
  });
  const remove = useMutation({
    mutationFn: () => aiDailyAPI.remove(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["ai-daily", "list"] });
      toast.success("삭제했어요");
      router.push("/hoondok/ai-daily");
    },
    onError: failed("삭제하지 못했어요"),
  });
  const busy = save.isPending || regenerate.isPending || publish.isPending || unpublish.isPending || remove.isPending;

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
  const dirty = form !== null && JSON.stringify(form) !== JSON.stringify(item.draft);
  const set = <K extends keyof AiDailyDraft>(field: K, value: AiDailyDraft[K]) =>
    setForm((prev) => (prev ? { ...prev, [field]: value } : prev));
  const setTriple = (field: "discover_options" | "apply_missions", index: number, value: string) =>
    setForm((prev) => {
      if (!prev) return prev;
      const next = [...prev[field]] as Triple;
      next[index] = value;
      return { ...prev, [field]: next };
    });
  const locked = item.status !== "ready";

  return (
    <div className="page-wide space-y-6">
      <header className="space-y-2">
        <Link href="/hoondok/ai-daily" className="text-sm text-muted-foreground hover:underline">
          ← AI 훈독 콘텐츠
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold tracking-tight">{form?.title || item.title || "AI 훈독 콘텐츠"}</h1>
          <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
          <StatusBadge tone="neutral">AI가 만든 글 · 공식 해설·기도문 아님</StatusBadge>
        </div>
        <p className="text-sm text-muted-foreground">{item.location_label}</p>
        <p className="text-xs text-muted-foreground">
          {sourceLabel(item.model)}
          {item.generation_seconds != null && ` · 생성 ${Math.round(item.generation_seconds)}초`}
        </p>
      </header>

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
          오늘의 문장이 원문 말씀과 글자 그대로 맞지 않아요. 원문에서 그대로 옮긴 뒤 저장해야 공개할 수 있어요.
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <section aria-label="원문" className="space-y-2 self-start rounded-xl border bg-card p-4 lg:sticky lg:top-4">
          <h2 className="text-sm font-semibold">
            원문 (말씀 {item.paragraph_from}–{item.paragraph_to})
          </h2>
          <div className="max-h-[70vh] space-y-2 overflow-y-auto text-sm leading-relaxed">
            {item.source_paragraphs.map((p) =>
              isSubtitle(p) ? (
                <p key={p} className="font-semibold text-muted-foreground">
                  {p}
                </p>
              ) : (
                <p key={p}>{p}</p>
              ),
            )}
          </div>
        </section>

        <div className="space-y-4">
          {form ? (
            <>
              <Group title="표지">
                <TextField
                  id="f-title"
                  label="제목"
                  value={form.title}
                  maxLength={120}
                  disabled={locked}
                  onChange={(v) => set("title", v)}
                />
                <TextField
                  id="f-opening"
                  label="여는 말"
                  multiline
                  value={form.opening}
                  maxLength={600}
                  disabled={locked}
                  onChange={(v) => set("opening", v)}
                />
              </Group>
              <Group step="1" title="새김">
                <TextField
                  id="f-key"
                  label="오늘의 문장 (원문 그대로)"
                  multiline
                  value={form.key_sentence}
                  maxLength={300}
                  disabled={locked}
                  onChange={(v) => set("key_sentence", v)}
                />
                <div className="space-y-1.5">
                  <Label htmlFor="f-key-paragraph">문장이 있는 말씀 번호</Label>
                  <Input
                    id="f-key-paragraph"
                    type="number"
                    min={1}
                    className="w-24"
                    value={form.key_paragraph}
                    disabled={locked}
                    onChange={(e) => set("key_paragraph", Number(e.target.value))}
                  />
                </div>
              </Group>
              <Group step="2" title="발견">
                <TextField
                  id="f-discover"
                  label="설명"
                  multiline
                  value={form.discover_explanation}
                  disabled={locked}
                  onChange={(v) => set("discover_explanation", v)}
                />
                <TextField
                  id="f-question"
                  label="질문"
                  value={form.discover_question}
                  maxLength={300}
                  disabled={locked}
                  onChange={(v) => set("discover_question", v)}
                />
                {form.discover_options.map((value, index) => (
                  <TextField
                    key={`o${index}`}
                    id={`f-option-${index}`}
                    label={`보기 ${index + 1}`}
                    value={value}
                    maxLength={120}
                    disabled={locked}
                    onChange={(v) => setTriple("discover_options", index, v)}
                  />
                ))}
              </Group>
              <Group step="3" title="적용">
                <TextField
                  id="f-apply"
                  label="설명"
                  multiline
                  value={form.apply_explanation}
                  disabled={locked}
                  onChange={(v) => set("apply_explanation", v)}
                />
                {form.apply_missions.map((value, index) => (
                  <TextField
                    key={`m${index}`}
                    id={`f-mission-${index}`}
                    label={`실천 ${index + 1}`}
                    value={value}
                    maxLength={120}
                    disabled={locked}
                    onChange={(v) => setTriple("apply_missions", index, v)}
                  />
                ))}
              </Group>
              <Group step="4" title="기도">
                <TextField
                  id="f-prayer"
                  label="기도문"
                  multiline
                  value={form.prayer}
                  maxLength={1000}
                  disabled={locked}
                  onChange={(v) => set("prayer", v)}
                />
              </Group>
              <div className="flex flex-wrap items-center gap-3">
                <Button disabled={locked || !dirty || busy} onClick={() => save.mutate()}>
                  {save.isPending ? "저장하는 중…" : "저장"}
                </Button>
                {dirty && <span className="text-sm text-muted-foreground">저장하지 않은 변경이 있어요</span>}
              </div>
            </>
          ) : (
            item.status !== "generating" && <p className="text-sm text-muted-foreground">아직 만든 글이 없어요.</p>
          )}

          <Group title="공개">
            {item.published ? (
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-sm">오픈일 {item.open_date} (KST)</span>
                <Button variant="outline" disabled={busy} onClick={() => unpublish.mutate()}>
                  공개 내리기
                </Button>
              </div>
            ) : (
              <div className="flex flex-wrap items-end gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="f-open-date">오픈일 (KST)</Label>
                  <Input
                    id="f-open-date"
                    type="date"
                    min={kstTodayIso()}
                    value={openDate}
                    onChange={(e) => setOpenDate(e.target.value)}
                  />
                </div>
                <Button
                  disabled={locked || dirty || !item.quote_ok || !openDate || busy}
                  onClick={() => publish.mutate()}
                >
                  이 날짜에 공개
                </Button>
                {dirty && <span className="text-sm text-muted-foreground">먼저 저장해 주세요</span>}
              </div>
            )}
          </Group>

          {!item.published && (
            <Group title="다시 만들기·삭제">
              {confirm ? (
                <div role="alertdialog" aria-label="확인" className="space-y-3">
                  <p className="text-sm">
                    {confirm === "regenerate"
                      ? "같은 원문으로 AI가 글을 다시 만들어요. 지금 편집한 글은 사라져요. 다시 만들까요?"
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
                  <Button variant="outline" disabled={busy} onClick={() => setConfirm("regenerate")}>
                    다시 만들기
                  </Button>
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
