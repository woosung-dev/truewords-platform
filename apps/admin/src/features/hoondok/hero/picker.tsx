import { Dialog } from "@base-ui/react/dialog";
import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { HeroBatch, HeroImage, HeroPeriod } from "@truewords/api-client-ts/types";
import { Check, Images, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { UnsavedFooter, useUnsavedClose } from "@/components/unsaved-footer";
import { cn } from "@/lib/utils";
import { isNotFound, mutationErrorMessage } from "../api-errors";
import { calendarKey, heroAPI, libraryKey, previewUrl, setsKey, slotNames, uploadKey } from "./api";
import { ImageLibrary } from "./image-library";
import { assignment, changesFor, type Draft, previewImage, type Slot, sceneSets, slots } from "./schedule";

interface Props {
  day: string;
  periods: HeroPeriod[];
  initial: Slot | "set";
  scope: HeroBatch["scope"];
  label: string;
  images: HeroImage[];
  onClose: (saved: number) => void;
}

export function HeroPicker({ day, periods, initial, scope, label, images, onClose }: Props) {
  const client = useQueryClient();
  const [mode, setMode] = useState(initial);
  const [chosenId, setChosenId] = useState<string>();
  const [draft, setDraft] = useState<Draft>({});
  const [filter, filterBy] = useState("");
  const [search, setSearch] = useState("");
  const savedSets = useQuery({ queryKey: setsKey, queryFn: heroAPI.sets.list });
  const uploading = useIsMutating({ mutationKey: uploadKey }) > 0;
  const changes = changesFor(periods, scope, draft);
  const period = periods.find((p) => p.slot === mode);
  const choice = period && previewImage(period, scope, draft);
  const sets = sceneSets(images, savedSets.data);
  const matchingSets = sets.filter((group) =>
    periods.every((p) => previewImage(p, scope, draft) === group.images[p.slot]),
  );
  const activeSet = matchingSets.find((group) => group.id === chosenId) ?? matchingSets[0];
  const categories = Array.from(new Set(sets.map((i) => i.category)));
  const matches = (item: { category: string; title: string }) =>
    (!filter || item.category === filter) && item.title.includes(search.trim());

  const sceneResults = sets.filter(matches);

  function choose(key: string | null) {
    if (mode !== "set") setDraft((old) => ({ ...old, [mode]: key }));
  }
  const save = useMutation({
    mutationFn: heroAPI.assign,
    onSuccess: async (_, payload) => {
      await client.invalidateQueries({ queryKey: calendarKey });
      onClose(payload.changes.length);
    },
    onError: async (err) => {
      if (isNotFound(err)) await client.invalidateQueries({ queryKey: libraryKey });
    },
  });
  const busy = uploading || save.isPending;
  const selected = images.find((i) => i.key === choice);
  function switchMode(next: Props["initial"]) {
    if (mode === next) return;
    if (next === "set" || mode === "set") filterBy("");
    setMode(next);

    setSearch("");
  }
  const { asking, requestClose, keep } = useUnsavedClose({
    dirty: changes.length > 0,
    busy,
    onClose: () => onClose(0),
  });

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) requestClose();
      }}
    >
      <DialogContent className="h-[min(94dvh,56rem)] max-w-3xl overflow-hidden max-sm:w-[calc(100%-1rem)] [@media(max-height:510px)]:block [@media(max-height:510px)]:overflow-y-auto">
        <div className="space-y-2 border-b p-3 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <Dialog.Title className="text-lg font-semibold">{label} 배경 편성</Dialog.Title>
            <Button variant="ghost" size="icon" aria-label="닫기" disabled={busy} onClick={requestClose}>
              <X />
            </Button>
          </div>
          <Dialog.Description className="text-sm text-muted-foreground">
            {scope === "week"
              ? "매년 해당 분기의 세 달에 반복합니다. 날짜별 지정은 유지됩니다."
              : "선택한 날짜에만 적용합니다."}
          </Dialog.Description>
          <div className="grid grid-cols-4 gap-2 pt-1">
            {periods.map((p) => {
              const changed = changes.some((change) => change.slot === p.slot);
              return (
                <button
                  type="button"
                  key={p.slot}
                  disabled={busy}
                  aria-pressed={mode === p.slot}
                  aria-label={`${slotNames[p.slot]} 그림 선택${changed ? " 변경됨" : ""}`}
                  onClick={() => switchMode(p.slot)}
                  className={cn(
                    "relative overflow-hidden rounded-lg border bg-card text-sm hover:border-primary",
                    mode === p.slot && "ring-2 ring-primary ring-offset-1",
                  )}
                >
                  {/* biome-ignore lint/performance/noImgElement: 관리자 전용 편성 미리보기 */}
                  <img
                    src={previewUrl(previewImage(p, scope, draft))}
                    alt=""
                    className="aspect-[1.7] w-full object-cover sm:aspect-[2.3]"
                  />
                  <span className={cn("block py-1", mode === p.slot && "bg-primary text-primary-foreground")}>
                    {slotNames[p.slot]}
                  </span>
                  {changed && (
                    <Check className="absolute right-1 top-1 size-5 rounded-full bg-primary p-1 text-primary-foreground" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
        <div key={mode} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {mode === "set" ? (
              <p className="text-sm">장면을 고르면 네 장이 채워집니다. 한 장만 바꾸려면 위의 시간대를 누르세요.</p>
            ) : (
              <>
                <strong className="text-sm">{slotNames[mode]} 그림 선택</strong>
                <Button variant="outline" disabled={busy} onClick={() => switchMode("set")}>
                  <Images />
                  하루 세트 보기
                </Button>
              </>
            )}
          </div>
          {mode === "set" ? (
            <>
              {savedSets.isError && (
                <p role="alert">
                  저장한 세트를 불러오지 못했습니다.{" "}
                  <Button variant="outline" onClick={() => savedSets.refetch()}>
                    다시 시도
                  </Button>
                </p>
              )}
              {savedSets.isLoading && <p role="status">저장한 세트를 불러오는 중…</p>}
              <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-2">
                <NativeSelect aria-label="분류 필터" value={filter} onChange={(e) => filterBy(e.target.value)}>
                  <option value="">모든 분류</option>
                  {categories.map((c) => (
                    <option value={c} key={c}>
                      {c}
                    </option>
                  ))}
                </NativeSelect>
                <Input
                  aria-label="그림 검색"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="세트 이름으로 검색"
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {sceneResults.map((group) => {
                  const active = activeSet === group;
                  return (
                    <button
                      type="button"
                      key={group.id}
                      aria-pressed={active}
                      disabled={busy}
                      className={cn(
                        "overflow-hidden rounded-lg border text-left text-sm hover:border-primary",
                        active && "ring-2 ring-primary",
                      )}
                      onClick={() => {
                        setChosenId(group.id);
                        setDraft(group.images);
                      }}
                    >
                      <span className="grid grid-cols-4 gap-px">
                        {slots.map((slot) => {
                          const key = group.images[slot];

                          return (
                            key && (
                              // biome-ignore lint/performance/noImgElement: 같은 장면을 시간 순서대로 비교한다
                              <img
                                key={slot}
                                alt=""
                                loading="lazy"
                                className="aspect-square w-full object-cover"
                                src={previewUrl(key)}
                              />
                            )
                          );
                        })}
                      </span>
                      <span className="flex items-center gap-2 p-2">
                        <span className="text-xs text-muted-foreground">{group.category}</span>
                        <span className="truncate font-medium">{group.title}</span>
                        {active && <Check className="ml-auto size-4" />}
                      </span>
                    </button>
                  );
                })}
              </div>
              {!sceneResults.length && !savedSets.isLoading && <p>일치하는 세트가 없습니다.</p>}
            </>
          ) : (
            <ImageLibrary images={images} choice={choice} onSelect={choose} disabled={busy} />
          )}
        </div>
        <div className="space-y-2 border-t p-3 sm:p-4">
          <div className="flex items-center justify-between gap-2 text-sm" aria-live="polite">
            <span className="truncate">
              {period
                ? draft[period.slot] === null
                  ? scope === "date"
                    ? "주차 편성으로 복원"
                    : "기본 그림으로 복원"
                  : selected?.title
                : (activeSet?.title ?? "시간대별로 선택한 그림")}
            </span>
            {changes.length > 0 && <strong className="shrink-0">{changes.length}개 시간대 변경</strong>}
          </div>
          {save.isError && (
            <p role="alert">{mutationErrorMessage(save.error, "편성을 저장하지 못했습니다. 다시 시도해 주세요.")}</p>
          )}
          {asking ? (
            <UnsavedFooter
              onKeep={keep}
              onDiscard={() => onClose(0)}
              onSave={() => save.mutate({ day, scope, changes })}
              saveLabel="편성 저장"
            />
          ) : (
            <div className="flex flex-wrap justify-end gap-1 max-[360px]:[&_button]:px-1.5 sm:gap-2">
              {period && changes.some((c) => c.slot === period.slot) ? (
                <Button
                  className="mr-auto"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => setDraft((old) => ({ ...old, [period.slot]: undefined }))}
                >
                  {slotNames[period.slot]} 되돌리기
                </Button>
              ) : period && assignment(period, scope) ? (
                <Button className="mr-auto" variant="ghost" disabled={busy} onClick={() => choose(null)}>
                  지정 해제
                </Button>
              ) : !period && periods.some((p) => assignment(p, scope)) ? (
                <Button
                  className="mr-auto"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => setDraft({ dawn: null, day: null, dusk: null, night: null })}
                >
                  전체 지정 해제
                </Button>
              ) : null}
              <Button variant="outline" disabled={busy} onClick={requestClose}>
                취소
              </Button>
              <Button disabled={busy || !changes.length} onClick={() => save.mutate({ day, scope, changes })}>
                {save.isPending ? "저장 중…" : "편성 저장"}
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog.Root>
  );
}
