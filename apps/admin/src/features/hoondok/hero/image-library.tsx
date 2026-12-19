import { Dialog } from "@base-ui/react/dialog";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { HeroImage } from "@truewords/api-client-ts/types";
import { Check, Upload } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { cn } from "@/lib/utils";
import { mutationErrorMessage } from "../api-errors";
import { heroAPI, libraryKey, previewUrl, uploadKey } from "./api";

type Props = {
  images: HeroImage[];
  choice?: string;
  onSelect?: (key: string) => void;
  disabled?: boolean;
  canUpload?: boolean;
  defaultCategory?: string;
};

export function ImageLibrary({
  images,
  choice,
  onSelect,
  disabled = false,
  canUpload = true,
  defaultCategory = "",
}: Props) {
  const client = useQueryClient();
  const [detail, setDetail] = useState<HeroImage>();
  const [filter, filterBy] = useState("");
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const [category, setCategory] = useState("");
  const [title, setTitle] = useState("");
  const [error, setError] = useState("");

  const categories = Array.from(new Set(images.map((i) => i.category)));
  const results = images.filter((item) => (!filter || item.category === filter) && item.title.includes(search.trim()));
  const upload = useMutation({
    mutationFn: heroAPI.upload,
    mutationKey: uploadKey,
    onSuccess: (item) => {
      client.setQueryData<HeroImage[]>(libraryKey, (old) => [item, ...(old ?? []).filter((i) => i.key !== item.key)]);
      onSelect?.(item.key);
      filterBy(item.category);
      setSearch("");
      setTitle("");
      setAdding(false);
    },
  });

  const busy = disabled || upload.isPending;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] items-center gap-2 sm:flex">
        <div className="min-w-0 sm:w-40">
          <NativeSelect aria-label="분류 필터" value={filter} onChange={(e) => filterBy(e.target.value)}>
            <option value="">모든 분류</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </NativeSelect>
        </div>
        <Input
          aria-label="그림 검색"
          className="min-w-0 sm:flex-1"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="이름으로 검색"
        />
        {canUpload && (
          <Button
            className="col-span-2"
            variant="outline"
            disabled={busy}
            onClick={() => {
              setAdding(!adding);
              setCategory(filter || defaultCategory);
              setTitle("");
              setError("");
              upload.reset();
            }}
            aria-expanded={adding}
          >
            <Upload />
            이미지 업로드
          </Button>
        )}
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

      {upload.isSuccess && !adding && (
        <p className="text-sm" role="status">
          {upload.data.title} 그림을 보관함에 추가했습니다.
        </p>
      )}
      <div className={cn("grid grid-cols-2 gap-3 sm:grid-cols-3", !onSelect && "lg:grid-cols-4 xl:grid-cols-5")}>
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
            onClick={() => (onSelect ? onSelect(item.key) : setDetail(item))}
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
      {detail && (
        <Dialog.Root
          open
          onOpenChange={(open) => {
            if (!open) setDetail(undefined);
          }}
        >
          <DialogContent className="max-w-3xl p-4">
            <Dialog.Title className="font-semibold">{detail.title}</Dialog.Title>
            <Dialog.Description className="text-sm text-muted-foreground">{detail.category}</Dialog.Description>
            {/* biome-ignore lint/performance/noImgElement: 관리자 전용 이미지 */}
            <img
              src={previewUrl(detail.key)}
              alt={detail.title}
              className="my-3 max-h-[65dvh] rounded-lg object-contain"
            />
            <Button variant="outline" onClick={() => setDetail(undefined)}>
              닫기
            </Button>
          </DialogContent>
        </Dialog.Root>
      )}
    </div>
  );
}
