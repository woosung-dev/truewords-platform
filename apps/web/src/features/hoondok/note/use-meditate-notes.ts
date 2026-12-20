"use client";

// 묵상 카드 답(API-HD-146/147). 로그인 사용자만 읽고 쓴다 — 비로그인은 부르지 않는다.
// 자동 저장하지 않는다. 저장 버튼을 누를 때만 보내고, 받은 답으로 질문 번호 자리를 바꾼다(빈 글이면 지워진다).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { MeditateNoteInput, MeditateNoteList } from "@truewords/api-client-ts/types";
import { meditateNotesKey } from "../query-keys";
import { notesAPI } from "./notes-api";

/** 묵상 답 상한(API-HD-146 text ≤ 500) */
export const MEDITATE_MAX = 500;

export function useMeditateNotes(userId: string | null, summaryId: string) {
  const client = useQueryClient();
  const key = meditateNotesKey(userId, summaryId);
  const list = useQuery({
    queryKey: key,
    queryFn: () => notesAPI.listMeditate(summaryId),
    enabled: userId !== null,
    retry: false,
  });
  const save = useMutation({
    mutationFn: (body: MeditateNoteInput) => notesAPI.saveMeditate(body),
    onSuccess: ({ note }, body) =>
      client.setQueryData<MeditateNoteList>(key, (prev) => {
        const others = (prev?.items ?? []).filter((item) => item.question_index !== body.question_index);
        return { items: note ? [...others, note] : others, next_before: prev?.next_before ?? null };
      }),
  });
  /** 질문 번호 → 저장된 답 */
  const answers = new Map((list.data?.items ?? []).map((item) => [item.question_index, item.text]));
  return { answers, save };
}
