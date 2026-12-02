"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { loadErrorMessage } from "@/features/hoondok/api-errors";
import { ApiError } from "@/lib/api";
import { TEXTAREA_CLASS } from "./ai-daily-editor";
import { aiDailyAPI } from "./api";

// 값은 model 칸에 `external:<값>` 으로 남고 상세 화면에 "<값>로 만들어 가져옴"으로 보인다.
const SOURCES = [
  { value: "ChatGPT", label: "ChatGPT" },
  { value: "Claude", label: "Claude" },
  { value: "Gemini", label: "Gemini" },
  { value: "외부 AI", label: "기타" },
];

function errorText(err: unknown, fallback: string): string {
  // 422 는 서버가 어느 필드가 틀렸는지 알려 준다
  if (err instanceof ApiError && err.status !== 401 && err.status !== 403) return err.message;
  return loadErrorMessage(err, fallback);
}

/** 관리자 구독 AI(ChatGPT·Claude·Gemini 앱 등)로 만들기 — 프롬프트 복사 → 결과 붙여넣기 → 가져오기. */
export function AiDailyExternal({ slug, from, to }: { slug: string; from: number; to: number }) {
  const router = useRouter();
  const [source, setSource] = useState(SOURCES[0].value);
  const [raw, setRaw] = useState("");
  const [copied, setCopied] = useState<"done" | "failed" | null>(null);

  const prompt = useQuery({
    queryKey: ["ai-daily", "prompt", slug, from, to],
    queryFn: () => aiDailyAPI.prompt(slug, from, to),
    retry: false,
  });
  const importResult = useMutation({
    mutationFn: () => aiDailyAPI.importExternal({ slug, from, to, raw, source_label: source }),
    onSuccess: (item) => router.push(`/hoondok/ai-daily/${item.id}`),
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

  return (
    <section aria-label="내 AI로 만들기" className="space-y-4 rounded-xl border bg-card p-4">
      <h2 className="text-sm font-semibold">내 AI로 만들기</h2>
      <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
        <li>아래 프롬프트를 복사해 ChatGPT·Claude·Gemini 앱의 새 대화에 붙여넣어요.</li>
        <li>AI가 답한 JSON 전체를 복사해요. 앞뒤 설명이나 ``` 표시가 붙어 있어도 괜찮아요.</li>
        <li>쓴 AI를 고르고 결과를 붙여넣은 뒤 가져오기를 눌러요.</li>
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
            {errorText(prompt.error, "프롬프트를 만들지 못했어요")}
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

      <div className="space-y-1.5">
        <Label htmlFor="ai-daily-source">쓴 AI</Label>
        <NativeSelect id="ai-daily-source" className="w-40" value={source} onChange={(e) => setSource(e.target.value)}>
          {SOURCES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="ai-daily-raw">AI 결과 붙여넣기</Label>
        <textarea
          id="ai-daily-raw"
          className={`${TEXTAREA_CLASS} h-48 font-mono text-xs md:text-xs`}
          maxLength={20000}
          placeholder='{"title": "…", "opening": "…", …}'
          value={raw}
          onChange={(e) => setRaw(e.target.value)}
        />
      </div>
      <Button
        disabled={!raw.trim() || !prompt.isSuccess || importResult.isPending}
        onClick={() => importResult.mutate()}
      >
        {importResult.isPending ? "가져오는 중…" : "가져오기"}
      </Button>
      {importResult.isError && (
        <p role="alert" className="text-sm text-destructive">
          {errorText(importResult.error, "가져오지 못했어요. 잠시 뒤 다시 시도해 주세요")}
        </p>
      )}
    </section>
  );
}
