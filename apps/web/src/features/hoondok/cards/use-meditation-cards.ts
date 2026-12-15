"use client";

// 훈독을 마치고 남긴 카드 목록·건넴 (API-HD-108·110). 로그인한 사람만 부른다(키에 사용자 id).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { COLLECTIONS_KEY, MEDITATION_CARDS_KEY, meditationCardsKey } from "../query-keys";
import { meditationCardsAPI } from "./api";

export function useMeditationCards(userId: string | null) {
  return useQuery({
    queryKey: meditationCardsKey(userId),
    queryFn: () => meditationCardsAPI.list(),
    enabled: Boolean(userId),
    retry: 1,
  });
}

/** 건넴 표시(110). 처음 건넨 시각은 서버가 유지한다 */
export function useMarkMeditationShared() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: ["hoondok", "meditation-cards", "shared"],
    mutationFn: (recordId: string) => meditationCardsAPI.shared(recordId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: MEDITATION_CARDS_KEY });
      void queryClient.invalidateQueries({ queryKey: COLLECTIONS_KEY });
    },
  });
}
