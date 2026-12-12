"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp } from "lucide-react";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { isNotFound, loadErrorMessage, mutationErrorMessage } from "@/features/hoondok/api-errors";
import {
  CATEGORY_NAME_MAX,
  categoryMutationErrorMessage,
  type NoticeCategoryAdminItem,
  noticesAPI,
} from "@/features/hoondok/notices-api";

export const CATEGORIES_KEY = ["hoondok", "notice-categories"];
export const NOTICES_KEY = ["hoondok", "notices"];

/** 공지 분류 관리 (API-HD-080). 사용자 화면에는 게시 글이 있는 분류만 탭으로 나온다. */
export function CategoryPanel() {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<{ id: string; value: string } | null>(null);
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: CATEGORIES_KEY,
    queryFn: () => noticesAPI.categories(),
  });

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: CATEGORIES_KEY });
    queryClient.invalidateQueries({ queryKey: NOTICES_KEY });
  };

  const create = useMutation({
    mutationFn: (value: string) => noticesAPI.createCategory(value),
    onSuccess: () => {
      toast.success("분류를 추가했습니다");
      setName("");
      refresh();
    },
    onError: (err: Error) => toast.error(categoryMutationErrorMessage(err, "분류를 추가하지 못했습니다")),
  });

  const update = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: { name?: string; position?: number } }) =>
      noticesAPI.updateCategory(id, patch),
    onSuccess: () => {
      setEditing(null);
      refresh();
    },
    onError: (err: Error) => {
      toast.error(categoryMutationErrorMessage(err, "분류를 바꾸지 못했습니다"));
      if (isNotFound(err)) refresh();
    },
  });

  // 순서 바꾸기 = 두 분류의 자리를 맞바꾼다. 같은 숫자가 겹쳐 있어도 목록 순서대로 다시 매긴다.
  const move = useMutation({
    mutationFn: async ({ list, index, delta }: { list: NoticeCategoryAdminItem[]; index: number; delta: -1 | 1 }) => {
      const order = [...list];
      const [item] = order.splice(index, 1);
      order.splice(index + delta, 0, item);
      await Promise.all(
        order.map((c, i) => (c.position === i ? null : noticesAPI.updateCategory(c.id, { position: i }))),
      );
    },
    onSettled: refresh,
    onError: (err: Error) => toast.error(mutationErrorMessage(err, "순서를 바꾸지 못했습니다")),
  });

  const remove = useMutation({
    mutationFn: (id: string) => noticesAPI.deleteCategory(id),
    onSuccess: () => {
      toast.success("분류를 지웠습니다");
      refresh();
    },
    onError: (err: Error) => {
      toast.error(mutationErrorMessage(err, "분류를 지우지 못했습니다"));
      if (isNotFound(err)) refresh();
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const value = name.trim();
    if (value) create.mutate(value);
  }

  function confirmDelete(cat: NoticeCategoryAdminItem) {
    if (window.confirm(`'${cat.name}' 분류를 지울까요?\n글은 지워지지 않고 분류 없음으로 남아요.`)) {
      remove.mutate(cat.id);
    }
  }

  const items = data?.items ?? [];
  const busy = create.isPending || update.isPending || move.isPending || remove.isPending;

  return (
    <section aria-labelledby="notice-category-heading" className="min-w-0 rounded-lg border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
        <h2 id="notice-category-heading" className="text-base font-semibold">
          분류
        </h2>
        <form onSubmit={submit} className="flex items-center gap-1.5">
          <Input
            aria-label="새 분류 이름"
            placeholder="예: 안내, 행사"
            value={name}
            maxLength={CATEGORY_NAME_MAX}
            onChange={(e) => setName(e.target.value)}
            className="h-8 w-40"
          />
          <Button type="submit" size="sm" disabled={busy || !name.trim()}>
            분류 추가
          </Button>
        </form>
      </div>
      {isLoading ? (
        <div className="p-4">
          <Skeleton className="h-5 w-full" />
        </div>
      ) : isError ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 p-4 text-sm">
          <p>{loadErrorMessage(error, "분류를 불러올 수 없습니다.")}</p>
          <Button variant="outline" size="sm" onClick={() => refetch()}>
            다시 시도
          </Button>
        </div>
      ) : items.length === 0 ? (
        <p className="p-4 text-sm text-muted-foreground">분류가 없어요. 분류가 없어도 공지는 '전체'에 보여요.</p>
      ) : (
        <ul className="divide-y">
          {items.map((cat, index) => (
            <li key={cat.id} data-id={cat.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5">
              {editing?.id === cat.id ? (
                <form
                  className="flex items-center gap-1.5"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const value = editing.value.trim();
                    if (value) update.mutate({ id: cat.id, patch: { name: value } });
                  }}
                >
                  <Input
                    aria-label="분류 이름"
                    value={editing.value}
                    maxLength={CATEGORY_NAME_MAX}
                    onChange={(e) => setEditing({ id: cat.id, value: e.target.value })}
                    className="h-8 w-40"
                  />
                  <Button type="submit" size="sm" disabled={busy || !editing.value.trim()}>
                    저장
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(null)}>
                    취소
                  </Button>
                </form>
              ) : (
                <span className="text-sm font-medium">{cat.name}</span>
              )}
              <span className="text-xs text-muted-foreground">
                글 {cat.notice_count} · 게시 {cat.published_count}
                {cat.published_count === 0 && " · 사용자 화면에 안 보임"}
              </span>
              <div className="ml-auto flex items-center gap-1">
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`${cat.name} 위로`}
                  disabled={busy || index === 0}
                  onClick={() => move.mutate({ list: items, index, delta: -1 })}
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`${cat.name} 아래로`}
                  disabled={busy || index === items.length - 1}
                  onClick={() => move.mutate({ list: items, index, delta: 1 })}
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </Button>
                {editing?.id !== cat.id && (
                  <Button size="sm" variant="ghost" onClick={() => setEditing({ id: cat.id, value: cat.name })}>
                    이름 바꾸기
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-destructive hover:text-destructive"
                  disabled={busy}
                  onClick={() => confirmDelete(cat)}
                >
                  삭제
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="border-t px-4 py-2 text-xs text-muted-foreground">
        사용자 화면에는 '전체' 다음에 게시된 글이 있는 분류만 이 순서로 보여요.
      </p>
    </section>
  );
}
