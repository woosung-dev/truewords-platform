"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ImageUp, Trash2 } from "lucide-react";
import { useRef } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import { mutationErrorMessage } from "../api-errors";
import { contentRightsSeriesKey } from "../rights-keys";
import { rightsAPI } from "../rights-api";
import type { SeriesSummaryItem } from "../types";

// 서버 검사(AI 훈독 그림·배경음 그림과 같다)와 맞춘다.
const COVER_IMAGE_ACCEPT = "image/png,image/jpeg,image/webp";

// 서버 검사(형식·크기)에 걸린 이유를 그대로 알려 준다. 나머지는 공통 문구.
function uploadErrorMessage(err: unknown): string {
  if (err instanceof ApiError && err.status === 413) return "그림은 10MB 이하로 올려 주세요";
  if (err instanceof ApiError && err.status === 422) return "PNG·JPEG·WebP 그림을 올려 주세요";
  return mutationErrorMessage(err, "표지를 올리지 못했습니다");
}

/** API-HD-092 저작물 표지 그림 칸. 그림이 없으면 사용자 서고는 지금처럼 글자 표지를 그린다. */
export default function SeriesCoverCell({ item, title }: { item: SeriesSummaryItem; title: string }) {
  const queryClient = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: contentRightsSeriesKey });
  const upload = useMutation({
    mutationFn: (file: File) => rightsAPI.uploadCover(item.series, file),
    onSuccess: () => {
      toast.success(`'${title}' 표지를 올렸습니다`);
      void refresh();
    },
    onError: (err: Error) => toast.error(uploadErrorMessage(err)),
  });
  const remove = useMutation({
    mutationFn: () => rightsAPI.deleteCover(item.series),
    onSuccess: () => {
      toast.success(`'${title}' 표지를 지웠습니다. 글자 표지로 보입니다`);
      void refresh();
    },
    onError: (err: Error) => toast.error(mutationErrorMessage(err, "표지를 지우지 못했습니다")),
  });
  const busy = upload.isPending || remove.isPending;
  const cover = item.cover_url ?? null;

  return (
    <div className="flex items-center gap-2">
      {cover ? (
        // biome-ignore lint/performance/noImgElement: 관리자 프록시 파일 미리보기
        <img
          src={cover}
          alt={`${title} 표지`}
          width={36}
          height={48}
          className="h-12 w-9 shrink-0 rounded-sm border object-cover"
        />
      ) : (
        <span
          className="flex h-12 w-9 shrink-0 items-center justify-center rounded-sm border border-dashed text-[10px] text-muted-foreground"
          title="그림이 없으면 글자 표지로 보입니다"
        >
          글자
        </span>
      )}
      <div className="flex flex-col items-start">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-7 px-2"
          onClick={() => input.current?.click()}
          disabled={busy}
          aria-label={`${title} 표지 ${cover ? "바꾸기" : "올리기"}`}
        >
          <ImageUp className="mr-1 h-3.5 w-3.5" aria-hidden />
          {cover ? "바꾸기" : "올리기"}
        </Button>
        {cover && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 px-2 text-muted-foreground"
            disabled={busy}
            aria-label={`${title} 표지 지우기`}
            onClick={() => {
              if (window.confirm(`'${title}' 표지 그림을 지울까요? 사용자 서고는 글자 표지로 돌아가요.`)) {
                remove.mutate();
              }
            }}
          >
            <Trash2 className="mr-1 h-3.5 w-3.5" aria-hidden />
            지우기
          </Button>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept={COVER_IMAGE_ACCEPT}
        className="hidden"
        aria-label={`${title} 표지 그림 파일`}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) upload.mutate(file);
          e.target.value = "";
        }}
      />
    </div>
  );
}
