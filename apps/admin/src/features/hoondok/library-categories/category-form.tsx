"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { useLeaveGuard } from "@/components/leave-guard";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { isNotFound } from "@/features/hoondok/api-errors";
import {
  isConflict,
  LIBRARY_CATEGORY_NAME_MAX,
  type LibraryCategoryAdminItem,
  type LibraryCategoryUpdate,
  type LibrarySeriesOption,
  libraryCategoriesAPI,
  libraryCategoryErrorMessage,
  toggleSeriesKey,
} from "@/features/hoondok/library-categories-api";

export const LIBRARY_CATEGORIES_KEY = ["hoondok", "library-categories"];
/** 목록이 저장 중인지 이 키로 센다. */
export const librarySaveKey = ["library-category-save"];

type CategoryFormProps = {
  /** 없으면 새 분류를 만든다. */
  item?: LibraryCategoryAdminItem;
  options: LibrarySeriesOption[];
  /** 시리즈 키 → 그 시리즈가 지금 들어 있는 다른 분류 이름. */
  ownerOf: Map<string, string>;
  /** 폼을 닫는다. `gone` = 고치던 분류가 이미 지워져 목록에서 사라진다. */
  onDone: (gone?: boolean) => void;
};

/** 분류 만들기·바꾸기 (API-HD-149·150). 이름·보이기·넣을 책을 한 번에 저장한다. */
export function CategoryForm({ item, options, ownerOf, onDone }: CategoryFormProps) {
  const queryClient = useQueryClient();
  const formId = useId();
  const [name, setName] = useState(item?.name ?? "");
  const [visible, setVisible] = useState(item?.is_visible ?? true);
  const [seriesKeys, setSeriesKeys] = useState<string[]>(item?.series_keys ?? []);
  const nameInput = useRef<HTMLInputElement>(null);
  const { requestLeave } = useLeaveGuard({
    dirty:
      name.trim() !== (item?.name ?? "") ||
      visible !== (item?.is_visible ?? true) ||
      seriesKeys.join("\n") !== (item?.series_keys ?? []).join("\n"),
  });

  // 폼이 열리면 이름 입력으로 포커스를 옮긴다(여는 버튼은 폼이 열리며 사라진다)
  useEffect(() => {
    nameInput.current?.focus();
  }, []);

  const refresh = () => queryClient.invalidateQueries({ queryKey: LIBRARY_CATEGORIES_KEY });

  const save = useMutation({
    mutationKey: librarySaveKey,
    mutationFn: async () => {
      const value = name.trim();
      if (!item) {
        await libraryCategoriesAPI.create({ name: value, is_visible: visible, series_keys: seriesKeys });
        return;
      }
      // 바뀐 필드만 보낸다(감사 기록과 동시 편집 충돌을 줄인다)
      const patch: LibraryCategoryUpdate = {};
      if (value !== item.name) patch.name = value;
      if (visible !== item.is_visible) patch.is_visible = visible;
      if (seriesKeys.join("\n") !== item.series_keys.join("\n")) patch.series_keys = seriesKeys;
      if (Object.keys(patch).length > 0) await libraryCategoriesAPI.update(item.id, patch);
    },
    onSuccess: () => {
      toast.success(item ? "분류를 저장했습니다" : "분류를 만들었습니다");
      refresh();
      onDone();
    },
    onError: (err: Error) => {
      // 이미 지워짐(404)이면 행과 함께 폼이 사라지므로 폼 밖(토스트)에서 알리고 닫는다
      if (isNotFound(err)) {
        toast.error(libraryCategoryErrorMessage(err, "저장하지 못했습니다"));
        refresh();
        onDone(true);
        return;
      }
      // 이름 중복·동시 편집(409)이면 목록을 새로 받아 최신 상태를 보인다. 입력 내용은 남겨 두고 이름 칸으로 돌아간다.
      if (isConflict(err)) refresh();
      nameInput.current?.focus();
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    // 저장 중 Enter 를 한 번 더 눌러도 요청을 다시 보내지 않는다
    if (save.isPending || !name.trim()) return;
    save.mutate();
  }

  const nameId = `${formId}-name`;
  const visibleId = `${formId}-visible`;

  return (
    <form onSubmit={submit} aria-label={item ? `${item.name} 분류 바꾸기` : "새 분류 만들기"} className="space-y-4">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <div className="space-y-1.5">
          <Label htmlFor={nameId}>이름</Label>
          <Input
            ref={nameInput}
            id={nameId}
            value={name}
            required
            // disabled 면 Enter 로 제출한 순간 포커스가 빠진다. 저장 중에는 읽기 전용으로만 둔다.
            readOnly={save.isPending}
            maxLength={LIBRARY_CATEGORY_NAME_MAX}
            placeholder="예: 경전, 말씀선집"
            onChange={(e) => setName(e.target.value)}
            className="w-56"
          />
        </div>
        <div className="flex min-h-11 items-center gap-2.5">
          <Checkbox
            id={visibleId}
            disabled={save.isPending}
            checked={visible}
            onCheckedChange={(checked) => setVisible(checked === true)}
          />
          <Label htmlFor={visibleId} className="cursor-pointer font-normal">
            사용자 서고에 보이기
          </Label>
        </div>
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">
          넣을 책{" "}
          <span className="font-normal text-muted-foreground">{seriesKeys.length}권 · 고른 순서대로 보여요</span>
        </legend>
        {options.length === 0 ? (
          <p className="text-sm text-muted-foreground">넣을 수 있는 책이 없어요.</p>
        ) : (
          <ul className="grid gap-x-6 sm:grid-cols-2 lg:grid-cols-3">
            {options.map((option) => {
              const id = `${formId}-series-${option.series_key}`;
              const owner = ownerOf.get(option.series_key);
              const checked = seriesKeys.includes(option.series_key);
              return (
                <li key={option.series_key} className="flex min-h-11 items-center gap-2.5">
                  <Checkbox
                    id={id}
                    disabled={save.isPending}
                    checked={checked}
                    onCheckedChange={(next) =>
                      setSeriesKeys((keys) => toggleSeriesKey(keys, option.series_key, next === true))
                    }
                  />
                  <Label htmlFor={id} className="cursor-pointer flex-col items-start gap-0.5 font-normal leading-snug">
                    <span>{option.title}</span>
                    {owner && (
                      <span className="text-xs text-muted-foreground">
                        {checked ? `저장하면 '${owner}'에서 옮겨져요` : `지금 '${owner}'에 있어요`}
                      </span>
                    )}
                  </Label>
                </li>
              );
            })}
          </ul>
        )}
      </fieldset>

      {save.isError && (
        <p role="alert" className="text-sm text-destructive">
          {libraryCategoryErrorMessage(save.error, "저장하지 못했습니다. 입력 내용을 유지했으니 다시 시도해 주세요.")}
        </p>
      )}

      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={save.isPending}
          onClick={() => requestLeave(() => onDone())}
        >
          취소
        </Button>
        <Button type="submit" size="sm" disabled={save.isPending || !name.trim()}>
          {save.isPending ? "저장하는 중…" : item ? "저장" : "만들기"}
        </Button>
      </div>
    </form>
  );
}
