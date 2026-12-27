"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import type { AiDailyImportCheck } from "@truewords/api-client-ts/types";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useLeaveGuard } from "@/components/leave-guard";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { DraftFields, SourcePanel, TEXTAREA_CLASS } from "./ai-daily-fields";
import { type AiDailyDraft, type AiDailyImportPreview, aiDailyAPI, serverErrorText } from "./api";

// 값은 model 칸에 `external:<값>` 으로 남고 상세 화면에 "<값>로 만들어 가져옴"으로 보인다.
const SOURCES = [
  { value: "ChatGPT", label: "ChatGPT" },
  { value: "Claude", label: "Claude" },
  { value: "Gemini", label: "Gemini" },
  { value: "외부 AI", label: "기타" },
];
const MAX_RAW = 20000; // 서버 한도(글자 수)와 같다
const MAX_FILE_BYTES = 100 * 1024;

type Mode = "paste" | "file";

// 등록 요청 본문 검증(FastAPI)은 필드 이름을 한국어로 알려 주지 못하니, 빈 칸·번호 오류는 화면에서 먼저 막는다.
function blankField(form: AiDailyDraft): string | null {
  const texts: [string, string][] = [
    ["제목", form.title],
    ["여는 말", form.opening],
    ["오늘의 문장", form.key_sentence],
    ["발견 설명", form.discover_explanation],
    ["질문", form.discover_question],
    ...form.discover_options.map((v, i): [string, string] => [`보기 ${i + 1}`, v]),
    ["적용 설명", form.apply_explanation],
    ...form.apply_missions.map((v, i): [string, string] => [`실천 ${i + 1}`, v]),
    ["기도문", form.prayer],
  ];
  const empty = texts.find(([, value]) => !value.trim());
  if (empty) return `${empty[0]}이(가) 비어 있어요`;
  if (!Number.isInteger(form.key_paragraph) || form.key_paragraph < 1 || form.key_paragraph > 999)
    return "문장이 있는 말씀 번호를 1–999 정수로 적어 주세요";
  return null;
}

/**
 * 관리자 구독 AI(ChatGPT·Claude·Gemini 앱 등)로 만들기.
 * 프롬프트 복사 → 결과 붙여넣기·JSON 파일 → 결과 검사(검증만) → 폼에서 검토·수정 → 등록.
 */
export function AiDailyExternal({
  slug,
  from,
  to,
  creating = false,
}: {
  slug: string;
  from: number;
  to: number;
  /** 묻고 Gemini로 만드는 중. 실패해 이 글이 남으면 다시 지키도록 그동안만 바꾼 것으로 세지 않는다 */
  creating?: boolean;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("paste");
  const [raw, setRaw] = useState("");
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [fileError, setFileError] = useState("");
  const [source, setSource] = useState(SOURCES[0].value);
  const [copied, setCopied] = useState<"done" | "failed" | null>(null);
  const [review, setReview] = useState<AiDailyImportPreview | null>(null);
  const [form, setForm] = useState<AiDailyDraft | null>(null);
  const edited = form !== null && JSON.stringify(form) !== JSON.stringify(review?.draft);
  const { requestLeave, leave } = useLeaveGuard({ dirty: edited && !creating });
  // 고친 글을 버리고 [다른 결과 검사]로 돌아가도 붙여넣은 글은 남는다. 그때 다시 지키도록 따로 센다
  useLeaveGuard({ dirty: raw.trim() !== "" && !edited && !creating });

  const prompt = useQuery({
    queryKey: ["ai-daily", "prompt", slug, from, to],
    queryFn: () => aiDailyAPI.prompt(slug, from, to),
    retry: false,
  });
  const content = mode === "file" ? (file?.text ?? "") : raw;
  const check = useMutation({
    // 파일은 엄격(내용 전체가 정해진 키의 JSON 객체 하나), 붙여넣기는 앞뒤 설명·코드펜스를 허용한다
    mutationFn: (input: AiDailyImportCheck) => aiDailyAPI.checkExternal(input),
    onSuccess: (result) => {
      setReview(result);
      setForm(result.draft);
    },
  });
  const register = useMutation({
    mutationFn: (draft: AiDailyDraft) => aiDailyAPI.importExternal({ slug, from, to, draft, source_label: source }),
    onSuccess: (item) => leave(() => router.push(`/hoondok/ai-daily/${item.id}`)),
  });

  useEffect(() => {
    if (copied !== "done") return;
    const timer = setTimeout(() => setCopied(null), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  async function copy() {
    if (!prompt.data) return;
    try {
      await navigator.clipboard.writeText(prompt.data.prompt);
      setCopied("done");
    } catch {
      setCopied("failed");
    }
  }

  async function pickFile(picked: File | undefined) {
    setFile(null);
    setFileError("");
    check.reset();
    if (!picked) return;
    if (!picked.name.toLowerCase().endsWith(".json")) return setFileError("JSON 파일(.json)만 올릴 수 있어요");
    if (picked.size > MAX_FILE_BYTES) return setFileError("파일이 너무 커요. 100KB 이하 JSON 파일만 올릴 수 있어요");
    const text = await picked.text();
    if (text.length > MAX_RAW) return setFileError(`파일 내용이 너무 길어요(최대 ${MAX_RAW.toLocaleString()}자)`);
    setFile({ name: picked.name, text });
  }

  function startOver() {
    setReview(null);
    setForm(null);
    setFile(null);
    setFileError("");
    check.reset();
    register.reset();
  }

  if (review && form) {
    const problem = blankField(form);
    return (
      <section aria-label="검사한 결과 검토" className="space-y-4 rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold">검사한 결과 검토</h2>
          <Button
            variant="outline"
            size="sm"
            disabled={register.isPending}
            onClick={() => (edited ? requestLeave(startOver) : startOver())}
          >
            다른 결과 검사
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">
          아직 등록되지 않았어요. 원문과 대조해 고친 뒤 등록을 눌러야 저장돼요. 나갈 날짜는 등록 뒤 편성표에서 정해요.
        </p>
        {/* 불러올 때 계산한 결과다. 오늘의 문장을 고치면 등록할 때 서버가 다시 확인한다 */}
        {!review.quote_ok && form.key_sentence === review.draft.key_sentence && (
          <p role="alert" className="rounded-xl border border-danger-border bg-danger-soft p-4 text-sm">
            오늘의 문장이 원문 말씀과 글자 그대로 맞지 않아요. 원문에서 그대로 옮겨 고쳐 주세요. 맞지 않으면 등록은
            되지만 편성할 수 없어요.
          </p>
        )}
        {(review.warnings ?? []).length > 0 && (
          <ul aria-label="알림" className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            {(review.warnings ?? []).map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        )}
        <SourcePanel from={review.paragraph_from} to={review.paragraph_to} paragraphs={review.source_paragraphs} />
        <DraftFields
          form={form}
          disabled={register.isPending}
          onChange={(update) => setForm((prev) => (prev ? update(prev) : prev))}
        />
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="ai-daily-source">쓴 AI</Label>
            <NativeSelect
              id="ai-daily-source"
              className="w-40"
              value={source}
              onChange={(e) => setSource(e.target.value)}
            >
              {SOURCES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </NativeSelect>
          </div>
          <Button disabled={register.isPending || problem !== null} onClick={() => register.mutate(form)}>
            {register.isPending ? "등록하는 중…" : "등록"}
          </Button>
        </div>
        {problem && (
          <p role="status" className="text-sm text-muted-foreground">
            {problem}
          </p>
        )}
        {register.isError && (
          <p role="alert" className="text-sm text-destructive">
            {serverErrorText(register.error, "등록하지 못했어요. 입력 내용은 그대로 있어요")}
          </p>
        )}
      </section>
    );
  }

  return (
    <section aria-label="내 AI로 만들기" className="space-y-4 rounded-xl border bg-card p-4">
      <h2 className="text-sm font-semibold">내 AI로 만들기</h2>
      <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
        <li>프롬프트 복사: 아래 프롬프트를 복사해 ChatGPT·Claude·Gemini 앱의 새 대화에 붙여넣어요.</li>
        <li>
          결과 붙여넣기: AI가 답한 JSON 전체를 복사해 붙여넣어요. 앞뒤 설명이나 ``` 표시가 붙어 있어도 괜찮아요. 결과를
          .json 파일로 저장해 올려도 돼요.
        </li>
        <li>검사: 결과 검사를 누르면 아래에 글이 채워져요. 원문과 대조해 고쳐요.</li>
        <li>등록(초안으로 저장): 등록을 누르면 보관함에 저장돼요.</li>
      </ol>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor="ai-daily-prompt">프롬프트</Label>
          <div className="flex items-center gap-2">
            {copied === "done" && (
              <span role="status" className="text-xs text-muted-foreground">
                복사됨
              </span>
            )}
            <Button variant="outline" size="sm" disabled={!prompt.isSuccess} onClick={() => void copy()}>
              프롬프트 복사
            </Button>
          </div>
        </div>
        {prompt.isPending && <p role="status">프롬프트를 만들고 있어요.</p>}
        {prompt.isError && (
          <p role="alert" className="text-sm text-destructive">
            {serverErrorText(prompt.error, "프롬프트를 만들지 못했어요")}
          </p>
        )}
        {prompt.data && (
          <textarea
            id="ai-daily-prompt"
            readOnly
            className={`${TEXTAREA_CLASS} h-48 font-mono text-xs md:text-xs`}
            value={prompt.data.prompt}
            onFocus={(e) => e.currentTarget.select()}
          />
        )}
        {copied === "failed" && (
          <p role="alert" className="text-sm text-destructive">
            복사하지 못했어요. 프롬프트 칸을 눌러 전체 선택한 뒤 직접 복사해 주세요.
          </p>
        )}
      </div>

      <div className="space-y-2">
        {/* biome-ignore lint/a11y/useSemanticElements: fieldset 은 기본 테두리·여백·min-width 가 생겨 배치가 바뀌므로 div 에 묶음 역할과 이름만 준다 */}
        <div role="group" aria-label="결과 넣는 방식" className="flex gap-2">
          {(
            [
              ["paste", "붙여넣기"],
              ["file", "JSON 파일"],
            ] as const
          ).map(([value, label]) => (
            <Button
              key={value}
              size="sm"
              variant={mode === value ? "secondary" : "outline"}
              aria-pressed={mode === value}
              onClick={() => {
                setMode(value);
                check.reset();
              }}
            >
              {label}
            </Button>
          ))}
        </div>
        {mode === "paste" ? (
          <div className="space-y-1.5">
            <Label htmlFor="ai-daily-raw">AI 결과 붙여넣기</Label>
            <textarea
              id="ai-daily-raw"
              className={`${TEXTAREA_CLASS} h-48 font-mono text-xs md:text-xs`}
              maxLength={MAX_RAW}
              placeholder='{"title": "…", "opening": "…", …}'
              value={raw}
              onChange={(e) => setRaw(e.target.value)}
            />
          </div>
        ) : (
          <div className="space-y-1.5">
            <Label htmlFor="ai-daily-file">JSON 파일 (.json, 100KB 이하)</Label>
            <input
              id="ai-daily-file"
              type="file"
              accept=".json,application/json"
              className="block text-sm file:mr-3 file:rounded-md file:border file:bg-transparent file:px-3 file:py-1.5 file:text-sm"
              onChange={(e) => void pickFile(e.target.files?.[0])}
            />
            <p className="text-xs text-muted-foreground">
              파일 내용 전체가 JSON 객체 하나여야 해요. 코드블록(```)·설명·정해진 키 밖의 항목이 있으면 받지 않아요.
            </p>
            {file && <p className="text-sm">선택한 파일: {file.name}</p>}
            {fileError && (
              <p role="alert" className="text-sm text-destructive">
                {fileError}
              </p>
            )}
          </div>
        )}
      </div>
      <Button
        disabled={!content.trim() || !prompt.isSuccess || check.isPending}
        onClick={() => check.mutate({ slug, from, to, raw: content, strict: mode === "file" })}
      >
        {check.isPending ? "검사하는 중…" : "결과 검사"}
      </Button>
      {check.isError && (
        <p role="alert" className="text-sm text-destructive">
          {serverErrorText(check.error, "검사하지 못했어요. 잠시 뒤 다시 시도해 주세요")}
        </p>
      )}
    </section>
  );
}
