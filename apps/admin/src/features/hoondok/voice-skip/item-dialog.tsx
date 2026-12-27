"use client";

import { Dialog } from "@base-ui/react/dialog";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { VoiceSkipItemResponse } from "@truewords/api-client-ts/types";
import { Plus, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { UnsavedFooter, useUnsavedClose } from "@/components/unsaved-footer";
import { cn } from "@/lib/utils";
import { saveErrorMessage } from "../api";
import { voiceSkipAPI, voiceSkipKey, voiceSkipOverviewKey } from "./api";
import { PreviewBooks } from "./preview-books";
import { oneLine, places, SkipText } from "./skip-text";
import { changeSummary, wideWarning } from "./summary";

const TYPING_MS = 500;
const MAX_PATTERNS = 20;
const PATTERN_ERROR = {
  invalid: "정규식이 올바르지 않습니다. 괄호 짝을 확인해 주세요.",
  too_broad: "너무 넓거나 오래 걸리는 식입니다. 더 좁혀 주세요.",
} as const;

/** 저장하고 다시 세는 식 — 빈칸과 겹치는 식은 뺀다. */
const usable = (patterns: string[]) => [...new Set(patterns.filter((pattern) => pattern.trim()))];

interface Props {
  /** 고칠 항목. 없으면 새 항목이다. 부모가 key 로 마운트를 갈아 입력값을 되돌린다. */
  item: VoiceSkipItemResponse | null;
  onClose: () => void;
}

/** 이름과 정규식을 고친다. 저장하기 전에 달라지는 곳을 문장으로 보여 준다 (API-HD-161~164). */
export default function ItemDialog({ item, onClose }: Props) {
  const queryClient = useQueryClient();
  const overview = useQuery({ queryKey: voiceSkipOverviewKey, queryFn: voiceSkipAPI.overview });
  const [name, setName] = useState(item?.name ?? "");
  const nextId = useRef(item?.patterns.length ?? 1);
  const [fields, setFields] = useState(() => (item?.patterns ?? [""]).map((text, id) => ({ id, text })));
  const [confirmDelete, setConfirmDelete] = useState(false);
  const nameInput = useRef<HTMLInputElement>(null);
  const changes = useRef<HTMLElement>(null);

  const patterns = usable(fields.map((field) => field.text));
  const typed = JSON.stringify(patterns);
  // 글자를 칠 때마다 책 전체를 세지 않도록 잠깐 멈춘 뒤 보낸다.
  const [settled, setSettled] = useState(typed);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(typed), TYPING_MS);
    return () => clearTimeout(timer);
  }, [typed]);
  const asked: string[] = JSON.parse(settled);
  const preview = useQuery({
    queryKey: [...voiceSkipKey, "preview", item?.id ?? null, settled],
    queryFn: () => voiceSkipAPI.preview({ item_id: item?.id ?? null, patterns: asked }),
    enabled: asked.length > 0,
    placeholderData: keepPreviousData,
  });
  // 지금 적힌 식을 센 결과인가. 치는 동안에는 앞 결과를 흐리게 남긴다.
  const counted = typed === settled && preview.isSuccess && !preview.isPlaceholderData;
  const result = patterns.length > 0 ? preview.data : undefined;
  const resultOf = (text: string) => (counted ? result?.patterns[asked.indexOf(text)] : undefined);
  const broken = counted && preview.data.patterns.some((pattern) => pattern.error);

  const trimmed = name.trim();
  const taken = overview.data?.items.some((other) => other.name === trimmed && other.id !== item?.id) ?? false;
  const patternsChanged = typed !== JSON.stringify(item?.patterns ?? []);
  const dirty = trimmed !== (item?.name ?? "") || patternsChanged;
  const ready = dirty && trimmed !== "" && !taken && patterns.length > 0 && counted && !broken;
  const usedBy = overview.data?.books.filter((book) => item && book.skip_item_ids.includes(item.id)) ?? [];

  const save = useMutation({
    mutationFn: () => {
      const data = { name: trimmed, patterns };
      return item ? voiceSkipAPI.updateItem(item.id, data) : voiceSkipAPI.createItem(data);
    },
    onSuccess: () => {
      // 기다리면 새 목록에 든 방금 추가한 항목이 겹치는 이름으로 잡힌다.
      void queryClient.invalidateQueries({ queryKey: voiceSkipKey });
      toast.success(
        !item
          ? `${trimmed}: 항목을 추가했습니다. 아직은 모든 책에서 읽습니다.`
          : usedBy.length > 0
            ? `${trimmed}: 저장했습니다. ‘안 읽기’로 둔 책 ${usedBy.length}권에 적용됩니다.`
            : `${trimmed}: 저장했습니다.`,
      );
      onClose();
    },
  });
  const remove = useMutation({
    mutationFn: () => voiceSkipAPI.removeItem(item?.id ?? ""),
    onSuccess: () => {
      // 지운 항목의 미리보기는 다시 부르지 않는다 — 없는 항목을 물으면 404 다.
      void queryClient.invalidateQueries({
        queryKey: voiceSkipKey,
        predicate: ({ queryKey }) => !queryKey.includes(item?.id),
      });
      toast.success(`${item?.name}: 항목을 지웠습니다.`);
      onClose();
    },
  });
  const pending = save.isPending || remove.isPending;
  const { asking, requestClose, keep } = useUnsavedClose({ dirty, busy: pending, onClose });
  const status =
    trimmed === ""
      ? "이름을 적어 주세요."
      : patterns.length === 0
        ? "정규식을 적어 주세요."
        : preview.isError
          ? "책에서 찾지 못했습니다."
          : !counted
            ? "책에서 찾는 중입니다."
            : broken
              ? "정규식을 다시 확인해 주세요."
              : patternsChanged
                ? changeSummary(preview.data.books, !item)
                : "";
  const changedBooks = patternsChanged ? (result?.books ?? []) : [];
  const warning = counted && patternsChanged ? wideWarning(preview.data.books) : "";

  return (
    <Dialog.Root open onOpenChange={(open) => !open && requestClose()}>
      <DialogContent className="max-h-[90dvh] max-w-2xl" initialFocus={item ? undefined : nameInput}>
        <div className="border-b p-5 sm:p-6">
          <div className="flex items-start justify-between gap-4">
            <Dialog.Title className="text-lg font-semibold">{item ? "항목 고치기" : "항목 추가"}</Dialog.Title>
            <Button type="button" variant="ghost" size="icon" aria-label="닫기" onClick={requestClose}>
              <X aria-hidden="true" />
            </Button>
          </div>
          <Dialog.Description className="mt-1 text-sm text-muted-foreground">
            {item
              ? "정규식은 모든 책이 함께 씁니다. 소리는 ‘안 읽기’로 둔 책만 달라집니다."
              : "추가해도 처음에는 모든 책에서 읽습니다. 책마다 ‘안 읽기’로 바꿔야 빠집니다."}
          </Dialog.Description>
        </div>
        <div className="flex-1 space-y-6 overflow-y-auto p-5 sm:p-6">
          <fieldset disabled={pending} className="space-y-5">
            <div className="space-y-2">
              <Label htmlFor="skip-name">이름</Label>
              <Input
                ref={nameInput}
                id="skip-name"
                maxLength={20}
                className="max-w-72"
                value={name}
                aria-invalid={taken}
                aria-describedby={taken ? "skip-name-error" : undefined}
                onChange={(event) => setName(event.target.value)}
              />
              {taken && (
                <p id="skip-name-error" role="alert" className="text-sm text-destructive">
                  같은 이름의 항목이 있습니다.
                </p>
              )}
            </div>
            <div className="space-y-3">
              <div className="space-y-1">
                <h3 className="text-sm font-medium">정규식</h3>
                <p className="text-sm text-muted-foreground">
                  하나라도 맞으면 찾습니다. ( )를 쓰면 괄호 안 글자만 찾습니다. 묶기만 할 때는 (?: )를 씁니다.
                </p>
              </div>
              {fields.map((field, index) => {
                const row = resultOf(field.text);
                const helpId = `skip-pattern-${field.id}-help`;
                return (
                  <div key={field.id} className="space-y-1">
                    <div className="flex items-start gap-2">
                      <textarea
                        aria-label={`정규식 ${index + 1}`}
                        aria-invalid={Boolean(row?.error)}
                        aria-describedby={helpId}
                        spellCheck={false}
                        autoCapitalize="off"
                        autoCorrect="off"
                        rows={2}
                        maxLength={500}
                        value={field.text}
                        onChange={(event) => {
                          // 정규식은 한 줄이다. 붙여 넣은 줄바꿈은 어떤 문단과도 맞지 않는다.
                          const text = event.target.value.replace(/\r?\n/g, "");
                          setFields(fields.map((other) => (other.id === field.id ? { ...other, text } : other)));
                        }}
                        className="field-sizing-content max-md:min-h-11 w-full min-w-0 resize-none break-all rounded-md border border-input bg-transparent px-2.5 py-1.5 font-mono text-base leading-6 outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive md:text-[13px]"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`정규식 ${index + 1} 빼기`}
                        disabled={fields.length === 1}
                        onClick={() => setFields(fields.filter((other) => other.id !== field.id))}
                      >
                        <Trash2 aria-hidden="true" />
                      </Button>
                    </div>
                    <p id={helpId} className="min-h-5 text-xs leading-5 text-muted-foreground">
                      {row?.error ? (
                        <span className="text-destructive">{PATTERN_ERROR[row.error]}</span>
                      ) : row ? (
                        <>
                          <span className="tabular-nums">{row.count ? places(row.count) : "찾은 곳이 없습니다."}</span>
                          {row.example && (
                            <>
                              <span className="ml-2">예: </span>
                              <SkipText snippet={oneLine(row.example)} />
                            </>
                          )}
                        </>
                      ) : null}
                    </p>
                  </div>
                );
              })}
              {fields.length < MAX_PATTERNS && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="-ml-2.5"
                  onClick={() => {
                    setFields([...fields, { id: nextId.current, text: "" }]);
                    nextId.current += 1;
                  }}
                >
                  <Plus aria-hidden="true" /> 정규식 추가
                </Button>
              )}
            </div>
          </fieldset>
          {changedBooks.length > 0 && (
            <section
              ref={changes}
              tabIndex={-1}
              aria-labelledby="skip-changes"
              aria-busy={!counted}
              className={cn("space-y-3 outline-none", !counted && "opacity-50")}
            >
              <div className="space-y-1">
                <h3 id="skip-changes" className="text-sm font-medium">
                  {item ? "달라지는 곳" : "찾은 곳"}
                </h3>
                <p className="text-sm text-muted-foreground">
                  {item && changedBooks.some((book) => !book.is_skipping)
                    ? "‘지금은 읽음’인 책은 ‘안 읽기’로 바꿀 때부터 달라집니다. 문장을 보고 맞게 찾았는지 확인해 주세요."
                    : "문장을 보고 맞게 찾았는지 확인해 주세요."}
                </p>
              </div>
              <PreviewBooks key={settled} books={changedBooks} isNew={!item} />
            </section>
          )}
          {item && !item.is_builtin && (
            <div className="space-y-2 border-t pt-4">
              {confirmDelete && usedBy.length > 0 && (
                <p className="text-sm">
                  지우면 {usedBy.map((book) => book.title).join(", ")}에서 다시 소리로 읽습니다.
                </p>
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="-ml-2.5 text-destructive"
                disabled={pending}
                onClick={() => (confirmDelete ? remove.mutate() : setConfirmDelete(true))}
              >
                <Trash2 aria-hidden="true" /> {confirmDelete ? "한 번 더 눌러 지우기" : "항목 지우기"}
              </Button>
            </div>
          )}
        </div>
        <div className="space-y-3 border-t px-5 py-4 sm:px-6">
          {(save.isError || remove.isError) && (
            <p role="alert" className="text-sm text-destructive">
              {save.isError
                ? saveErrorMessage(save.error, "저장하지 못했습니다. 잠시 후 다시 시도해 주세요.")
                : "지우지 못했습니다. 잠시 후 다시 시도해 주세요."}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2">
            {/* 띠의 [저장]이 꺼진 이유도 여기서 알린다. 띠는 한 줄을 다 써서 이 글 아래로 내려간다. */}
            <div role="status" className="min-w-0 grow text-sm max-sm:basis-full sm:basis-60">
              {warning && <p className="font-semibold">{warning}</p>}
              <p>{status}</p>
            </div>
            {preview.isError && (
              <Button type="button" variant="ghost" onClick={() => preview.refetch()}>
                다시 찾기
              </Button>
            )}
            {asking ? (
              <UnsavedFooter onKeep={keep} onDiscard={onClose} onSave={() => save.mutate()} canSave={ready} />
            ) : (
              <>
                {counted && changedBooks.length > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      changes.current?.scrollIntoView({ block: "start" });
                      changes.current?.focus({ preventScroll: true });
                    }}
                  >
                    문장 보기
                  </Button>
                )}
                <Button type="button" variant="outline" disabled={pending} onClick={requestClose}>
                  취소
                </Button>
                <Button type="button" disabled={!ready || pending} onClick={() => save.mutate()}>
                  {save.isPending ? "저장 중…" : "저장"}
                </Button>
              </>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog.Root>
  );
}
