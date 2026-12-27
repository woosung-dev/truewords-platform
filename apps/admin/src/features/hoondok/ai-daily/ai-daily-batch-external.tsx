"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { useLeaveGuard } from "@/components/leave-guard";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { TEXTAREA_CLASS } from "./ai-daily-fields";
import { type AiDailyBatchCheck, type AiDailyCreate, aiDailyAPI, serverErrorText } from "./api";
import { listQuery } from "./queries";

const SOURCES = ["ChatGPT", "Claude", "Gemini", "외부 AI"];

/**
 * 내 AI로 여러 개 만들기.
 * 프롬프트 하나 복사 → AI가 낸 JSON 배열 붙여넣기 → 원소별 검사 → 통과한 것만 저장.
 */
export function AiDailyBatchExternal({ items }: { items: AiDailyCreate[] }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [raw, setRaw] = useState("");
  const [source, setSource] = useState(SOURCES[0]);
  const [result, setResult] = useState<AiDailyBatchCheck | null>(null);
  const { leave } = useLeaveGuard({ dirty: raw.trim() !== "" });
  const prompt = useMutation({ mutationFn: () => aiDailyAPI.promptBatch(items) });
  const check = useMutation({
    mutationFn: () => aiDailyAPI.checkExternalBatch(items, raw),
    onSuccess: setResult,
  });
  const passed = (result?.items ?? []).flatMap((row) => (row.ok && row.preview ? [row.preview] : []));
  const save = useMutation({
    mutationFn: () =>
      aiDailyAPI.importExternalBatch(
        passed.map((p) => ({
          slug: p.slug,
          from: p.paragraph_from,
          to: p.paragraph_to,
          draft: p.draft,
          source_label: source,
        })),
      ),
    onSuccess: (saved) => {
      toast.success(`${saved.length}건을 보관함에 넣었어요`);
      void queryClient.invalidateQueries({ queryKey: listQuery.queryKey });
      leave(() => router.push("/hoondok/ai-daily"));
    },
  });

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("프롬프트를 복사했어요");
    } catch {
      toast.error("복사하지 못했어요. 프롬프트 칸을 직접 선택해 복사해 주세요");
    }
  }

  return (
    <div className="space-y-4">
      <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
        <li>프롬프트 복사: 프롬프트를 만들어 복사한 뒤 AI 앱의 새 대화에 붙여넣어요.</li>
        <li>결과 붙여넣기: AI가 답한 JSON 배열 전체를 붙여넣어요.</li>
        <li>검사: 결과 검사를 눌러 형식과 원문 인용을 확인해요.</li>
        <li>등록(초안으로 저장): 통과한 글만 보관함에 저장돼요. 저장한 뒤 편집 화면에서 다듬어요.</li>
      </ol>
      {prompt.data ? (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="batch-prompt">프롬프트 ({prompt.data.items.length}건)</Label>
            <Button size="sm" variant="outline" onClick={() => void copy(prompt.data.prompt)}>
              복사
            </Button>
          </div>
          <textarea id="batch-prompt" readOnly rows={6} className={TEXTAREA_CLASS} value={prompt.data.prompt} />
        </div>
      ) : (
        <Button variant="outline" disabled={prompt.isPending} onClick={() => prompt.mutate()}>
          {prompt.isPending ? "프롬프트 만드는 중…" : "프롬프트 만들기"}
        </Button>
      )}
      {prompt.isError && (
        <p role="alert" className="text-sm text-destructive">
          {serverErrorText(prompt.error, "프롬프트를 만들지 못했어요")}
        </p>
      )}

      <div className="space-y-1.5">
        <Label htmlFor="batch-raw">AI 결과(JSON 배열)</Label>
        <textarea
          id="batch-raw"
          rows={8}
          className={TEXTAREA_CLASS}
          value={raw}
          onChange={(e) => {
            setRaw(e.target.value);
            setResult(null);
          }}
        />
      </div>
      <Button disabled={!raw.trim() || check.isPending} onClick={() => check.mutate()}>
        {check.isPending ? "검사하는 중…" : "결과 검사"}
      </Button>
      {check.isError && (
        <p role="alert" className="text-sm text-destructive">
          {serverErrorText(check.error, "검사하지 못했어요")}
        </p>
      )}

      {result && (
        <>
          <ul aria-label="검사 결과" className="divide-y rounded-lg border text-sm">
            {result.items.map((row) => (
              <li key={row.index} className="flex flex-wrap items-center gap-2 px-3 py-2">
                <span className="w-6 tabular-nums text-muted-foreground">{row.index + 1}</span>
                {row.ok && row.preview ? (
                  <>
                    <StatusBadge tone="success">통과</StatusBadge>
                    <span className="flex-1">
                      {row.preview.draft.title}
                      <span className="block text-xs text-muted-foreground">{row.preview.location_label}</span>
                    </span>
                    {!row.preview.quote_ok && <StatusBadge tone="danger">오늘의 문장 원문 불일치</StatusBadge>}
                    {(row.preview.warnings ?? []).map((w) => (
                      <span key={w} className="basis-full pl-8 text-xs text-muted-foreground">
                        알림: {w}
                      </span>
                    ))}
                  </>
                ) : (
                  <>
                    <StatusBadge tone="danger">오류</StatusBadge>
                    <span className="flex-1">{row.error}</span>
                  </>
                )}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="batch-source">쓴 AI</Label>
              <NativeSelect
                id="batch-source"
                className="w-40"
                value={source}
                onChange={(e) => setSource(e.target.value)}
              >
                {SOURCES.map((s) => (
                  <option key={s} value={s}>
                    {s === "외부 AI" ? "기타" : s}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <Button disabled={passed.length === 0 || save.isPending} onClick={() => save.mutate()}>
              {save.isPending ? "등록하는 중…" : `통과한 ${passed.length}건 등록`}
            </Button>
          </div>
          {save.isError && (
            <p role="alert" className="text-sm text-destructive">
              {serverErrorText(save.error, "등록하지 못했어요")}
            </p>
          )}
        </>
      )}
    </div>
  );
}
