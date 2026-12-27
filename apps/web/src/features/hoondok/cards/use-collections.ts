"use client";

// 나만의 모음 읽기·쓰기 (API-HD-100~106). 로그인한 사람만 부르고(키에 사용자 id), 바꾸면 모음 목록과 나의 책갈피(collection_ids)를 함께 다시 읽는다.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@truewords/api-client-ts";
import { COLLECTIONS_KEY, collectionKey, collectionsKey, MEDITATION_CARDS_KEY } from "../query-keys";
import { type CollectionDetail, collectionsAPI, meditationCardsAPI } from "./api";
import { MY_CARDS_KEY } from "./use-cards";

export function useCollections(userId: string | null, isEnabled = true) {
  return useQuery({
    queryKey: collectionsKey(userId),
    queryFn: () => collectionsAPI.list(),
    enabled: Boolean(userId) && isEnabled,
    retry: 1,
  });
}

async function fetchCollection(id: string): Promise<CollectionDetail | null> {
  try {
    return await collectionsAPI.get(id);
  } catch (error) {
    // 지운·남의 모음(404)과 형식이 틀린 id(422)는 "없는 모음" 이다
    if (error instanceof ApiError && (error.status === 404 || error.status === 422)) return null;
    throw error;
  }
}

export function useCollection(userId: string | null, collectionId: string) {
  return useQuery({
    queryKey: collectionKey(userId, collectionId),
    queryFn: () => fetchCollection(collectionId),
    enabled: Boolean(userId),
    retry: 1,
  });
}

function useInvalidate() {
  const queryClient = useQueryClient();
  return (queryKey: readonly unknown[] = COLLECTIONS_KEY) => {
    void queryClient.invalidateQueries({ queryKey });
    void queryClient.invalidateQueries({ queryKey: MY_CARDS_KEY });
    void queryClient.invalidateQueries({ queryKey: MEDITATION_CARDS_KEY });
  };
}

export function useCreateCollection() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: collectionsAPI.create,
    // 저장 중에는 창이 닫히지 않는다 — 연결이 끊겼을 때 멈춰 기다리지 않고 바로 실패로 알린다
    networkMode: "always",
    onSuccess: () => invalidate(),
  });
}

export function useRenameCollection() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) => collectionsAPI.rename(id, name),
    // useCreateCollection 과 같은 이유
    networkMode: "always",
    onSuccess: () => invalidate(),
  });
}

/** 지운 모음의 한 건 캐시는 다시 읽지 않는다(404) — 목록만 다시 읽고 화면이 떠난다 */
export function useDeleteCollection() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: collectionsAPI.remove,
    onSuccess: () => invalidate([...COLLECTIONS_KEY, "list"]),
  });
}

export function useSetCardCollections() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ cardId, collectionIds }: { cardId: string; collectionIds: string[] }) =>
      collectionsAPI.setForCard(cardId, collectionIds),
    onSuccess: () => invalidate(),
  });
}

export function useRemoveFromCollection() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, cardId }: { id: string; cardId: string }) => collectionsAPI.removeItem(id, cardId),
    onSuccess: () => invalidate(),
  });
}

/** 훈독 카드 한 장의 모음을 통째로 바꾼다(API-HD-111) */
export function useSetMeditationCollections() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ recordId, collectionIds }: { recordId: string; collectionIds: string[] }) =>
      meditationCardsAPI.setCollections(recordId, collectionIds),
    onSuccess: () => invalidate(),
  });
}

export function useRemoveMeditationFromCollection() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: ({ id, recordId }: { id: string; recordId: string }) =>
      collectionsAPI.removeMeditationItem(id, recordId),
    onSuccess: () => invalidate(),
  });
}
