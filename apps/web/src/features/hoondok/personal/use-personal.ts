"use client";

// 맞춤 책갈피 훅. 관심 주제·요즘 마음은 계정(API-HD-093)에서 읽고 쓰고, 카드는 목록 전체(API-HD-054)를 받아 기기에서 고른다.
// 비로그인은 고를 수 없다 — 답은 늘 빈 값이고 고르는 화면은 로그인 안내를 보인다.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CardPublic, PersonalizationInput, TodayCardResponse } from "@truewords/api-client-ts/types";
import { useMemo } from "react";
import { isDeviceOwnedBy } from "@/features/identity/device-owner";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { cardsAPI } from "../cards/api";
import { CARDS_LIST_KEY, CARDS_TODAY_KEY, personalizationKey } from "../query-keys";
import { useKstDate } from "../use-kst-date";
import { type PersonalizationResponse, personalizationAPI } from "./api";
import { buildReason, FALLBACK_REASON, type PersonalPick, pickPersonalCard } from "./pick";
import {
  clearLegacyAnswers,
  EMPTY_ANSWERS,
  hasAnswers,
  normalizeAnswers,
  type PersonalAnswers,
  readLegacyAnswers,
} from "./storage";

export type AccountAnswers = {
  answers: PersonalAnswers;
  /** 계정에 한 번이라도 저장했는가. 없으면(null) 아직 고른 적이 없는 계정이다 */
  updatedAt: string | null;
};

function toAccount(response: PersonalizationResponse): AccountAnswers {
  return { answers: normalizeAnswers(response), updatedAt: response.updated_at ?? null };
}

function toInput(answers: PersonalAnswers): PersonalizationInput {
  // normalizeAnswers 가 선택지 id 만 남긴다 — 서버도 같은 목록으로 다시 검사한다
  return normalizeAnswers(answers) as PersonalizationInput;
}

/**
 * 계정 값 읽기 + 예전 기기 값 한 번 옮기기.
 * - 계정에 저장한 적이 없고(updated_at=null) 이 기기에 이 계정의 예전 답이 있으면 한 번 올린다.
 * - 계정에 값이 있으면 계정 값을 따른다.
 * - 어느 쪽이든 그 뒤 기기 키를 지운다. 올리기가 실패하면 지우지 않고 다음 조회에서 다시 한다.
 * 기기 주인이 이 계정이 아니면 올리지 않는다 — 다른 계정의 기록이다. 로그인 직후 claimDeviceForUser 가 주인이 다른 기록을
 * 먼저 지우고 주인을 이 계정으로 적으므로, 여기까지 남은 값은 이 계정의 것(또는 이 기기에서 막 만든 새 계정의 둘러보기 값)이다.
 */
export async function loadAccountAnswers(userId: string): Promise<AccountAnswers> {
  const account = toAccount(await personalizationAPI.get());
  const legacy = readLegacyAnswers();
  if (legacy === null) return account;
  let result = account;
  if (account.updatedAt === null && hasAnswers(legacy) && isDeviceOwnedBy(userId)) {
    result = toAccount(await personalizationAPI.put(toInput(legacy)));
  }
  clearLegacyAnswers();
  return result;
}

/** 계정에 저장된 답. 저장은 `save`(전체 교체 PUT)로만 한다. */
export function usePersonalAnswers() {
  const { user, isLoading: isUserLoading } = useCurrentUser();
  const userId = user?.id ?? null;
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: personalizationKey(userId ?? ""),
    queryFn: () => loadAccountAnswers(userId ?? ""),
    enabled: userId !== null,
    retry: 1,
    staleTime: 5 * 60_000,
  });
  const mutation = useMutation({
    mutationFn: async (next: PersonalAnswers) => toAccount(await personalizationAPI.put(toInput(next))),
    onSuccess: (saved) => {
      if (userId) queryClient.setQueryData(personalizationKey(userId), saved);
    },
  });
  return {
    answers: query.data?.answers ?? EMPTY_ANSWERS,
    isLoggedIn: userId !== null,
    /** 계정 확인이나 계정 값 읽기가 끝나지 않았다 — 고르는 화면·맞춘 장을 아직 그리지 않는다 */
    isLoading: isUserLoading || (userId !== null && query.isPending),
    isError: query.isError,
    retry: () => void query.refetch(),
    save: mutation.mutateAsync,
    isSaving: mutation.isPending,
  };
}

/** active 카드 전부. 사용자별 값이 아니라 오래 둔다. */
export function useCardList(enabled = true) {
  return useQuery({
    queryKey: CARDS_LIST_KEY,
    queryFn: async (): Promise<CardPublic[]> => (await cardsAPI.list()).items,
    enabled,
    retry: 1,
    staleTime: 10 * 60_000,
  });
}

/** 오늘 편성 카드(0점 폴백). words-card 와 같은 키라 캐시를 함께 쓴다. */
function useTodayCard(enabled: boolean) {
  return useQuery({
    queryKey: CARDS_TODAY_KEY,
    queryFn: async (): Promise<TodayCardResponse> => cardsAPI.today(),
    enabled,
    retry: false,
  });
}

export type PersonalCardState =
  | { status: "loading" }
  | { status: "error"; retry: () => void }
  | {
      status: "ready";
      /** 풀이 비었고 오늘 카드도 없으면 null */
      card: CardPublic | null;
      reason: string;
      /** 겹치는 카드가 없어 오늘 편성 카드로 돌아갔는가 */
      isFallback: boolean;
      pick: PersonalPick | null;
    };

/**
 * 고른 답에 맞춘 카드 한 장. 겹치는 카드가 없으면 오늘 편성 카드 + FALLBACK_REASON.
 * 답(`input`)을 넘기면 계정 값 대신 그 값으로 고른다(질문 흐름 안에서 막 고른 답).
 */
export function usePersonalCard(input?: PersonalAnswers): PersonalCardState {
  const today = useKstDate();
  const account = usePersonalAnswers();
  const source = input ?? account.answers;
  const isWaiting = !input && account.isLoading;
  const list = useCardList();
  const pick = useMemo(
    () => (list.data ? pickPersonalCard(list.data, source, today) : null),
    [list.data, source, today],
  );
  const needsFallback = list.isSuccess && !isWaiting && pick === null;
  const todayCard = useTodayCard(needsFallback);

  if (isWaiting) return { status: "loading" };
  if (list.isError) return { status: "error", retry: () => void list.refetch() };
  if (list.isPending) return { status: "loading" };
  if (pick) return { status: "ready", card: pick.card, reason: buildReason(pick), isFallback: false, pick };
  if (todayCard.isError) return { status: "error", retry: () => void todayCard.refetch() };
  if (todayCard.isPending) return { status: "loading" };
  return { status: "ready", card: todayCard.data.card, reason: FALLBACK_REASON, isFallback: true, pick: null };
}
