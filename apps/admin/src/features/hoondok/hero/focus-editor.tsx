import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { HeroBatch, HeroImage, HeroPeriod } from "@truewords/api-client-ts/types";
import Image from "next/image";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { mutationErrorMessage } from "../api-errors";
import { calendarKey, heroAPI, libraryKey, previewUrl, slotNames } from "./api";
import { type Slot, slots } from "./schedule";
import { StudioDialog } from "./studio-ui";

// 사용자 웹 home.css 의 넓은 화면 배경 크기(높이 / 폭). 그쪽을 바꾸면 여기도 맞춘다.
const PC = 460 / 1440;
const LAPTOP = 312 / 1536;
const MOBILE = 191 / 375;
// API 의 DEFAULT_FOCUS 와 같은 값
const DEFAULT_Y = 78;
/** 모바일은 그림 대부분이 보여 자리를 따로 정하지 않는다(home.css 고정값) */
const MOBILE_Y = 55;

function Preview({ label, src, ratio, y }: { label: string; src: string; ratio: number; y: number }) {
  return (
    <figure className="space-y-1">
      <figcaption className="text-sm font-medium">{label}</figcaption>
      <div className="relative overflow-hidden rounded-lg bg-muted" style={{ aspectRatio: 1 / ratio }}>
        <Image unoptimized fill alt="" src={src} className="object-cover" style={{ objectPosition: `50% ${y}%` }} />
        <div className="absolute inset-0 bg-linear-to-r from-black/60 to-transparent to-65%" />
        <p className="absolute left-[7%] top-[10%] text-xs font-bold leading-snug text-white">
          하늘부모님의 사랑이
          <br />
          오늘 만나는 사람에게 닿기를.
        </p>
      </div>
    </figure>
  );
}

/** 그림마다 PC 홈에서 보일 위아래 자리를 정한다. 편성이 아니라 그림에 저장하므로 그 그림을 쓰는 모든 날에 적용된다. */
export function FocusEditor({
  periods,
  scope,
  images,
  initial,
  close,
}: {
  periods: HeroPeriod[];
  scope: HeroBatch["scope"];
  images: HeroImage[];
  initial: Slot;
  close: (saved?: boolean) => void;
}) {
  const client = useQueryClient();
  const library = new Map(images.map((image) => [image.key, image]));
  const keys = Object.fromEntries(periods.map((p) => [p.slot, scope === "week" ? p.weekly_image : p.image])) as Record<
    Slot,
    string
  >;
  const saved = (key: string) => library.get(key)?.focus ?? DEFAULT_Y;
  const unique = [...new Set(Object.values(keys))];
  const [slot, selectSlot] = useState(initial);
  const [draft, setDraft] = useState<Record<string, number>>({});
  const [together, setTogether] = useState(() => new Set(unique.map(saved)).size === 1);
  const [imageRatio, setImageRatio] = useState(2 / 3);
  const key = keys[slot];
  const y = draft[key] ?? saved(key);
  const changes = unique
    .map((image) => ({ image, y: draft[image] ?? saved(image) }))
    .filter((change) => change.y !== saved(change.image));
  const save = useMutation({
    mutationFn: heroAPI.focus,
    onSuccess: async () => {
      await Promise.all([libraryKey, calendarKey].map((queryKey) => client.invalidateQueries({ queryKey })));
      close(true);
    },
  });

  function move(next: number, all = together) {
    setDraft((old) => ({ ...old, ...Object.fromEntries((all ? unique : [key]).map((image) => [image, next])) }));
  }
  const frame = (ratio: number) => {
    const height = Math.min(1, ratio / imageRatio);
    return { height: `${height * 100}%`, top: `${y * (1 - height)}%` };
  };
  const src = previewUrl(key);

  return (
    <StudioDialog
      title="PC에서 보일 위치"
      description="밝은 틀을 위아래로 끌어 정하세요. 이 그림이 편성된 모든 날에 적용됩니다."
      busy={save.isPending}
      dirty={changes.length > 0}
      onClose={() => close()}
      save={{
        label: "위치 저장",
        ready: changes.length > 0,
        pending: save.isPending,
        run: () => save.mutate(changes),
      }}
      status={
        <>
          <Button
            variant="ghost"
            className="mr-auto"
            disabled={save.isPending || y === DEFAULT_Y}
            onClick={() => move(DEFAULT_Y)}
          >
            기본 위치로
          </Button>
          {save.isError && (
            <p role="alert" className="text-sm">
              {mutationErrorMessage(save.error, "위치를 저장하지 못했습니다. 다시 시도해 주세요.")}
            </p>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <fieldset aria-label="위치를 정할 시간대" className="grid grid-cols-4 gap-1 rounded-lg bg-muted p-1">
            {slots.map((s) => (
              <Button
                key={s}
                variant={slot === s ? "outline" : "ghost"}
                aria-pressed={slot === s}
                onClick={() => selectSlot(s)}
              >
                {slotNames[s]}
              </Button>
            ))}
          </fieldset>
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={together}
              disabled={save.isPending}
              onChange={(e) => {
                setTogether(e.target.checked);
                if (e.target.checked) move(y, true);
              }}
            />
            네 시간대에 같은 위치 쓰기
          </label>
        </div>
        <div className="grid items-start gap-5 md:grid-cols-[1.25fr_1fr]">
          <div className="space-y-2">
            <p className="truncate text-sm font-medium">원본 그림 · {library.get(key)?.title ?? slotNames[slot]}</p>
            <div className="relative overflow-hidden rounded-lg bg-muted">
              <Image
                unoptimized
                alt=""
                src={src}
                width={1536}
                height={1024}
                className="h-auto w-full"
                onLoad={({ currentTarget: image }) => setImageRatio(image.naturalHeight / image.naturalWidth)}
              />
              {/* 그림 전체를 덮는 세로 슬라이더. 끌기·누르기·방향키를 브라우저가 맡는다 */}
              <input
                type="range"
                aria-label={`${slotNames[slot]} 그림에서 보일 위치`}
                aria-valuetext={`위에서 ${y}%`}
                aria-orientation="vertical"
                min={0}
                max={100}
                value={y}
                disabled={save.isPending}
                onChange={(e) => move(Number(e.target.value))}
                className="peer absolute inset-0 z-10 m-0 size-full cursor-ns-resize touch-none opacity-0 [writing-mode:vertical-lr]"
              />
              <div
                style={frame(PC)}
                className="absolute inset-x-0 border-[3px] border-white shadow-[0_0_0_999px_rgb(0_0_0/0.55)] peer-focus-visible:border-primary"
              />
              <div style={frame(LAPTOP)} className="absolute inset-x-0 border-y-2 border-dashed border-white" />
            </div>
            <p className="text-sm text-muted-foreground">
              실선은 보통 PC, 점선은 세로가 짧은 노트북에서 보이는 범위입니다. 큰 모니터에서는 조금 더 보입니다.
            </p>
          </div>
          <div className="space-y-3">
            <Preview label="보통 PC" src={src} ratio={PC} y={y} />
            <Preview label="세로가 짧은 노트북" src={src} ratio={LAPTOP} y={y} />
            <div className="w-3/5">
              <Preview label="모바일 (바뀌지 않음)" src={src} ratio={MOBILE} y={MOBILE_Y} />
            </div>
          </div>
        </div>
      </div>
    </StudioDialog>
  );
}
