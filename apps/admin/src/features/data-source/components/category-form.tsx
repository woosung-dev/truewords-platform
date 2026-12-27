// 카테고리 추가·수정 폼. 시트를 열 때마다 새로 마운트되어 initial 로 시작한다.
"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { UnsavedFooter, type useUnsavedClose } from "@/components/unsaved-footer";
import { dataSourceCategoryAPI } from "@/features/data-source/api";
import { getCategoryColors } from "@/features/data-source/category-colors";
import { categoriesQuery } from "@/features/data-source/hooks";
import type { DataSourceCategory } from "@/features/data-source/types";

const COLOR_OPTIONS = [
  { key: "indigo", label: "인디고" },
  { key: "violet", label: "바이올렛" },
  { key: "blue", label: "블루" },
  { key: "emerald", label: "에메랄드" },
  { key: "amber", label: "앰버" },
  { key: "rose", label: "로즈" },
  { key: "slate", label: "슬레이트" },
] as const;

/** 저장은 이 폼이, 닫기는 옆 창을 가진 부모가 맡는다. 부모가 저장 중인지 이 키로 센다. */
export const categorySaveKey = ["data-source-category-save"];

export interface CategoryFormValues {
  key: string;
  name: string;
  description: string;
  color: string;
  is_active: boolean;
}

export function CategoryForm({
  editing,
  initial,
  sortOrder,
  close,
  onDirtyChange,
  onClose,
}: {
  editing: DataSourceCategory | null;
  initial: CategoryFormValues;
  sortOrder: number;
  close: ReturnType<typeof useUnsavedClose>;
  onDirtyChange: (dirty: boolean) => void;
  /** 묻지 않고 닫는다 */
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState(initial);
  const formRef = useRef<HTMLFormElement>(null);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);

  const createMutation = useMutation({
    mutationKey: categorySaveKey,
    mutationFn: (data: CategoryFormValues) =>
      dataSourceCategoryAPI.create({
        key: data.key,
        name: data.name,
        description: data.description,
        color: data.color,
        sort_order: sortOrder,
        is_active: data.is_active,
        is_searchable: true, // 미구현 기능, 기본값 유지
      }),
    onSuccess: () => {
      toast.success("카테고리가 생성되었습니다");
      queryClient.invalidateQueries({ queryKey: categoriesQuery.queryKey });
      onClose();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const updateMutation = useMutation({
    mutationKey: categorySaveKey,
    mutationFn: ({ id, data }: { id: string; data: Partial<CategoryFormValues> }) =>
      dataSourceCategoryAPI.update(id, data),
    onSuccess: () => {
      toast.success("카테고리가 수정되었습니다");
      queryClient.invalidateQueries({ queryKey: categoriesQuery.queryKey });
      onClose();
    },
    onError: (err: Error) => toast.error(err.message),
  });

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (editing) {
      updateMutation.mutate({
        id: editing.id,
        data: {
          name: form.name,
          description: form.description,
          color: form.color,
          is_active: form.is_active,
        },
      });
    } else {
      createMutation.mutate(form);
    }
  }

  const isPending = createMutation.isPending || updateMutation.isPending;
  const saveLabel = editing ? "수정" : "생성";

  return (
    <form ref={formRef} onSubmit={handleSubmit} className="flex flex-col flex-1 overflow-y-auto">
      <div className="flex-1 px-6 py-6 space-y-6">
        {/* 이름 */}
        <div className="space-y-2">
          <Label htmlFor="cat-name">
            이름 <span className="text-destructive">*</span>
          </Label>
          <Input
            id="cat-name"
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            placeholder="예: 말씀선집"
            required
          />
        </div>

        {/* 설명 */}
        <div className="space-y-2">
          <Label htmlFor="cat-desc">설명</Label>
          <Input
            id="cat-desc"
            value={form.description}
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
            placeholder="예: 615권 텍스트 데이터"
          />
        </div>

        {/* 색상 */}
        <div className="space-y-3">
          <Label>색상</Label>
          <div className="flex flex-wrap items-center gap-2">
            {COLOR_OPTIONS.map((opt) => {
              const c = getCategoryColors(opt.key);
              const selected = form.color === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setForm((f) => ({ ...f, color: opt.key }))}
                  className={`w-8 h-8 rounded-full border-2 transition-all ${c.bg} ${
                    selected ? `${c.border} ring-2 ring-offset-2 ${c.activeRing}` : "border-transparent hover:scale-110"
                  }`}
                  title={opt.label}
                  aria-label={opt.label}
                  aria-pressed={selected}
                />
              );
            })}
          </div>
        </div>

        {/* 활성 상태 (수정 시에만) */}
        {editing && (
          <div className="flex items-center gap-3 py-1">
            <Checkbox
              id="cat-active"
              checked={form.is_active}
              onCheckedChange={(v) => setForm((f) => ({ ...f, is_active: !!v }))}
            />
            <Label htmlFor="cat-active" className="text-sm font-normal cursor-pointer">
              활성 상태
            </Label>
          </div>
        )}
      </div>

      {/* 하단 버튼 — 고정 */}
      <div className="px-6 py-4 border-t bg-background flex gap-2">
        {close.asking ? (
          <UnsavedFooter
            onKeep={close.keep}
            onDiscard={onClose}
            onSave={() => formRef.current?.requestSubmit()}
            saveLabel={saveLabel}
          />
        ) : (
          <>
            <Button type="submit" disabled={isPending} className="flex-1">
              {isPending ? "저장 중..." : saveLabel}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={isPending}
              onClick={close.requestClose}
              className="flex-1"
            >
              취소
            </Button>
          </>
        )}
      </div>
    </form>
  );
}
