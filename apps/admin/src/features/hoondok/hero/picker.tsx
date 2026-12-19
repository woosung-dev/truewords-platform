import { Dialog } from "@base-ui/react/dialog";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { HeroAssignment, HeroImage, HeroPeriod } from "@truewords/api-client-ts/types";
import { Check, Upload, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { cn } from "@/lib/utils";
import { mutationErrorMessage } from "../api-errors";
import { calendarKey, heroAPI, libraryKey, previewUrl, slotNames } from "./api";

interface Props {
  day: string;
  period: HeroPeriod;
  scope: HeroAssignment["scope"];
  label: string;
  images: HeroImage[];
  onClose: (saved: boolean) => void;
}

export function HeroPicker({ day, period, scope, label, images, onClose }: Props) {
  const client = useQueryClient();
  const current = scope === "date" ? period.image : period.weekly_image;
  const canReset = scope === "date" ? period.source === "date" : period.weekly_override;
  const [choice, choose] = useState<string | null>(current);
  const [filter, filterBy] = useState("");
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const [category, setCategory] = useState("");
  const [title, setTitle] = useState("");
  const [error, setError] = useState("");
  const categories = Array.from(new Set(images.map((i) => i.category)));
  const results = images.filter((i) => (!filter || i.category === filter) && i.title.includes(search.trim()));
  const upload = useMutation({
    mutationFn: heroAPI.upload,
    onSuccess: (item) => {
      client.setQueryData<HeroImage[]>(libraryKey, (old) => [item, ...(old ?? [])]);
      choose(item.key);
      filterBy(item.category);
      setSearch("");
      setTitle("");
      setAdding(false);
    },
  });
  const save = useMutation({
    mutationFn: heroAPI.assign,
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: calendarKey });
      onClose(true);
    },
  });
  const busy = upload.isPending || save.isPending;
  const selected = images.find((i) => i.key === choice);
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose(false);
      }}
    >
      <DialogContent className="max-h-[90dvh] max-w-3xl overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-5 pt-5">
          <Dialog.Title className="text-lg font-semibold">
            {label} · {slotNames[period.slot]}
          </Dialog.Title>
          <Button variant="ghost" size="icon" aria-label="닫기" disabled={busy} onClick={() => onClose(false)}>
            <X />
          </Button>
        </div>
        <Dialog.Description className="px-5 text-sm text-muted-foreground">
          {scope === "week"
            ? "매년 해당 분기의 세 달에 반복합니다. 날짜별 지정은 유지됩니다."
            : "선택한 날짜에만 적용합니다."}
        </Dialog.Description>
        <div className="min-h-0 space-y-4 overflow-y-auto p-5">
          <div className="flex flex-wrap gap-2">
            <NativeSelect aria-label="분류 필터" value={filter} onChange={(e) => filterBy(e.target.value)}>
              <option value="">모든 분류</option>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </NativeSelect>
            <Input
              aria-label="그림 검색"
              className="min-w-36 flex-1"
              placeholder="이름으로 검색"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => {
                setAdding(!adding);
                setCategory(filter);
              }}
              aria-expanded={adding}
            >
              <Upload />
              이미지 업로드
            </Button>
          </div>
          {adding && (
            <form
              className="grid gap-3 rounded-lg border bg-muted/40 p-3 text-sm sm:grid-cols-2"
              onSubmit={(e) => {
                e.preventDefault();
                const data = new FormData(e.currentTarget);
                const file = data.get("file");
                if (!(file instanceof File) || file.size > 10 * 1024 * 1024 || !file.size) {
                  setError("10MB 이하의 그림 파일을 골라 주세요.");
                  return;
                }
                setError("");
                upload.mutate(data);
              }}
            >
              <label>
                분류
                <Input
                  list="categories"
                  required
                  name="category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  maxLength={32}
                  placeholder="직접 입력하거나 선택"
                />
              </label>
              <datalist id="categories">
                {categories.map((c) => (
                  <option value={c} key={c}>
                    {c}
                  </option>
                ))}
              </datalist>
              <label>
                그림 이름
                <Input name="title" required maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} />
              </label>
              <label className="sm:col-span-2">
                PNG, JPEG, WebP · 최대 10MB
                <Input
                  type="file"
                  name="file"
                  accept="image/png,image/webp,image/jpeg"
                  required
                  onChange={(e) => setTitle(e.target.files?.[0]?.name.replace(/\.[^.]+$/, "").slice(0, 80) ?? "")}
                />
              </label>
              <Button type="submit" disabled={busy || !title.trim() || !category.trim()}>
                {upload.isPending ? "올리는 중…" : "보관함에 추가"}
              </Button>
              {(error || upload.isError) && (
                <p role="alert">
                  {error || mutationErrorMessage(upload.error, "그림을 올릴 수 없습니다. 파일을 확인해 주세요.")}
                </p>
              )}
            </form>
          )}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {results.map((item) => (
              <button
                key={item.key}
                type="button"
                disabled={busy}
                aria-pressed={choice === item.key}
                className={cn(
                  "relative overflow-hidden rounded-lg border text-left text-sm hover:border-primary",
                  choice === item.key && "ring-2 ring-primary",
                )}
                onClick={() => choose(item.key)}
              >
                {/* biome-ignore lint/performance/noImgElement: 관리자 쿠키가 필요한 보관함 미리보기 */}
                <img loading="lazy" alt="" src={previewUrl(item.key)} className="aspect-[2/1] w-full object-cover" />
                {choice === item.key && (
                  <Check className="absolute right-2 top-2 rounded-full bg-primary p-1 text-primary-foreground" />
                )}
                <span className="block truncate px-2 py-1.5">{item.title}</span>
              </button>
            ))}
          </div>
          {!results.length && <p>일치하는 그림이 없습니다.</p>}
        </div>
        <div className="space-y-2 border-t p-4">
          <p className="truncate text-sm" aria-live="polite">
            {choice
              ? selected?.title
              : scope === "date"
                ? "날짜 지정을 해제하고 주차 편성을 따릅니다."
                : "기본 그림으로 되돌립니다."}
          </p>
          {save.isError && (
            <p role="alert">{mutationErrorMessage(save.error, "편성을 저장하지 못했습니다. 다시 시도해 주세요.")}</p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            {canReset && (
              <Button className="mr-auto" variant="ghost" disabled={busy} onClick={() => choose(null)}>
                지정 해제
              </Button>
            )}
            <Button variant="outline" disabled={busy} onClick={() => onClose(false)}>
              취소
            </Button>
            <Button
              disabled={busy || choice === current}
              onClick={() => save.mutate({ day, scope, image: choice, slot: period.slot })}
            >
              {save.isPending ? "저장 중…" : "편성 저장"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog.Root>
  );
}
