"use client";

import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Plus } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useLeaveGuard } from "@/components/leave-guard";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useIsViewer } from "@/features/auth/hooks";
import { isNotFound, loadErrorMessage } from "@/features/hoondok/api-errors";
import {
  CategoryForm,
  LIBRARY_CATEGORIES_KEY,
  librarySaveKey,
} from "@/features/hoondok/library-categories/category-form";
import {
  type LibraryCategoryAdminItem,
  libraryCategoriesAPI,
  libraryCategoryErrorMessage,
  reorderedSortOrders,
} from "@/features/hoondok/library-categories-api";

/** 서고 분류 목록 (API-HD-148). 순서 바꾸기·보이기·넣을 책·지우기. viewer 는 보기만 한다. */
export function CategoryList() {
  const queryClient = useQueryClient();
  const viewer = useIsViewer();
  const { requestLeave } = useLeaveGuard();
  // "new" = 새 분류 폼, 분류 id = 그 행을 고치는 중
  const [editing, setEditing] = useState<string | null>(null);
  // 폼을 닫은 뒤 포커스를 돌려줄 곳: "new" = '새 분류' 버튼, 분류 id = 그 행의 '고치기', "heading" = 목록 제목
  const pendingFocus = useRef<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const newButton = useRef<HTMLButtonElement>(null);
  const editButtons = useRef(new Map<string, HTMLButtonElement>());
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: LIBRARY_CATEGORIES_KEY,
    queryFn: () => libraryCategoriesAPI.list(),
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: LIBRARY_CATEGORIES_KEY });

  // 위/아래 = 한 칸 옮긴 뒤 목록 순서대로 다시 매긴다. 값이 바뀐 분류에만 sort_order 를 보낸다.
  const move = useMutation({
    mutationFn: async ({ list, index, delta }: { list: LibraryCategoryAdminItem[]; index: number; delta: -1 | 1 }) => {
      await Promise.all(
        reorderedSortOrders(list, index, delta).map(({ id, sort_order }) =>
          libraryCategoriesAPI.update(id, { sort_order }),
        ),
      );
    },
    onSettled: refresh,
    onError: (err: Error) => toast.error(libraryCategoryErrorMessage(err, "순서를 바꾸지 못했습니다")),
  });

  const remove = useMutation({
    mutationFn: (id: string) => libraryCategoriesAPI.remove(id),
    onSuccess: () => {
      toast.success("분류를 지웠습니다");
      refresh();
      // 지운 행의 버튼이 사라지므로 목록 제목으로 포커스를 옮긴다
      heading.current?.focus();
    },
    onError: (err: Error) => {
      toast.error(libraryCategoryErrorMessage(err, "분류를 지우지 못했습니다"));
      if (isNotFound(err)) {
        refresh();
        heading.current?.focus();
      }
    },
  });

  // 저장하는 동안에는 다른 분류로 넘어가지 않는다
  const saving = useIsMutating({ mutationKey: librarySaveKey }) > 0;

  /** 폼을 닫고, 다시 그려진 뒤 연 버튼으로 포커스를 돌린다. 분류가 이미 지워졌으면 목록 제목으로. */
  function closeForm(gone?: boolean) {
    pendingFocus.current = gone ? "heading" : editing;
    setEditing(null);
  }

  useEffect(() => {
    const target = pendingFocus.current;
    if (!target || editing !== null) return;
    pendingFocus.current = null;
    const el = target === "new" ? newButton.current : editButtons.current.get(target);
    (el ?? heading.current)?.focus();
  }, [editing]);

  const items = data?.items ?? [];
  const options = data?.series_options ?? [];
  const titleOf = useMemo(() => new Map(options.map((o) => [o.series_key, o.title])), [options]);
  const busy = move.isPending || remove.isPending;

  /** 고치는 분류를 뺀 나머지 분류가 가진 책 → 그 분류 이름. */
  function ownersExcept(id: string | null): Map<string, string> {
    const owners = new Map<string, string>();
    for (const cat of items) {
      if (cat.id === id) continue;
      for (const key of cat.series_keys) owners.set(key, cat.name);
    }
    return owners;
  }

  function confirmDelete(cat: LibraryCategoryAdminItem) {
    if (window.confirm(`'${cat.name}' 분류를 지울까요?\n넣어 둔 책은 지워지지 않고 '기타'로 돌아가요.`)) {
      remove.mutate(cat.id);
    }
  }

  return (
    <section aria-labelledby="library-category-heading" className="min-w-0 rounded-lg border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
        <h2 ref={heading} tabIndex={-1} id="library-category-heading" className="text-base font-semibold outline-none">
          분류 목록{" "}
          {data && !isError && (
            <span className="ml-1.5 text-sm font-normal text-muted-foreground">{items.length}개</span>
          )}
        </h2>
        {!viewer && data && editing !== "new" && (
          <Button ref={newButton} size="sm" disabled={saving} onClick={() => requestLeave(() => setEditing("new"))}>
            <Plus aria-hidden />새 분류
          </Button>
        )}
      </div>

      {editing === "new" && data && (
        <div className="border-b bg-admin-muted/30 px-4 py-4">
          <CategoryForm options={options} ownerOf={ownersExcept(null)} onDone={closeForm} />
        </div>
      )}

      {isLoading ? (
        <div className="space-y-3 p-4">
          <Skeleton className="h-5 w-full" />
          <Skeleton className="h-5 w-2/3" />
        </div>
      ) : isError ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 p-4 text-sm">
          <p>{loadErrorMessage(error, "분류를 불러올 수 없습니다.")}</p>
          <Button variant="outline" size="sm" onClick={() => refetch()}>
            다시 시도
          </Button>
        </div>
      ) : items.length === 0 ? (
        <p className="p-4 text-sm text-muted-foreground">
          {viewer
            ? "아직 분류가 없어요. 분류가 없으면 사용자 서고에 분류 칩이 보이지 않아요."
            : "아직 분류가 없어요. 분류가 없으면 사용자 서고에 분류 칩이 보이지 않아요. '새 분류'로 첫 분류를 만들어 보세요."}
        </p>
      ) : (
        <ul className="divide-y">
          {items.map((cat, index) =>
            editing === cat.id ? (
              <li key={cat.id} data-id={cat.id} className="bg-admin-muted/30 px-4 py-4">
                <CategoryForm item={cat} options={options} ownerOf={ownersExcept(cat.id)} onDone={closeForm} />
              </li>
            ) : (
              <li key={cat.id} data-id={cat.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium">{cat.name}</span>
                    <StatusBadge tone={cat.is_visible ? "success" : "neutral"}>
                      {cat.is_visible ? "보임" : "숨김"}
                    </StatusBadge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {cat.series_keys.length === 0
                      ? "넣은 책 없음"
                      : `책 ${cat.series_keys.length}권 · ${cat.series_keys.map((k) => titleOf.get(k) ?? k).join(", ")}`}
                  </p>
                </div>
                {!viewer && (
                  <div className="flex items-center gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`${cat.name} 위로`}
                      disabled={busy || index === 0}
                      onClick={() => move.mutate({ list: items, index, delta: -1 })}
                    >
                      <ArrowUp aria-hidden />
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`${cat.name} 아래로`}
                      disabled={busy || index === items.length - 1}
                      onClick={() => move.mutate({ list: items, index, delta: 1 })}
                    >
                      <ArrowDown aria-hidden />
                    </Button>
                    <Button
                      ref={(el) => {
                        if (el) editButtons.current.set(cat.id, el);
                        else editButtons.current.delete(cat.id);
                      }}
                      size="sm"
                      variant="ghost"
                      disabled={busy || saving}
                      onClick={() => requestLeave(() => setEditing(cat.id))}
                    >
                      고치기
                    </Button>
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
                )}
              </li>
            ),
          )}
        </ul>
      )}
      <p className="border-t px-4 py-3 text-xs text-muted-foreground">
        사용자 서고에는 보이는 분류가 이 순서로 나와요. 어느 분류에도 넣지 않았거나 숨긴 분류에 든 책은 '기타'로 묶여요.
      </p>
    </section>
  );
}
