"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, ImagePlus, Trash2 } from "lucide-react";
import Image from "next/image";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { mutationErrorMessage } from "@/features/hoondok/api-errors";
import { ApiError } from "@/lib/api";
import { Group } from "./ai-daily-fields";
import { type AiDailyImage, type AiDailyResponse, aiDailyAPI, type ImagePromptOptions } from "./api";

const MAX_IMAGES = 4;
const MAX_BYTES = 10 * 1024 * 1024;

const PLACEMENTS: Record<AiDailyImage["placement"], string> = {
  cover: "표지",
  s1: "새김",
  s2: "발견",
  s3: "적용",
  s4: "기도",
};

// 선택지 문구. 실제 프롬프트 문장은 서버(ai_daily_image_prompt.py)가 만든다.
const OPTIONS: { key: keyof ImagePromptOptions; label: string; choices: Record<string, string> }[] = [
  { key: "kind", label: "그림 종류", choices: { scene: "일상 장면", concept: "개념 비유" } },
  {
    key: "style",
    label: "스타일",
    choices: { watercolor: "수채화", soft_illust: "부드러운 일러스트", photo: "사진 느낌", flat: "평면 일러스트" },
  },
  {
    key: "people",
    label: "등장인물",
    choices: { youth: "청년 한 명", family: "가족", all_ages: "여러 세대", none: "사람 없음" },
  },
  {
    key: "heaven_parent",
    label: "하늘부모님 표현",
    choices: { light: "빛·햇살로만", human: "빛의 실루엣", symbol: "단순한 상징" },
  },
  { key: "ratio", label: "화면 비율", choices: { "16:9": "16:9 가로", "4:5": "4:5 세로", "1:1": "1:1 정사각" } },
  { key: "text_in_image", label: "그림 속 글자", choices: { none: "넣지 않기", short: "짧은 글귀 한 줄" } },
];

const DEFAULT_OPTIONS: ImagePromptOptions = {
  kind: "scene",
  style: "soft_illust",
  people: "youth",
  heaven_parent: "light",
  ratio: "16:9",
  text_in_image: "none",
};

function errorText(err: unknown, fallback: string): string {
  // 409(4장 초과·상태 충돌)·413(용량)·422(형식) 는 서버 문구가 더 정확하다
  if (err instanceof ApiError && [400, 409, 413, 422].includes(err.status)) return err.message;
  return mutationErrorMessage(err, fallback);
}

/** 편집 화면의 "그림" 묶음 — 프롬프트 만들기, 올리기, 자리·순서·설명 고치기. 글(draft)이 있을 때만 그린다. */
export function AiDailyImages({ item, disabled }: { item: AiDailyResponse; disabled: boolean }) {
  const queryClient = useQueryClient();
  const [options, setOptions] = useState<ImagePromptOptions>(DEFAULT_OPTIONS);
  const [copied, setCopied] = useState<"done" | "failed" | null>(null);
  const [error, setError] = useState("");
  const images = item.images ?? [];
  const full = images.length >= MAX_IMAGES;

  const prompt = useQuery({
    queryKey: ["ai-daily", "image-prompt", item.id, options],
    queryFn: () => aiDailyAPI.imagePrompt(item.id, options),
  });

  function applied(next: AiDailyResponse, message: string) {
    queryClient.setQueryData(["ai-daily", "detail", item.id], next);
    setError("");
    toast.success(message);
  }
  const failed = (fallback: string) => (err: unknown) => setError(errorText(err, fallback));

  const upload = useMutation({
    mutationFn: (file: File) => aiDailyAPI.uploadImage(item.id, file, options.kind),
    onSuccess: (next) => applied(next, "그림을 올렸어요"),
    onError: failed("그림을 올리지 못했어요"),
  });
  const update = useMutation({
    mutationFn: ({ imageId, data }: { imageId: string; data: Parameters<typeof aiDailyAPI.updateImage>[2] }) =>
      aiDailyAPI.updateImage(item.id, imageId, data),
    onSuccess: (next) => applied(next, "그림을 고쳤어요"),
    onError: failed("그림을 고치지 못했어요"),
  });
  const remove = useMutation({
    mutationFn: (imageId: string) => aiDailyAPI.removeImage(item.id, imageId),
    onSuccess: (next) => applied(next, "그림을 지웠어요"),
    onError: failed("그림을 지우지 못했어요"),
  });
  const busy = disabled || upload.isPending || update.isPending || remove.isPending;

  function choose(file: File | undefined) {
    if (!file) return;
    if (file.size > MAX_BYTES) {
      setError("그림은 10MB 이하로 올려 주세요");
      return;
    }
    upload.mutate(file);
  }

  async function copy() {
    if (!prompt.data) return;
    try {
      await navigator.clipboard.writeText(prompt.data.prompt);
      setCopied("done");
    } catch {
      setCopied("failed");
    }
    setTimeout(() => setCopied(null), 2000);
  }

  return (
    <Group title="그림">
      <div className="grid gap-3 sm:grid-cols-2">
        {OPTIONS.map(({ key, label, choices }) => (
          <div key={key} className="space-y-1.5">
            <Label htmlFor={`image-${key}`}>{label}</Label>
            <NativeSelect
              id={`image-${key}`}
              value={options[key]}
              onChange={(e) => setOptions((prev) => ({ ...prev, [key]: e.target.value }))}
            >
              {Object.entries(choices).map(([value, text]) => (
                <option key={value} value={value}>
                  {text}
                </option>
              ))}
            </NativeSelect>
          </div>
        ))}
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="image-prompt">그림 프롬프트</Label>
          <Button variant="outline" size="sm" disabled={!prompt.data} onClick={() => void copy()}>
            {copied === "done" ? "복사했어요" : copied === "failed" ? "복사하지 못했어요" : "복사"}
          </Button>
        </div>
        <textarea
          id="image-prompt"
          readOnly
          rows={8}
          value={prompt.data?.prompt ?? (prompt.isError ? "프롬프트를 불러오지 못했어요" : "불러오는 중…")}
          className="w-full rounded-lg border border-input bg-muted/40 p-2.5 font-mono text-xs leading-relaxed"
        />
        <p className="text-xs text-muted-foreground">
          내 AI(ChatGPT·Gemini 등)에 붙여넣어 그림을 만든 뒤 아래에 올려 주세요.
          {prompt.data && ` 올리면 '${PLACEMENTS[prompt.data.placement]}' 화면에 먼저 놓여요.`}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <label
          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm ${
            busy || full ? "pointer-events-none opacity-50" : "cursor-pointer hover:bg-muted"
          }`}
        >
          <ImagePlus className="size-4" aria-hidden="true" />
          {upload.isPending ? "올리는 중…" : "그림 올리기"}
          <input
            className="sr-only"
            type="file"
            accept="image/png,image/jpeg,image/webp"
            aria-label="그림 파일 고르기"
            disabled={busy || full}
            onChange={(e) => {
              choose(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
        <span className="text-xs text-muted-foreground">
          {full ? `그림은 ${MAX_IMAGES}장까지예요. 하나를 지운 뒤 올려 주세요.` : "PNG·JPG·WEBP, 10MB 이하"}
        </span>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      {images.length > 0 && (
        <ul className="space-y-3">
          {images.map((image) => {
            const same = images.filter((other) => other.placement === image.placement);
            const index = same.findIndex((other) => other.id === image.id);
            const move = (step: number) =>
              update.mutate({ imageId: image.id, data: { sort_order: same[index + step].sort_order } });
            return (
              <li key={image.id} className="flex gap-3 rounded-lg border p-3">
                <Image
                  unoptimized
                  src={image.url}
                  alt={image.caption ?? `${PLACEMENTS[image.placement]} 그림`}
                  width={image.width}
                  height={image.height}
                  className="h-24 w-32 shrink-0 rounded-md bg-muted object-cover"
                />
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap gap-2">
                    <div className="w-28">
                      <NativeSelect
                        aria-label="놓을 화면"
                        value={image.placement}
                        disabled={busy}
                        onChange={(e) =>
                          update.mutate({
                            imageId: image.id,
                            data: { placement: e.target.value as AiDailyImage["placement"] },
                          })
                        }
                      >
                        {Object.entries(PLACEMENTS).map(([value, text]) => (
                          <option key={value} value={value}>
                            {text}
                          </option>
                        ))}
                      </NativeSelect>
                    </div>
                    <div className="w-28">
                      <NativeSelect
                        aria-label="글 위·아래"
                        value={image.position}
                        disabled={busy}
                        onChange={(e) =>
                          update.mutate({
                            imageId: image.id,
                            data: { position: e.target.value as AiDailyImage["position"] },
                          })
                        }
                      >
                        <option value="above">글 위</option>
                        <option value="below">글 아래</option>
                      </NativeSelect>
                    </div>
                  </div>
                  <Input
                    key={`${image.id}:${image.caption ?? ""}`}
                    aria-label="그림 설명"
                    placeholder="그림 설명(선택, 120자)"
                    maxLength={120}
                    defaultValue={image.caption ?? ""}
                    disabled={busy}
                    onBlur={(e) => {
                      const caption = e.target.value.trim();
                      if (caption !== (image.caption ?? "")) update.mutate({ imageId: image.id, data: { caption } });
                    }}
                  />
                  <div className="flex gap-1">
                    <Button
                      variant="outline"
                      size="icon-sm"
                      aria-label="앞으로"
                      disabled={busy || index === 0}
                      onClick={() => move(-1)}
                    >
                      <ArrowUp />
                    </Button>
                    <Button
                      variant="outline"
                      size="icon-sm"
                      aria-label="뒤로"
                      disabled={busy || index === same.length - 1}
                      onClick={() => move(1)}
                    >
                      <ArrowDown />
                    </Button>
                    <Button
                      variant="outline"
                      size="icon-sm"
                      aria-label="그림 지우기"
                      disabled={busy}
                      onClick={() => remove.mutate(image.id)}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Group>
  );
}
