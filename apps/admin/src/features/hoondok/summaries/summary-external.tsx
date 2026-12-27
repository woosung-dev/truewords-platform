"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { useLeaveGuard } from "@/components/leave-guard";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { TEXTAREA_CLASS } from "@/features/hoondok/ai-daily/ai-daily-fields";
import { serverErrorText } from "@/features/hoondok/ai-daily/api";
import { summariesAPI, type SummaryExternalItem, type SummaryTocItem } from "./api";
import { STATUS } from "./shared";

const SOURCES = ["Claude Opus", "Claude", "ChatGPT", "Gemini", "외부 AI"];
// 한 번에 맡기는 단위 수 — 서버 MAX_UNITS 와 같다
export const MAX_EXTERNAL_UNITS = 5;

/**
 * 내 AI로 만들기(말씀 AI 요약).
 * 목차에서 고른 단위의 프롬프트(작성 규칙 + 원문 전문 + 출력 형식)를 복사·내려받기 →
 * 외부 AI 답(JSON)을 붙여넣거나 파일로 열어 검사 → 통과한 건만 초안으로 가져온다.
 * 이미 요약이 있는 단위는 작업본만 덮어쓰고 공개본은 그대로 둔다.
 */
export function SummaryExternal({ selected, onClear }: { selected: SummaryTocItem[]; onClear: () => void }) {
  const queryClient = useQueryClient();
  const [raw, setRaw] = useState("");
  const [strict, setStrict] = useState(false);
  const [fileName, setFileName] = useState("");
  const [source, setSource] = useState(SOURCES[0]);
  const [checked, setChecked] = useState<SummaryExternalItem[] | null>(null);
  const [saved, setSaved] = useState<SummaryExternalItem[] | null>(null);
  const slugs = selected.map((row) => row.slug);
  const prompt = useMutation({ mutationFn: () => summariesAPI.externalPrompt(slugs) });
  const check = useMutation({
    mutationFn: () => summariesAPI.externalCheck(raw, strict),
    onSuccess: (result) => {
      setChecked(result.items);
      setSaved(null);
    },
  });
  const passed = (checked ?? []).filter((row) => row.ok);
  const versions = Object.fromEntries(
    passed.flatMap((row) => (row.slug && row.existing_version != null ? [[row.slug, row.existing_version]] : [])),
  );
  const save = useMutation({
    mutationFn: () => summariesAPI.externalImport(raw, strict, source, versions),
    onSuccess: (result) => {
      setSaved(result.items);
      const count = result.items.filter((row) => row.saved).length;
      toast.success(`${count}건을 초안으로 등록했어요`);
      void queryClient.invalidateQueries({ queryKey: ["summary-admin"] });
    },
  });

  function reset(next: string, isFile: boolean, name = "") {
    setRaw(next);
    setStrict(isFile);
    setFileName(name);
    setChecked(null);
    setSaved(null);
  }
  // 파일로 연 글(strict)은 다시 열면 되므로 세지 않는다
  useLeaveGuard({ dirty: raw.trim() !== "" && !strict && saved === null, onDiscard: () => reset("", false) });
  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("프롬프트를 복사했어요");
    } catch {
      toast.error("복사하지 못했어요. 프롬프트 칸을 직접 선택해 복사해 주세요");
    }
  }
  function download(text: string) {
    const url = URL.createObjectURL(new Blob([text], { type: "text/markdown;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `AI요약_프롬프트_${slugs.join("_")}.md`;
    link.click();
    URL.revokeObjectURL(url);
  }

  const shown = saved ?? checked;
  return (
    <section aria-label="내 AI로 만들기" className="space-y-4 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">내 AI로 만들기</h2>
        <span className="text-sm text-muted-foreground">
          서버는 AI를 부르지 않아요. 프롬프트를 내 AI에 붙여넣어 만들어요.
        </span>
      </div>
      <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
        <li>
          프롬프트 복사: 아래 목차에서 단위를 고르고(최대 {MAX_EXTERNAL_UNITS}개) 프롬프트를 만들어 복사하거나 내려받아
          내 AI(Claude 등)의 새 대화에 붙여넣어요.
        </li>
        <li>결과 붙여넣기: AI가 답한 JSON 전체를 붙여넣거나 파일로 열어요.</li>
        <li>검사: 결과 검사를 눌러 형식과 원문 인용을 확인해요.</li>
        <li>
          등록(초안으로 저장): 통과한 건만 초안으로 저장돼요. 이미 있는 요약은 작업본만 덮어쓰고 공개본은 그대로예요.
          그림은 편집 화면의 그림 칸에서 프롬프트를 복사해 만든 뒤 올려요.
        </li>
      </ol>

      <div className="space-y-2">
        <p className="text-sm" aria-live="polite">
          고른 단위 {selected.length}개
          {selected.length > 0 && <span className="text-muted-foreground"> · {slugs.join(", ")}</span>}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            disabled={selected.length === 0 || prompt.isPending}
            onClick={() => prompt.mutate()}
          >
            {prompt.isPending ? "프롬프트 만드는 중…" : "프롬프트 만들기"}
          </Button>
          {selected.length > 0 && (
            <Button
              variant="ghost"
              onClick={() => {
                onClear();
                prompt.reset();
              }}
            >
              선택 비우기
            </Button>
          )}
        </div>
        {prompt.isError && (
          <p role="alert" className="text-sm text-destructive">
            {serverErrorText(prompt.error, "프롬프트를 만들지 못했어요")}
          </p>
        )}
        {prompt.data && (
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label htmlFor="summary-prompt">
                프롬프트 (
                {prompt.data.items.map((u) => `${u.slug} ${u.paragraph_label} ${u.paragraph_count}개`).join(" · ")})
              </Label>
              <span className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => void copy(prompt.data.prompt)}>
                  프롬프트 복사
                </Button>
                <Button size="sm" variant="outline" onClick={() => download(prompt.data.prompt)}>
                  프롬프트 내려받기
                </Button>
              </span>
            </div>
            <textarea id="summary-prompt" readOnly rows={8} className={TEXTAREA_CLASS} value={prompt.data.prompt} />
          </div>
        )}
      </div>

      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label htmlFor="summary-raw">AI 결과(JSON 객체 또는 배열)</Label>
          <label className="cursor-pointer text-sm underline underline-offset-4">
            JSON 파일 열기
            <Input
              className="sr-only"
              type="file"
              accept="application/json,.json"
              aria-label="결과 JSON 파일"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) reset(await file.text(), true, file.name);
              }}
            />
          </label>
        </div>
        {fileName && <p className="text-xs text-muted-foreground">파일: {fileName} (정해진 키만 받는 엄격 검사)</p>}
        <textarea
          id="summary-raw"
          rows={8}
          className={TEXTAREA_CLASS}
          value={raw}
          onChange={(e) => reset(e.target.value, false)}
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

      {shown && (
        <ul aria-label={saved ? "등록 결과" : "검사 결과"} className="divide-y rounded-lg border text-sm">
          {shown.map((row) => (
            <li key={row.index} className="space-y-1 px-3 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="w-6 tabular-nums text-muted-foreground">{row.index + 1}</span>
                {row.saved ? (
                  <StatusBadge tone="success">{row.action === "overwritten" ? "작업본 덮어씀" : "새 초안"}</StatusBadge>
                ) : row.ok ? (
                  <StatusBadge tone={saved ? "danger" : "success"}>{saved ? "저장 안 됨" : "통과"}</StatusBadge>
                ) : (
                  <StatusBadge tone="danger">오류</StatusBadge>
                )}
                <span className="min-w-0 flex-1">
                  {row.title ?? row.slug ?? "slug 없음"}
                  {row.unit && <span className="block text-xs text-muted-foreground">{row.unit.location_label}</span>}
                </span>
                {row.existing_unit_id && !row.saved && (
                  <StatusBadge tone="warning">
                    기존 요약 {STATUS[row.existing_status ?? "draft"]}
                    {row.existing_published ? " · 공개 중" : ""} — 작업본만 덮어써요
                  </StatusBadge>
                )}
                {row.saved && row.unit_id && (
                  <Link className="underline underline-offset-4" href={`/hoondok/summaries/${row.unit_id}/edit`}>
                    편집 열기
                  </Link>
                )}
              </div>
              {(row.errors ?? []).map((text) => (
                <p key={text} className="pl-8 text-destructive">
                  {text}
                </p>
              ))}
              {(row.warnings ?? []).map((text) => (
                <p key={text} className="pl-8 text-muted-foreground">
                  확인: {text}
                </p>
              ))}
            </li>
          ))}
        </ul>
      )}
      {checked && !saved && (
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="summary-source">쓴 AI</Label>
            <NativeSelect
              id="summary-source"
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
            {save.isPending ? "등록하는 중…" : `통과한 ${passed.length}건 등록(초안으로 저장)`}
          </Button>
        </div>
      )}
      {save.isError && (
        <p role="alert" className="text-sm text-destructive">
          {serverErrorText(save.error, "등록하지 못했어요")}
        </p>
      )}
    </section>
  );
}
