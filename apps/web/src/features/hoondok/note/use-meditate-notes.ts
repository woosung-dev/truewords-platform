"use client";

// 묵상 카드 답(API-HD-146/147). 로그인 사용자만 읽고 쓴다 — 비로그인은 부르지 않는다.
// 자동 저장하지 않는다. 저장 버튼을 누를 때만 보내고, 받은 답으로 질문 번호 자리를 바꾼다(빈 글이면 지워진다).
import { type InfiniteData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { MeditateNote, MeditateNoteInput, MeditateNoteList } from "@truewords/api-client-ts/types";
import { meditateAllKey, meditateListsKey, meditateNotesKey, meditateVolumeKey, NOTES_KEY } from "../query-keys";
import { notesAPI } from "./notes-api";

export type { MeditateNote };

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
    // 연결이 끊겼을 때 멈춰 기다리지 않고 바로 실패로 알린다 — 지우고 나간 글이 연결된 뒤 저장되지 않게
    networkMode: "always",
    onSuccess: ({ note }, body) => {
      client.setQueryData<MeditateNoteList>(key, (prev) => {
        const others = (prev?.items ?? []).filter((item) => item.question_index !== body.question_index);
        return { items: note ? [...others, note] : others, next_before: prev?.next_before ?? null };
      });
      // 읽기 노트·나의 한 줄의 묵상 목록도 새 답으로 다시 읽는다
      void client.invalidateQueries({ queryKey: meditateListsKey(userId) });
    },
  });
  /** 질문 번호 → 저장된 답 */
  const answers = new Map((list.data?.items ?? []).map((item) => [item.question_index, item.text]));
  return { answers, save };
}

/** 한 번에 읽는 날짜 수(API-HD-147 limit 상한) */
const VOLUME_PAGE_DAYS = 60;
/** 권 하나를 읽을 때 넘기는 쪽 상한 — 60일 × 10쪽이면 한 권에 남긴 답은 다 온다 */
const VOLUME_MAX_PAGES = 10;

/** 한 권에 남긴 묵상 답 전부. 읽기 노트이 그 장 요약 id 로 거른다(chapterMeditateNotes) */
export function useVolumeMeditateNotes(userId: string | null, volume: string) {
  return useQuery({
    queryKey: meditateVolumeKey(userId, volume),
    queryFn: async (): Promise<MeditateNote[]> => {
      const items: MeditateNote[] = [];
      let before: string | null = null;
      for (let page = 0; page < VOLUME_MAX_PAGES; page += 1) {
        const result: MeditateNoteList = await notesAPI.listMeditatePage({ volume, before, limit: VOLUME_PAGE_DAYS });
        items.push(...result.items);
        if (!result.next_before) break;
        before = result.next_before;
      }
      return items;
    },
    enabled: userId !== null,
    retry: false,
  });
}

/** 모든 권의 묵상 답(날짜 최신순). 날짜 단위로 더 읽는다 — 나의 한 줄 묵상 칸 */
export function useMeditateNotesList(userId: string | null) {
  return useInfiniteQuery({
    queryKey: meditateAllKey(userId),
    queryFn: ({ pageParam }) => notesAPI.listMeditatePage({ before: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_before ?? undefined,
    enabled: Boolean(userId),
    retry: 1,
  });
}

/** 묵상 답 지우기(API-HD-117). 목록에서 먼저 빼고, 실패하면 되돌린다. 끝나면 묵상 카드의 답도 다시 읽는다 */
export function useRemoveMeditateNote(userId: string | null) {
  const queryClient = useQueryClient();
  const listKey = meditateAllKey(userId);
  return useMutation({
    mutationFn: (note: MeditateNote) => notesAPI.remove(note.id),
    onMutate: async (note: MeditateNote) => {
      await queryClient.cancelQueries({ queryKey: listKey });
      const previous = queryClient.getQueryData<InfiniteData<MeditateNoteList>>(listKey);
      if (previous) {
        queryClient.setQueryData<InfiniteData<MeditateNoteList>>(listKey, {
          ...previous,
          pages: previous.pages.map((page) => ({ ...page, items: page.items.filter((item) => item.id !== note.id) })),
        });
      }
      return { previous };
    },
    onError: (_error, _note, context) => {
      if (context?.previous) queryClient.setQueryData(listKey, context.previous);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: NOTES_KEY }),
  });
}
