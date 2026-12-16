"use client";

// 맞춤 첫 말씀 훅. 답은 로그인이면 계정 값(account-personal.ts), 아니면 이 기기 값을 구독하고,
// 카드는 목록 전체(API-HD-054)를 받아 기기에서 고른다(고르기 계산은 서버로 옮기지 않는다).
import { useQuery } from "@tanstack/react-query";
import type { CardPublic, TodayCardResponse } from "@truewords/api-client-ts/types";
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { cardsAPI } from "../cards/api";
import { isHoondokJeongseongThemeEnabled } from "../flag";
import { CARDS_LIST_KEY, CARDS_TODAY_KEY } from "../query-keys";
import { useKstDate } from "../use-kst-date";
import { clearPersonalAnswers, readPersonalLoadedUser, readPersonalRaw, savePersonalAnswers } from "./account-personal";
import { parseDailyPick, readDailyPickRaw, subscribeDailyPick, writeDailyPick } from "./daily-pick";
import { buildReason, FALLBACK_REASON, homeReason, type PersonalPick, pickPersonalCard } from "./pick";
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
      /** 오늘 고정된 장을 다시 보일 때는 null(그때의 까닭은 reason 에 있다) */
      pick: PersonalPick | null;
    };

type DailyCardState<P> =
  | { status: "loading" }
  | { status: "error"; retry: () => void }
  | { status: "ready"; card: CardPublic | null; pick: P | null; reason: string; isFallback: boolean };

/**
 * 나의 책갈피 하루 고정(D-Q15). 오늘(KST 05시 경계) 고정이 있고 그 장이 목록(또는 오늘 편성 카드)에 있으면 그 장과 저장된 까닭을,
 * 없으면 choose 로 고른다. 고른 결과는 답·목록·로그인 확인이 모두 끝난 뒤에만 적는다 — 로딩 중 폴백 장으로 하루가 굳지 않게.
 * lockable=false(질문 흐름 미리보기)면 고정을 읽지도 쓰지도 않는다. settled=false 면 읽기만 한다(호출자 쪽 입력 확인 중).
 * [가정] 고른 답이 하나도 없으면(hasInput=false) 적지 않는다 — 처음 고른 답은 그날 바로 장을 고르게.
 */
export function useDailyCard<P extends { card: CardPublic }>({
  lockable,
  settled,
  hasInput,
  choose,
  reasonOf,
}: {
  lockable: boolean;
  settled: boolean;
  hasInput: boolean;
  /** 렌더마다 새로 만들지 않게 호출자가 useCallback 으로 넘긴다 */
  choose: (cards: readonly CardPublic[], today: string) => P | null;
  reasonOf: (pick: P | null) => string;
}): DailyCardState<P> {
  const today = useKstDate();
  const list = useCardList();
  const { user, isLoading, isError } = useCurrentUser();
  const loadedUser = useSyncExternalStore(subscribePersonal, readPersonalLoadedUser, () => null);
  const userId = user?.id ?? null;
  // 로그인 확인 중·오류면 어느 키인지 모른다 — 읽지도 쓰지도 않는다
  const known = lockable && !isLoading && !isError;
  const raw = useSyncExternalStore(
    subscribeDailyPick,
    () => (known ? readDailyPickRaw(userId) : ""),
    () => "",
  );
  const lock = useMemo(() => parseDailyPick(raw, today), [raw, today]);
  const inList = lock && list.data ? (list.data.find((c) => c.id === lock.cardId) ?? null) : null;
  const pick = useMemo(
    () => (list.data && !inList ? choose(list.data, today) : null),
    [list.data, inList, choose, today],
  );
  // 폴백으로 고정한 오늘 편성 카드는 목록에 없을 수 있어 오늘 카드도 본다
  const todayCard = useTodayCard(list.isSuccess && !inList && (pick === null || lock !== null));
  const lockedCard =
    inList ?? (lock && todayCard.data?.card?.id === lock.cardId ? (todayCard.data.card ?? null) : null);

  let state: DailyCardState<P>;
  if (lockable && isLoading) state = { status: "loading" };
  else if (list.isError) state = { status: "error", retry: () => void list.refetch() };
  else if (list.isPending) state = { status: "loading" };
  else if (lock && lockedCard)
    state = {
      status: "ready",
      card: lockedCard,
      pick: null,
      reason: lock.reason,
      isFallback: lock.reason === FALLBACK_REASON,
    };
  else if (lock && !inList && todayCard.isPending) state = { status: "loading" };
  else if (pick) state = { status: "ready", card: pick.card, pick, reason: reasonOf(pick), isFallback: false };
  else if (todayCard.isError) state = { status: "error", retry: () => void todayCard.refetch() };
  else if (todayCard.isPending) state = { status: "loading" };
  else state = { status: "ready", card: todayCard.data.card, pick: null, reason: reasonOf(null), isFallback: true };

  // 고정된 장을 보이는 중이 아니고, 답이 확정됐을 때만 적는다(로그인은 이번 세션에 계정 답을 받은 뒤)
  const isAnswerSettled = userId === null || loadedUser === userId;
  const toWrite =
    known && settled && hasInput && isAnswerSettled && !(lock && lockedCard) && state.status === "ready" && state.card
      ? { cardId: state.card.id, reason: state.reason }
      : null;
  const writeCardId = toWrite?.cardId ?? null;
  const writeReason = toWrite?.reason ?? null;
  useEffect(() => {
    if (writeCardId === null || writeReason === null) return;
    writeDailyPick({ date: today, cardId: writeCardId, reason: writeReason }, userId);
  }, [writeCardId, writeReason, today, userId]);

  return state;
}

/**
 * 고른 답에 맞춘 카드 한 장. 겹치는 카드가 없으면 오늘 편성 카드 + FALLBACK_REASON.
 * 답(`input`)을 넘기면 저장값 대신 그 값으로 고른다(질문 흐름 안에서 아직 저장 전인 답) — 이때는 하루 고정을 쓰지 않는다.
 * reason 은 미리보기(input)면 첫 말씀 문장(buildReason), 아니면 홈 까닭 줄(homeReason)이다 — 홈이 하루 고정된 까닭을 그대로 그린다.
 */
export function usePersonalCard(input?: Pick<PersonalAnswers, "interests" | "moods">): PersonalCardState {
  const { answers } = usePersonalAnswers();
  const source = input ?? answers;
  const choose = useCallback(
    (cards: readonly CardPublic[], today: string) => pickPersonalCard(cards, source, today),
    [source],
  );
  return useDailyCard({
    lockable: !input,
    // 정성 홈(방향 C)은 정성 주제로 고른 장을 같은 키에 적는다. 그 빌드에서 /bookmark 는 고정을 읽기만 해서
    // 정성 주제 없이 고른 장이 하루 고정으로 먼저 적히지 않게 한다
    settled: !isHoondokJeongseongThemeEnabled(),
    hasInput: source.interests.length > 0 || source.moods.length > 0,
    choose,
    reasonOf: input ? buildReason : homeReason,
  });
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
