"use client";

// 맞춤 첫 말씀 훅. 답은 로그인이면 계정 값(account-personal.ts), 아니면 이 기기 값을 구독하고,
// 카드는 목록 전체(API-HD-054)를 받아 기기에서 고른다(고르기 계산은 서버로 옮기지 않는다).
import { useQuery } from "@tanstack/react-query";
import type { CardPublic, TodayCardResponse } from "@truewords/api-client-ts/types";
import { useMemo, useSyncExternalStore } from "react";
import { cardsAPI } from "../cards/api";
import { CARDS_LIST_KEY, CARDS_TODAY_KEY } from "../query-keys";
import { useKstDate } from "../use-kst-date";
import { clearPersonalAnswers, readPersonalRaw, savePersonalAnswers } from "./account-personal";
import { buildReason, FALLBACK_REASON, type PersonalPick, pickPersonalCard } from "./pick";
import { type PersonalAnswers, parseAnswers, subscribePersonal } from "./storage";

/** 지금 답. 로그인이면 계정(저장하면 서버로 보낸다), 아니면 이 기기. 저장은 `save`·`clear` 로만 한다. */
export function usePersonalAnswers() {
  // 서버 스냅샷은 "없음" — SSR 과 첫 렌더가 같다
  const raw = useSyncExternalStore(subscribePersonal, readPersonalRaw, () => "");
  const answers = useMemo(() => parseAnswers(raw), [raw]);
  return { answers, save: savePersonalAnswers, clear: clearPersonalAnswers };
}

/** active 카드 전부. 사용자별 값이 아니라 오래 둔다. */
export function useCardList() {
  return useQuery({
    queryKey: CARDS_LIST_KEY,
    queryFn: async (): Promise<CardPublic[]> => (await cardsAPI.list()).items,
    retry: 1,
    staleTime: 10 * 60_000,
  });
}

/** 오늘 편성 카드(0점 폴백). words-card 와 같은 키라 캐시를 함께 쓴다. */
export function useTodayCard(enabled: boolean) {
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
 * 답(`input`)을 넘기면 저장값 대신 그 값으로 고른다(질문 흐름 안에서 아직 저장 전인 답).
 */
export function usePersonalCard(input?: Pick<PersonalAnswers, "interests" | "moods">): PersonalCardState {
  const today = useKstDate();
  const { answers } = usePersonalAnswers();
  const source = input ?? answers;
  const list = useCardList();
  const pick = useMemo(
    () => (list.data ? pickPersonalCard(list.data, source, today) : null),
    [list.data, source, today],
  );
  const needsFallback = list.isSuccess && pick === null;
  const todayCard = useTodayCard(needsFallback);

  if (list.isError) return { status: "error", retry: () => void list.refetch() };
  if (list.isPending) return { status: "loading" };
  if (pick) return { status: "ready", card: pick.card, reason: buildReason(pick), isFallback: false, pick };
  if (todayCard.isError) return { status: "error", retry: () => void todayCard.refetch() };
  if (todayCard.isPending) return { status: "loading" };
  return { status: "ready", card: todayCard.data.card, reason: FALLBACK_REASON, isFallback: true, pick: null };
}

/**
 * 답이 있을 때 홈 판이 그리는 카드. undefined = 아직 모름(스켈레톤), null = 카드 없음(서고 안내).
 * 목록을 못 받으면 오늘의 카드를 그대로 둔다. 받은 화면(/c/)도 홈과 같은 장인지 볼 때 이 판정을 쓴다.
 */
export function pickedHomeCard(
  state: PersonalCardState,
  todayCard: CardPublic | null | undefined,
): CardPublic | null | undefined {
  if (state.status === "loading") return undefined;
  if (state.status === "error") return todayCard;
  return state.card;
}
