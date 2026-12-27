"use client";

import { Dialog } from "@base-ui/react/dialog";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { VoiceSkipBook, VoiceSkipItemResponse } from "@truewords/api-client-ts/types";
import { X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DialogContent } from "@/components/ui/dialog";
import { NativeSelect } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { UnsavedFooter } from "@/components/unsaved-footer";
import { saveErrorMessage } from "../api";
import { voiceSkipAPI, voiceSkipKey, voiceSkipOverviewKey } from "./api";
import { places, SkipText } from "./skip-text";

interface Props {
  /** 한 저작물의 공개한 책. 두 권부터는 창 안에서 권을 고른다. */
  books: VoiceSkipBook[];
  items: VoiceSkipItemResponse[];
  onClose: () => void;
}

/** 책 한 권에서 소리로 읽을 글자를 켜고 끈다 (API-HD-159·160). */
export default function BookDialog({ books, items, onClose }: Props) {
  const queryClient = useQueryClient();
  const [volume, setVolume] = useState(books[0].volume);
  const book = books.find((b) => b.volume === volume) ?? books[0];
  // null = 아직 바꾸지 않았다.
  const [draft, setDraft] = useState<string[] | null>(null);
  // 저장하지 않은 채 닫거나(close) 다른 권으로 가려던 자리.
  const [leaving, setLeaving] = useState<{ to: string } | "close" | null>(null);

  const off = draft ?? book.skip_item_ids;
  const dirty = draft !== null && [...draft].sort().join() !== [...book.skip_item_ids].sort().join();
  // 스위치를 처음대로 되돌리면 묻던 것도 걷는다.
  if (leaving && !dirty) setLeaving(null);
  const query = useQuery({ queryKey: [...voiceSkipKey, "book", volume], queryFn: () => voiceSkipAPI.book(volume) });
  const save = useMutation({
    mutationFn: () => voiceSkipAPI.saveBook({ volume, skip_item_ids: off }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: voiceSkipOverviewKey });
      toast.success(`${book.title}: 저장했습니다.`);
      // 여러 권이면 이어서 다음 권을 고를 수 있게 창을 열어 둔다.
      if (books.length > 1) setDraft(null);
      else onClose();
    },
  });

  const names = (ids: string[]) => items.filter((item) => ids.includes(item.id)).map((item) => item.name);
  const found = new Map(query.data?.items.map((row) => [row.item_id, row]));
  // 이 책에 없는 글자는 보이지 않는다. 다만 이미 "안 읽기"로 둔 항목은 다시 켤 수 있게 남긴다.
  const rows = items.flatMap((item) => {
    const row = found.get(item.id);
    return row && (row.count > 0 || book.skip_item_ids.includes(item.id)) ? [{ ...row, name: item.name }] : [];
  });

  function goTo(next: string) {
    setVolume(next);
    setDraft(null);
    setLeaving(null);
    save.reset();
  }
  function toggle(id: string) {
    setDraft(off.includes(id) ? off.filter((other) => other !== id) : [...off, id]);
  }
  function requestClose() {
    if (save.isPending) return;
    if (!dirty) onClose();
    // 이미 묻는 중이면 가려던 곳을 바꾸지 않는다.
    else if (!leaving) setLeaving("close");
  }
  function leave() {
    if (leaving === "close") onClose();
    else if (leaving) goTo(leaving.to);
  }

  return (
    <Dialog.Root open onOpenChange={(open) => !open && requestClose()}>
      <DialogContent className="max-h-[90dvh] max-w-xl">
        <div className="border-b p-5 sm:p-6">
          <div className="flex items-start justify-between gap-4">
            <Dialog.Title className="text-lg font-semibold">
              {books.length > 1 ? "소리로 읽을 글자" : `${book.title}에서 소리로 읽을 글자`}
            </Dialog.Title>
            <Button type="button" variant="ghost" size="icon" aria-label="닫기" onClick={requestClose}>
              <X aria-hidden="true" />
            </Button>
          </div>
          <Dialog.Description className="mt-1 text-sm text-muted-foreground">
            끄면 회색으로 칠한 글자를 소리로 읽지 않습니다. 책 화면에는 흐리게 남습니다.
          </Dialog.Description>
          {books.length > 1 && (
            <div className="mt-4">
              <NativeSelect
                aria-label="권"
                value={volume}
                disabled={save.isPending}
                onChange={(event) => {
                  const to = event.target.value;
                  if (dirty) setLeaving({ to });
                  else goTo(to);
                }}
              >
                {books.map((b) => (
                  <option key={b.volume} value={b.volume}>
                    {b.skip_item_ids.length ? `${b.title} (${names(b.skip_item_ids).join(", ")} 안 읽음)` : b.title}
                  </option>
                ))}
              </NativeSelect>
            </div>
          )}
        </div>
        <div className="min-h-40 flex-1 overflow-y-auto px-5 sm:px-6">
          {query.isPending ? (
            <div role="status" className="space-y-3 py-5">
              <p className="text-sm text-muted-foreground">책에서 글자를 찾는 중입니다.</p>
              <Skeleton className="h-14" />
              <Skeleton className="h-14" />
            </div>
          ) : query.isError ? (
            <div role="alert" className="space-y-3 py-5 text-sm">
              <p>책을 불러오지 못했습니다.</p>
              <Button variant="outline" onClick={() => query.refetch()}>
                다시 시도
              </Button>
            </div>
          ) : rows.length === 0 ? (
            <p className="py-5 text-sm text-muted-foreground">이 책에는 낭독에서 뺄 만한 글자가 없습니다.</p>
          ) : (
            <ul className="divide-y">
              {rows.map((row) => {
                const reading = !off.includes(row.item_id);
                return (
                  <li key={row.item_id} className="py-3">
                    <div className="flex items-center justify-between gap-3">
                      <h3 className="min-w-0 text-sm font-medium">
                        {row.name}
                        <span className="ml-2 font-normal tabular-nums text-muted-foreground">{places(row.count)}</span>
                      </h3>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={reading}
                        aria-label={`${row.name} 읽기`}
                        disabled={save.isPending}
                        onClick={() => toggle(row.item_id)}
                        className="group/switch flex min-h-11 shrink-0 items-center gap-2 rounded-lg pl-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                      >
                        <span className="text-muted-foreground group-aria-checked/switch:text-foreground">
                          {reading ? "읽기" : "안 읽기"}
                        </span>
                        <span
                          aria-hidden
                          className="flex h-5 w-9 items-center rounded-full bg-muted-foreground/60 group-aria-checked/switch:bg-primary"
                        >
                          <span className="ml-0.5 size-4 rounded-full bg-white transition-transform group-aria-checked/switch:translate-x-4 motion-reduce:transition-none" />
                        </span>
                      </button>
                    </div>
                    {row.example && (
                      <p className="text-sm leading-relaxed">
                        <SkipText snippet={row.example} dimmed={!reading} />
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <div className="space-y-3 border-t px-5 py-4 sm:px-6">
          {save.isError && (
            <p role="alert" className="text-sm text-destructive">
              {saveErrorMessage(save.error, "저장하지 못했습니다. 잠시 후 다시 시도해 주세요.")}
            </p>
          )}
          {leaving ? (
            <UnsavedFooter
              onKeep={() => setLeaving(null)}
              onDiscard={leave}
              // 여러 권이면 저장해도 창이 남으므로 가려던 곳으로 이어 간다.
              onSave={() => save.mutate(undefined, { onSuccess: leave })}
            />
          ) : (
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" disabled={save.isPending} onClick={requestClose}>
                {books.length > 1 && !dirty ? "닫기" : "취소"}
              </Button>
              <Button type="button" disabled={!dirty || save.isPending} onClick={() => save.mutate()}>
                {save.isPending ? "저장 중…" : "저장"}
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog.Root>
  );
}
