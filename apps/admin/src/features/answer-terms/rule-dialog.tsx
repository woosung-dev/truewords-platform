"use client";

import { Dialog } from "@base-ui/react/dialog";
import { useMutation } from "@tanstack/react-query";
import type { AnswerTermRuleResponse, AnswerTermRuleWrite } from "@truewords/api-client-ts/types";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { UnsavedFooter, useUnsavedClose } from "@/components/unsaved-footer";
import { saveErrorMessage } from "@/features/hoondok/api";
import { answerTermAPI } from "./api";

export interface BotOption {
  id: string;
  name: string;
}

interface Props {
  /** 고칠 규칙. 없으면 새 규칙이다. 부모가 key 로 마운트를 갈아 입력값을 되돌린다. */
  rule: AnswerTermRuleResponse | null;
  bots: BotOption[];
  onClose: () => void;
  onSaved: (message: string) => void;
}

/** 바꾼 것이 있는지 견줄 값. 챗봇을 고른 순서는 보지 않는다. */
const snapshot = (source: string, target: string, chatbotIds: string[] | null) =>
  JSON.stringify([source.trim(), target.trim(), chatbotIds && [...chatbotIds].sort()]);

export default function RuleDialog({ rule, bots, onClose, onSaved }: Props) {
  const [source, setSource] = useState(rule?.source_term ?? "");
  const [target, setTarget] = useState(rule?.target_term ?? "");
  const [allBots, setAllBots] = useState(rule ? rule.chatbot_ids === null : true);
  const [picked, setPicked] = useState<string[]>(rule?.chatbot_ids ?? []);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [localError, setLocalError] = useState("");
  const form = useRef<HTMLFormElement>(null);

  // 목록에 없는 챗봇(이름이 바뀌었거나 지워진 것)도 지우지 않고 보여 준다 — 저장할 때 그대로 남는다.
  const options: BotOption[] = [
    ...bots,
    ...picked.filter((id) => !bots.some((b) => b.id === id)).map((id) => ({ id, name: id })),
  ];

  const save = useMutation({
    mutationFn: (data: AnswerTermRuleWrite) =>
      rule ? answerTermAPI.update(rule.id, data) : answerTermAPI.create(data),
    onSuccess: () => onSaved("규칙을 저장했습니다."),
  });
  const remove = useMutation({
    mutationFn: () => answerTermAPI.remove(rule?.id ?? ""),
    onSuccess: () => onSaved("규칙을 지웠습니다."),
  });
  const pending = save.isPending || remove.isPending;
  const dirty =
    snapshot(source, target, allBots ? null : picked) !==
    snapshot(rule?.source_term ?? "", rule?.target_term ?? "", rule?.chatbot_ids ?? null);
  const { asking, requestClose, keep } = useUnsavedClose({ dirty, busy: pending, onClose });
  const error =
    localError ||
    (save.isError ? saveErrorMessage(save.error, "저장하지 못했습니다. 잠시 후 다시 시도해 주세요.") : "") ||
    (remove.isError ? "지우지 못했습니다. 잠시 후 다시 시도해 주세요." : "");

  return (
    <Dialog.Root open onOpenChange={(open) => !open && requestClose()}>
      <DialogContent className="max-h-[85vh] max-w-md overflow-y-auto p-6">
        <Dialog.Title className="text-base font-semibold">{rule ? "규칙 수정" : "규칙 추가"}</Dialog.Title>
        <form
          ref={form}
          className="mt-4 space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            setLocalError("");
            if (!source.trim() || !target.trim()) return setLocalError("두 표현을 모두 적어 주세요.");
            if (!allBots && picked.length === 0) return setLocalError("챗봇을 하나 이상 고르세요.");
            save.mutate({
              source_term: source.trim(),
              target_term: target.trim(),
              enabled: rule?.enabled ?? true,
              chatbot_ids: allBots ? null : picked,
            });
          }}
        >
          <fieldset disabled={pending} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="term-source">원래 표현</Label>
                <Input
                  id="term-source"
                  required
                  maxLength={100}
                  value={source}
                  onChange={(e) => setSource(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="term-target">바꿀 표현</Label>
                <Input
                  id="term-target"
                  required
                  maxLength={100}
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                />
              </div>
            </div>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">적용 챗봇</legend>
              <label className="flex items-center gap-2 text-sm">
                <input type="radio" name="scope" checked={allBots} onChange={() => setAllBots(true)} />
                모든 챗봇
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="radio" name="scope" checked={!allBots} onChange={() => setAllBots(false)} />
                고른 챗봇만
              </label>
              {!allBots ? (
                <ul className="ml-6 space-y-2">
                  {options.length === 0 ? (
                    <li className="text-sm text-muted-foreground">등록된 챗봇이 없습니다.</li>
                  ) : null}
                  {options.map((bot) => (
                    <li key={bot.id}>
                      <label className="flex items-center gap-2 text-sm">
                        <Checkbox
                          disabled={pending}
                          checked={picked.includes(bot.id)}
                          onCheckedChange={(checked) =>
                            setPicked((prev) => (checked ? [...prev, bot.id] : prev.filter((id) => id !== bot.id)))
                          }
                        />
                        {bot.name}
                      </label>
                    </li>
                  ))}
                </ul>
              ) : null}
            </fieldset>
          </fieldset>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <div className="flex items-center gap-2 pt-2">
            {asking ? (
              <UnsavedFooter onKeep={keep} onDiscard={onClose} onSave={() => form.current?.requestSubmit()} />
            ) : (
              <>
                {rule ? (
                  <Button
                    type="button"
                    variant="ghost"
                    className="text-destructive"
                    disabled={pending}
                    onClick={() => (confirmDelete ? remove.mutate() : setConfirmDelete(true))}
                  >
                    {confirmDelete ? "한 번 더 눌러 삭제" : "삭제"}
                  </Button>
                ) : null}
                <Button type="button" variant="outline" className="ml-auto" disabled={pending} onClick={requestClose}>
                  취소
                </Button>
                <Button type="submit" disabled={pending}>
                  {save.isPending ? "저장 중…" : "저장"}
                </Button>
              </>
            )}
          </div>
        </form>
      </DialogContent>
    </Dialog.Root>
  );
}
