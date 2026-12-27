"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, ImageUp, Music, Trash2, Upload } from "lucide-react";
import { type FormEvent, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { AdminPageHeader } from "@/components/admin-page-header";
import { useLeaveGuard } from "@/components/leave-guard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { loadErrorMessage, mutationErrorMessage } from "@/features/hoondok/api-errors";
import {
  BGM_AUDIO_ACCEPT,
  BGM_DESCRIPTION_MAX,
  BGM_IMAGE_ACCEPT,
  BGM_KEY,
  BGM_TITLE_MAX,
  type BgmTrackAdmin,
  bgmAPI,
  formatBytes,
} from "@/features/hoondok/bgm-api";

/** API-HD-085·086 훈독 배경음. 사용자 앱 네 단계 훈독의 "배경음 설정" 시트에 이 순서로 보인다. */
export default function HoondokBgmPage() {
  const { data, isLoading, isError, error, refetch } = useQuery({ queryKey: BGM_KEY, queryFn: bgmAPI.list });
  const items = data ?? [];
  return (
    <div className="space-y-5 page-wide">
      <AdminPageHeader
        title="훈독 배경음"
        description="네 단계 훈독을 하는 동안 반복해서 나오는 음악이에요. 모든 훈독이 같은 목록을 쓰고, 켠 곡만 사용자 앱에 이 순서로 보여요. 사용자는 곡을 고르거나 끌 수 있어요."
      />

      <UploadForm />

      <section aria-labelledby="bgm-list-heading" className="min-w-0 overflow-hidden rounded-lg border bg-card">
        <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
          <h2 id="bgm-list-heading" className="text-base font-semibold">
            배경음 목록
            {data && <span className="ml-1.5 text-sm font-normal text-muted-foreground">{items.length}곡</span>}
          </h2>
        </div>
        {isLoading ? (
          <div className="space-y-3 p-4">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        ) : isError ? (
          <div role="alert" className="space-y-3 p-8 text-center">
            <p className="text-muted-foreground text-sm">
              {loadErrorMessage(error, "배경음 목록을 불러올 수 없습니다.")}
            </p>
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              다시 시도
            </Button>
          </div>
        ) : items.length === 0 ? (
          <p className="p-8 text-center text-muted-foreground text-sm">
            아직 배경음이 없어요. 위에서 첫 곡을 올리면 사용자 앱 훈독 화면에 배경음 설정이 나타나요.
          </p>
        ) : (
          <ol className="divide-y">
            {items.map((track, index) => (
              <TrackRow key={track.id} track={track} prev={items[index - 1]} next={items[index + 1]} />
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}

function UploadForm() {
  const queryClient = useQueryClient();
  const formRef = useRef<HTMLFormElement>(null);
  const ids = { title: useId(), description: useId(), image: useId(), audio: useId(), active: useId() };
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [image, setImage] = useState<File | null>(null);
  const [audio, setAudio] = useState<File | null>(null);

  const create = useMutation({
    mutationFn: () => {
      if (!image || !audio) throw new Error("그림과 음원을 모두 골라 주세요");
      return bgmAPI.create({ title: title.trim(), description: description.trim(), isActive, image, audio });
    },
    onSuccess: (track) => {
      toast.success(`'${track.title}' 배경음을 올렸습니다`);
      setTitle("");
      setDescription("");
      setImage(null);
      setAudio(null);
      formRef.current?.reset();
      void queryClient.invalidateQueries({ queryKey: BGM_KEY });
    },
    onError: (err: Error) => toast.error(mutationErrorMessage(err, "올리지 못했습니다")),
  });

  const canSubmit = title.trim().length > 0 && image !== null && audio !== null && !create.isPending;
  function submit(event: FormEvent) {
    event.preventDefault();
    if (canSubmit) create.mutate();
  }

  return (
    <section aria-labelledby="bgm-upload-heading" className="rounded-lg border bg-card p-4">
      <h2 id="bgm-upload-heading" className="mb-3 text-base font-semibold">
        새 배경음 올리기
      </h2>
      <form ref={formRef} onSubmit={submit} className="grid gap-4 md:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={ids.title}>제목</Label>
          <Input
            id={ids.title}
            value={title}
            maxLength={BGM_TITLE_MAX}
            placeholder="예: 고요한 강가"
            onChange={(e) => setTitle(e.target.value)}
            required
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={ids.description}>설명 (선택)</Label>
          <Input
            id={ids.description}
            value={description}
            maxLength={BGM_DESCRIPTION_MAX}
            placeholder="곡 아래 한 줄로 보여요"
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={ids.image}>그림 (PNG·JPEG·WebP, 10MB 이하 · 정사각형 권장)</Label>
          <Input
            id={ids.image}
            type="file"
            accept={BGM_IMAGE_ACCEPT}
            onChange={(e) => setImage(e.target.files?.[0] ?? null)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={ids.audio}>음원 (MP3·M4A·OGG·WAV, 20MB 이하)</Label>
          <Input
            id={ids.audio}
            type="file"
            accept={BGM_AUDIO_ACCEPT}
            onChange={(e) => setAudio(e.target.files?.[0] ?? null)}
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 md:col-span-2">
          <label htmlFor={ids.active} className="inline-flex items-center gap-2 text-sm">
            <input id={ids.active} type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
            올리자마자 사용자 앱에 보이기
          </label>
          <p className="text-xs text-muted-foreground">
            반복 재생되므로 처음과 끝이 자연스럽게 이어지는 곡이 좋아요. 저작권·사용 허락이 확인된 음원만 올려 주세요.
          </p>
          <Button type="submit" disabled={!canSubmit}>
            <Upload className="mr-1 h-4 w-4" aria-hidden />
            {create.isPending ? "올리는 중…" : "올리기"}
          </Button>
        </div>
      </form>
    </section>
  );
}

function TrackRow({ track, prev, next }: { track: BgmTrackAdmin; prev?: BgmTrackAdmin; next?: BgmTrackAdmin }) {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState(track.title);
  const [description, setDescription] = useState(track.description);
  const imageInput = useRef<HTMLInputElement>(null);
  const audioInput = useRef<HTMLInputElement>(null);
  const refresh = () => queryClient.invalidateQueries({ queryKey: BGM_KEY });
  const onError = (err: Error) => toast.error(mutationErrorMessage(err, "저장하지 못했습니다"));

  const update = useMutation({
    mutationFn: (data: Parameters<typeof bgmAPI.update>[1]) => bgmAPI.update(track.id, data),
    onSuccess: (saved) => {
      // 다시 받기 전에도 저장된 값이 처음 값이어야 떠날 때 묻지 않는다
      queryClient.setQueryData<BgmTrackAdmin[]>(BGM_KEY, (list) =>
        list?.map((item) => (item.id === saved.id ? saved : item)),
      );
      void refresh();
    },
    onError,
  });
  // 순서 바꾸기 — 이웃 곡과 position 을 맞바꾼다. 같은 값이면 목록 순서(앞=작은 값)로 벌린다.
  const swap = useMutation({
    mutationFn: async (other: BgmTrackAdmin) => {
      const [a, b] =
        track.position === other.position ? [other.position + 1, other.position] : [other.position, track.position];
      const isUp = other === prev;
      await bgmAPI.update(track.id, { position: isUp ? Math.min(a, b) : Math.max(a, b) });
      await bgmAPI.update(other.id, { position: isUp ? Math.max(a, b) : Math.min(a, b) });
    },
    // 절반만 저장됐을 때도 서버 순서로 다시 맞춘다.
    onSettled: () => void refresh(),
    onError,
  });
  const replace = useMutation({
    mutationFn: ({ kind, file }: { kind: "image" | "audio"; file: File }) => bgmAPI.replaceFile(track.id, kind, file),
    onSuccess: () => {
      toast.success("파일을 바꿨습니다");
      void refresh();
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: () => bgmAPI.remove(track.id),
    onSuccess: () => {
      toast.success(`'${track.title}' 배경음을 지웠습니다`);
      void refresh();
    },
    onError,
  });

  const isDirty = title.trim() !== track.title || description.trim() !== track.description;
  useLeaveGuard({ dirty: isDirty });
  return (
    <li className="flex flex-wrap items-start gap-4 p-4" data-id={track.id}>
      <div className="flex flex-col items-center gap-1.5">
        {/* biome-ignore lint/performance/noImgElement: 관리자 프록시 파일 미리보기 */}
        <img
          src={track.image_url}
          alt={`${track.title} 그림`}
          width={80}
          height={80}
          className="h-20 w-20 rounded-md object-cover"
        />
        <Button size="sm" variant="ghost" onClick={() => imageInput.current?.click()} disabled={replace.isPending}>
          <ImageUp className="mr-1 h-3.5 w-3.5" aria-hidden />
          그림 바꾸기
        </Button>
        <input
          ref={imageInput}
          type="file"
          accept={BGM_IMAGE_ACCEPT}
          className="hidden"
          aria-label={`${track.title} 그림 파일`}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) replace.mutate({ kind: "image", file });
            e.target.value = "";
          }}
        />
      </div>
      <div className="min-w-[16rem] flex-1 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <Input
            aria-label="제목"
            value={title}
            maxLength={BGM_TITLE_MAX}
            onChange={(e) => setTitle(e.target.value)}
            className="max-w-xs font-medium"
          />
          <Badge variant={track.is_active ? "default" : "secondary"}>{track.is_active ? "보임" : "숨김"}</Badge>
        </div>
        <Input
          aria-label="설명"
          value={description}
          maxLength={BGM_DESCRIPTION_MAX}
          placeholder="설명 없음"
          onChange={(e) => setDescription(e.target.value)}
        />
        <div className="flex flex-wrap items-center gap-2">
          {/* biome-ignore lint/a11y/useMediaCaption: 가사 없는 배경 음악 */}
          <audio controls preload="none" src={track.audio_url} className="h-9 max-w-full" />
          <span className="text-xs text-muted-foreground">
            <Music className="mr-0.5 inline h-3 w-3" aria-hidden />
            {track.audio_mime.replace("audio/", "").toUpperCase()} · {formatBytes(track.audio_bytes)}
          </span>
          <Button size="sm" variant="ghost" onClick={() => audioInput.current?.click()} disabled={replace.isPending}>
            음원 바꾸기
          </Button>
          <input
            ref={audioInput}
            type="file"
            accept={BGM_AUDIO_ACCEPT}
            className="hidden"
            aria-label={`${track.title} 음원 파일`}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) replace.mutate({ kind: "audio", file });
              e.target.value = "";
            }}
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <Button
          size="sm"
          variant="outline"
          disabled={!isDirty || !title.trim() || update.isPending}
          onClick={() => update.mutate({ title: title.trim(), description: description.trim() })}
        >
          저장
        </Button>
        <Button
          size="sm"
          variant="outline"
          aria-pressed={track.is_active}
          disabled={update.isPending}
          onClick={() => update.mutate({ is_active: !track.is_active })}
        >
          {track.is_active ? "숨기기" : "보이기"}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          aria-label={`${track.title} 위로`}
          disabled={!prev || swap.isPending}
          onClick={() => prev && swap.mutate(prev)}
        >
          <ArrowUp className="h-4 w-4" aria-hidden />
        </Button>
        <Button
          size="sm"
          variant="ghost"
          aria-label={`${track.title} 아래로`}
          disabled={!next || swap.isPending}
          onClick={() => next && swap.mutate(next)}
        >
          <ArrowDown className="h-4 w-4" aria-hidden />
        </Button>
        <Button
          size="sm"
          variant="ghost"
          aria-label={`${track.title} 지우기`}
          disabled={remove.isPending}
          onClick={() => {
            if (window.confirm(`'${track.title}' 배경음을 지울까요? 그림과 음원 파일도 함께 지워져요.`))
              remove.mutate();
          }}
        >
          <Trash2 className="h-4 w-4" aria-hidden />
        </Button>
      </div>
    </li>
  );
}
