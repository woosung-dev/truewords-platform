import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { HeroImage, HeroPromptView, HeroSetInput } from "@truewords/api-client-ts/types";
import { ImagePlus, Plus } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { cn } from "@/lib/utils";
import { mutationErrorMessage } from "../api-errors";
import { heroAPI, previewUrl, promptsKey, setsKey, slotNames, uploadKey } from "./api";
import { ImageLibrary } from "./image-library";
import { PromptEditor } from "./prompt-panel";
import { type Slot, sceneSets, slots } from "./schedule";
import { LoadError, StudioDialog } from "./studio-ui";

export type SetDraft = { id?: string; data: HeroSetInput };
export const blankSet: HeroSetInput = {
  title: "",
  category: "",
  prompt_id: null,
  dawn: "",
  day: "",
  dusk: "",
  night: "",
};

export function SetEditor({
  initial,
  images,
  close,
}: {
  initial: SetDraft;
  images: HeroImage[];
  close: (saved?: boolean) => void;
}) {
  const client = useQueryClient();
  const prompts = useQuery({ queryKey: promptsKey, queryFn: heroAPI.prompts.list });
  const [data, update] = useState(initial.data);
  const activeSlot = useRef<HTMLButtonElement>(null);
  const [slot, selectSlot] = useState<Slot>("dawn");
  const library = new Map(images.map((i) => [i.key, i.title]));
  const count = slots.filter((s) => library.has(data[s])).length;
  const uploading = useIsMutating({ mutationKey: uploadKey }) > 0;
  const save = useMutation({
    mutationFn: heroAPI.sets.save,
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: setsKey });
      close(true);
    },
  });
  const busy = uploading || save.isPending;
  const ready = Boolean(count === 4 && data.title.trim() && data.category.trim());
  return (
    <StudioDialog
      title={initial.id ? "이미지 세트 편집" : "새 이미지 세트"}
      description="시간대를 고른 뒤 보관함에서 선택하거나 그림을 올리세요. 저장한 세트는 달력에서 편성할 수 있습니다."
      busy={busy}
      dirty={JSON.stringify(initial.data) !== JSON.stringify(data)}
      onClose={() => close()}
      save={{
        label: "세트 저장",
        ready,
        pending: save.isPending,
        run: () => save.mutate({ id: initial.id, data }),
      }}
      status={
        <>
          <span className="mr-auto text-sm tabular-nums" role="status">
            {count} / 4장
            {!data.title.trim() ? " · 세트 이름을 적어 주세요." : !data.category.trim() && " · 분류를 적어 주세요."}
          </span>
          {save.isError && (
            <p role="alert" className="w-full text-sm">
              {mutationErrorMessage(save.error, "세트를 저장하지 못했습니다. 다시 시도해 주세요.")}
            </p>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 text-sm font-medium sm:grid-cols-[1.5fr_1fr_1.25fr]">
          <label>
            세트 이름
            <Input
              className="mt-1"
              maxLength={80}
              value={data.title}
              placeholder="예) 숲길의 하루"
              onChange={(e) => update({ ...data, title: e.target.value })}
            />
          </label>
          <label>
            분류
            <Input
              className="mt-1"
              list="set-categories"
              maxLength={32}
              value={data.category}
              placeholder="예) 봄 풍경"
              onChange={(e) => update({ ...data, category: e.target.value })}
            />
          </label>
          <datalist id="set-categories">
            {[...new Set(images.map((i) => i.category))].map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
          <div className="min-w-0 space-y-1">
            <span>제작 프롬프트</span>
            <NativeSelect
              aria-label="제작 프롬프트"
              disabled={!prompts.data}
              value={data.prompt_id ?? ""}
              onChange={(e) => update({ ...data, prompt_id: e.target.value || null })}
            >
              <option value="">연결 안 함</option>
              {prompts.data?.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </NativeSelect>
          </div>
        </div>
        {prompts.isError && <LoadError retry={() => prompts.refetch()} />}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
          {slots.map((s) => (
            <button
              key={s}
              type="button"
              disabled={busy}
              ref={slot === s ? activeSlot : undefined}
              aria-label={`${slotNames[s]} 이미지 선택`}
              aria-pressed={slot === s}
              className={cn(
                "min-w-0 overflow-hidden rounded-lg border text-left hover:border-primary",
                slot === s && "ring-2 ring-primary ring-offset-1",
              )}
              onClick={() => selectSlot(s)}
            >
              {data[s] ? (
                // biome-ignore lint/performance/noImgElement: 관리자 전용 미리보기
                <img src={previewUrl(data[s])} alt="" className="aspect-[2] w-full object-cover" />
              ) : (
                <span className="flex aspect-[2] items-center justify-center gap-1 bg-muted text-xs text-muted-foreground">
                  <ImagePlus className="size-4" />
                  그림 추가
                </span>
              )}
              <span
                className={cn(
                  "flex items-center gap-1.5 p-2 text-sm",
                  slot === s && "bg-primary text-primary-foreground",
                )}
              >
                <strong className="shrink-0">{slotNames[s]}</strong>
                <span className="truncate text-xs">{library.get(data[s])}</span>
              </span>
            </button>
          ))}
        </div>
        <h3 className="border-t pt-4 font-semibold">{slotNames[slot]} 그림 선택</h3>
        <ImageLibrary
          key={slot}
          images={images}
          disabled={busy}
          choice={data[slot]}
          defaultCategory={data.category}
          onSelect={(key) => {
            update((old) => ({ ...old, [slot]: key }));
            requestAnimationFrame(() => activeSlot.current?.scrollIntoView({ block: "nearest" }));
          }}
        />
      </div>
    </StudioDialog>
  );
}

export function SetPanel({
  images,
  viewer,
  edit,
}: {
  images: HeroImage[];
  viewer: boolean;
  edit: (draft: SetDraft) => void;
}) {
  const client = useQueryClient();
  const sets = useQuery({ queryKey: setsKey, queryFn: heroAPI.sets.list });
  const prompts = useQuery({ queryKey: promptsKey, queryFn: heroAPI.prompts.list });
  const [linked, showLinked] = useState<HeroPromptView>();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [message, notify] = useState("");
  const groups = sceneSets(images, sets.data);
  const categories = [...new Set(groups.map((group) => group.category))];
  const results = groups.filter(
    (group) => (!filter || group.category === filter) && group.title.includes(search.trim()),
  );
  const remove = useMutation({
    mutationFn: heroAPI.sets.remove,
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: setsKey });
      setFilter("");
      notify("세트를 삭제했습니다. 보관함과 달력은 그대로 유지됩니다.");
    },
  });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">이미지 세트 관리</h2>
          <p className="text-sm text-muted-foreground">
            세트를 수정하거나 삭제해도 기존 편성은 유지됩니다. 기본 세트는 복제해서 사용하세요.
          </p>
        </div>
        {!viewer && (
          <Button onClick={() => edit({ data: blankSet })}>
            <Plus />새 세트 만들기
          </Button>
        )}
      </div>
      <div className="grid max-w-lg grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-2">
        <NativeSelect aria-label="세트 분류" value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="">모든 분류</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </NativeSelect>
        <Input
          placeholder="세트 이름으로 검색"
          aria-label="세트 검색"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      {sets.isLoading && <p role="status">세트를 불러오는 중…</p>}
      {sets.isError && <LoadError retry={() => sets.refetch()} />}
      {prompts.isError && <LoadError retry={() => prompts.refetch()} />}
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
      {remove.isError && <p role="alert">{mutationErrorMessage(remove.error, "세트를 삭제하지 못했습니다.")}</p>}
      {!results.length && sets.isSuccess && <p>일치하는 세트가 없습니다.</p>}
      <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
        {results.map((group) => {
          const saved = sets.data?.find((s) => s.id === group.id);
          const prompt = prompts.data?.find((p) => p.id === saved?.prompt_id);
          const { title, category, images: keys } = group;
          const data: HeroSetInput = {
            title,
            category,
            prompt_id: saved?.prompt_id ?? null,
            dawn: keys.dawn ?? "",
            day: keys.day ?? "",
            dusk: keys.dusk ?? "",
            night: keys.night ?? "",
          };
          return (
            <article key={group.id} className="min-w-0 overflow-hidden rounded-xl border bg-card">
              <div className="grid grid-cols-4 gap-px">
                {slots.map((slot) => (
                  <div key={slot} className="relative">
                    {/* biome-ignore lint/performance/noImgElement: 세트의 네 시간대를 순서대로 비교한다 */}
                    <img
                      src={previewUrl(data[slot])}
                      loading="lazy"
                      alt=""
                      className="aspect-square w-full object-cover"
                    />
                    <span className="absolute inset-x-0 bottom-0 bg-linear-to-t from-black/70 to-transparent px-2 pt-5 pb-1.5 text-xs font-medium text-white">
                      {slotNames[slot]}
                    </span>
                  </div>
                ))}
              </div>
              <div className="space-y-2 p-3">
                <div className="flex items-start justify-between gap-3">
                  <h3 className="break-all font-semibold">{title}</h3>
                  <span className="max-w-[45%] break-all text-sm text-muted-foreground">
                    {!saved && "기본 · "}
                    {category}
                  </span>
                </div>
                {prompt && (
                  <button
                    type="button"
                    onClick={() => showLinked(prompt)}
                    className="block max-w-full truncate text-sm text-muted-foreground underline underline-offset-4 max-md:min-h-11"
                  >
                    제작 프롬프트 · {prompt.title}
                  </button>
                )}
                {!viewer && (
                  <div className="flex flex-wrap gap-2">
                    {saved && (
                      <Button variant="outline" onClick={() => edit({ id: saved.id, data })}>
                        편집
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      onClick={() => edit({ data: { ...data, title: `${title.slice(0, 73)} 복사본` } })}
                    >
                      복제
                    </Button>
                    {saved && (
                      <Button
                        className="ml-auto"
                        variant="ghost"
                        disabled={remove.isPending}
                        onClick={() => {
                          if (
                            window.confirm(
                              `‘${title}’ 세트를 삭제할까요? 보관함의 원본과 저장된 편성은 그대로 유지됩니다.`,
                            )
                          )
                            remove.mutate(saved.id);
                        }}
                      >
                        삭제
                      </Button>
                    )}
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>
      {linked && <PromptEditor initial={{ id: linked.id, data: linked }} viewer close={() => showLinked(undefined)} />}
    </div>
  );
}
