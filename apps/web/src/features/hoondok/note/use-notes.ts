"use client";

// 한 줄 읽기 (API-HD-114·116). 로그인한 사람만 부르고(키에 사용자 id), 들어올 때·연결이 돌아올 때 남은 글을 계정으로 보낸다(note-sync.ts).
import { type InfiniteData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { dailyNoteKey, NOTES_KEY, notesListKey, weekDailyNotesKey } from "../query-keys";
import { addDaysIso } from "../today";
import { dropDailyOutbox, flushNotes } from "./note-sync";
import { type Note, type NoteKind, type NoteList, notesAPI } from "./notes-api";

/** 다음 날짜(YYYY-MM-DD) — 그날 한 줄만 읽으려고 before 로 쓴다 */
export function nextDate(date: string): string {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + 1);
  return day.toISOString().slice(0, 10);
}

/** 남은 outbox·탭 임시본·예전 기기 값을 보내고, 올라간 것이 있으면 한 줄을 다시 읽는다 */
export function useNoteSync(userId: string | null) {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!userId) return;
    const flush = () => {
      void flushNotes(userId).then((moved) => {
        if (moved > 0) void queryClient.invalidateQueries({ queryKey: NOTES_KEY });
      });
    };
    flush();
    window.addEventListener("online", flush);
    return () => window.removeEventListener("online", flush);
  }, [queryClient, userId]);
}

/** 그날 오늘의 한 줄. 없으면 빈 문자열 */
export function useDailyNote(userId: string | null, date: string) {
  return useQuery({
    queryKey: dailyNoteKey(userId, date),
    queryFn: async (): Promise<string> => {
      const { items } = await notesAPI.list("daily", nextDate(date), 1);
      return items.find((note) => note.note_date === date)?.text ?? "";
    },
    enabled: Boolean(userId),
    retry: 1,
  });
}

/** 주간 상세에서 본인이 펼쳤을 때만 읽는다. before는 미만이고 limit은 기록이 있는 날짜 수라 시작일도 확인한다. */
export function useWeekDailyNotes(userId: string, weekStart: string) {
  return useQuery({
    queryKey: weekDailyNotesKey(userId, weekStart),
    queryFn: async () => {
      const end = addDaysIso(weekStart, 7);
      const { items } = await notesAPI.list("daily", end, 7);
      return items.filter((note) => note.note_date >= weekStart && note.note_date < end).reverse();
    },
    gcTime: 0,
    retry: 1,
  });
}

/** 한 줄 목록(날짜 최신순). 날짜 단위로 더 읽는다 */
export function useNotesList(userId: string | null, kind: NoteKind) {
  return useInfiniteQuery({
    queryKey: notesListKey(userId, kind),
    queryFn: ({ pageParam }) => notesAPI.list(kind, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_before ?? undefined,
    enabled: Boolean(userId),
    retry: 1,
  });
}

/** 한 줄 지우기(API-HD-117). 목록에서 먼저 빼고, 실패하면 되돌린다 */
export function useRemoveNote(userId: string, kind: NoteKind) {
  const queryClient = useQueryClient();
  const listKey = notesListKey(userId, kind);
  return useMutation({
    mutationFn: (note: Note) => notesAPI.remove(note.id),
    onMutate: async (note: Note) => {
      await queryClient.cancelQueries({ queryKey: listKey });
      const previous = queryClient.getQueryData<InfiniteData<NoteList>>(listKey);
      if (previous) {
        queryClient.setQueryData<InfiniteData<NoteList>>(listKey, {
          ...previous,
          pages: previous.pages.map((page) => ({ ...page, items: page.items.filter((item) => item.id !== note.id) })),
        });
      }
      return { previous };
    },
    onError: (_error, _note, context) => {
      if (context?.previous) queryClient.setQueryData(listKey, context.previous);
    },
    onSuccess: (_data, note) => {
      if (kind === "daily") {
        dropDailyOutbox(userId, note.note_date);
        queryClient.setQueryData(dailyNoteKey(userId, note.note_date), "");
      }
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: NOTES_KEY }),
  });
}

export type { Note };
