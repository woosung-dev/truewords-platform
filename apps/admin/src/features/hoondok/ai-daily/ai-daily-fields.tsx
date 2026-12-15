"use client";

import { type ReactNode, useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { type AiDailyDraft, isSubtitle } from "./api";

// 상세 편집과 외부 AI 결과 검토가 같은 원문 패널·필드 폼을 쓴다.

// Textarea primitive 가 없어 기본 <textarea> 에 Input 과 같은 토큰 클래스를 쓴다.
export const TEXTAREA_CLASS =
  "min-h-24 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-base transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm";

type Triple = [string, string, string];

export function Group({ step, title, children }: { step?: string; title: string; children: ReactNode }) {
  return (
    <fieldset className="min-w-0 space-y-3 py-2">
      <legend className="mb-1 w-full border-b pb-2 text-base font-semibold">
        {step && <span className="mr-2 text-sm text-primary tabular-nums">{step}</span>}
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

export function SourcePanel(props: {
  from: number;
  to: number;
  paragraphs: string[];
  className?: string;
  compact?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const sourceId = useId();
  return (
    <section aria-label="원문" className={cn("space-y-3 rounded-lg border bg-card p-4", props.className)}>
      <h2 className={cn("text-sm font-semibold", props.compact && "max-xl:sr-only")}>
        원문 (말씀 {props.from}–{props.to})
      </h2>
      {props.compact && (
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={sourceId}
          onClick={() => setExpanded(!expanded)}
          className="flex min-h-11 w-full items-center justify-between gap-3 rounded text-left text-sm font-semibold xl:hidden"
        >
          원문 · 말씀 {props.from}–{props.to}
          <span className="text-xs text-muted-foreground">{expanded ? "접기" : "펼치기"}</span>
        </button>
      )}
      <div
        id={sourceId}
        className={cn(
          "max-h-[32vh] space-y-3 overflow-y-auto text-sm leading-7 xl:max-h-[70vh]",
          props.compact && !expanded && "max-xl:hidden",
        )}
      >
        {props.paragraphs.map((p) =>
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
  );
}

/** 훈독 4단계 글 필드(표지·새김·발견·적용·기도). 바꾼 값은 이전 값을 받아 새 값을 돌려주는 함수로 알린다. */
export function DraftFields(props: {
  form: AiDailyDraft;
  onChange: (update: (prev: AiDailyDraft) => AiDailyDraft) => void;
  disabled?: boolean;
}) {
  const { form, onChange, disabled } = props;
  const set = <K extends keyof AiDailyDraft>(field: K, value: AiDailyDraft[K]) =>
    onChange((prev) => ({ ...prev, [field]: value }));
  const setTriple = (field: "discover_options" | "apply_missions", index: number, value: string) =>
    onChange((prev) => {
      const next = [...prev[field]] as Triple;
      next[index] = value;
      return { ...prev, [field]: next };
    });

  return (
    <>
      <Group title="표지">
        <TextField
          id="f-title"
          label="제목"
          value={form.title}
          maxLength={120}
          disabled={disabled}
          onChange={(v) => set("title", v)}
        />
        <TextField
          id="f-opening"
          label="여는 말"
          multiline
          value={form.opening}
          maxLength={600}
          disabled={disabled}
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
          disabled={disabled}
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
            disabled={disabled}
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
          maxLength={600}
          disabled={disabled}
          onChange={(v) => set("discover_explanation", v)}
        />
        <TextField
          id="f-question"
          label="질문"
          value={form.discover_question}
          maxLength={300}
          disabled={disabled}
          onChange={(v) => set("discover_question", v)}
        />
        {form.discover_options.map((value, index) => (
          <TextField
            // biome-ignore lint/suspicious/noArrayIndexKey: 고정 길이 칸이라 순서가 바뀌지 않는다
            key={`o${index}`}
            id={`f-option-${index}`}
            label={`보기 ${index + 1}`}
            value={value}
            maxLength={120}
            disabled={disabled}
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
          maxLength={600}
          disabled={disabled}
          onChange={(v) => set("apply_explanation", v)}
        />
        {form.apply_missions.map((value, index) => (
          <TextField
            // biome-ignore lint/suspicious/noArrayIndexKey: 고정 길이 칸이라 순서가 바뀌지 않는다
            key={`m${index}`}
            id={`f-mission-${index}`}
            label={`실천 ${index + 1}`}
            value={value}
            maxLength={120}
            disabled={disabled}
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
          disabled={disabled}
          onChange={(v) => set("prayer", v)}
        />
      </Group>
    </>
  );
}
