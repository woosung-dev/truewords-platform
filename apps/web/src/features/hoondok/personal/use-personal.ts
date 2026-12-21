"use client";

// 맞춤 첫 말씀 훅. 답은 로그인이면 계정 값(account-personal.ts), 아니면 이 기기 값을 구독하고,
// 카드는 목록 전체(API-HD-054)를 받아 기기에서 고른다(고르기 계산은 서버로 옮기지 않는다).
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { CardPublic, TodayCardResponse } from "@truewords/api-client-ts/types";
import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { cardsAPI } from "../cards/api";
import { CARDS_LIST_KEY, CARDS_TODAY_KEY, weeklyBookmarkKey } from "../query-keys";
import { weekStartOf } from "../today";
import { useKstDate } from "../use-kst-date";
import { weeklyAPI } from "../weekly/api";
import { useWeeklyBookmark } from "../weekly/use-weekly";
import { clearPersonalAnswers, readPersonalLoadedUser, readPersonalRaw, savePersonalAnswers } from "./account-personal";
import { buildReason, FALLBACK_REASON, homeReason, type PersonalPick, pickPersonalCard } from "./pick";
import { type PersonalAnswers, parseAnswers, subscribePersonal } from "./storage";
import { parseWeeklyPick, readWeeklyPickRaw, subscribeWeeklyPick, writeWeeklyPick } from "./weekly-pick";

/** 지금 답. 로그인이면 계정(저장하면 서버로 보낸다), 아니면 이 기기. 저장은 `save`·`clear` 로만 한다. */
export function usePersonalAnswers() {
  // 서버 스냅샷은 "없음" — SSR 과 첫 렌더가 같다
  const raw = useSyncExternalStore(subscribePersonal, readPersonalRaw, () => "");
  const answers = useMemo(() => parseAnswers(raw), [raw]);
  return { answers, save: savePersonalAnswers, clear: clearPersonalAnswers };
}

/** 답 전체를 교체하는 화면은 현재 계정의 첫 동기화가 끝나야 수정할 수 있다. */
export function usePersonalLoaded(userId: string | undefined): boolean {
  const loadedUser = useSyncExternalStore(subscribePersonal, readPersonalLoadedUser, () => null);
  return !userId || loadedUser === userId;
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

export type WeeklyCardState<P> =
  | { status: "loading" }
  | { status: "error"; retry: () => void }
  | { status: "ready"; card: CardPublic | null; pick: P | null; reason: string; isFallback: boolean };

/** 계정에 넣는 고른 까닭의 종류(API-HD-135). 마음·관심 값은 서버에 보내지 않는다 */
export type WeeklyBasis = "jeongseong" | "woven" | "general";

/** 다른 기기에서 고른 장이라 이 기기에 그때의 까닭 문장이 없을 때 */
export const WEEK_REASON_JEONGSEONG = "정성 주제에 맞춰 골랐어요.";
export const WEEK_REASON_WOVEN = "지난주 엮은 주제에 맞춰 골랐어요.";
// [가정] 정성·엮은 주제가 없는 주는 "고른" 주체를 밝히지 않고 이번 주의 한 장이라고만 말한다
export const WEEK_REASON_GENERAL = "이번 주에 고른 한 장이에요.";

/**
 * 이번 주 말씀 카드 한 장(DEC-PWA-035·036). 주는 일요일 05시(KST)에 시작한다.
 * - 로그인: 원본은 계정(134). 이번 주 행이 있으면 그 장을 그대로 쓴다. 없으면 기기가 choose 로 골라 135 로 한 번 넣는다
 *   (지난주가 아직 정원에 안 꽂혔으면 꽂은 뒤에 넣는다 — 주일 홈이 먼저 지난주를 접는다). 134·135 가 실패하면 기기 고정으로 이어 간다.
 * - 비로그인: 이 기기 고정(weekly-pick.ts)이 원본이다.
 * 기기 고정은 이번 주 고정이 있고 그 장이 목록(또는 id 조회)에 있으면 그 장과 저장된 까닭을, 없으면 choose 로 고른다.
 * 고른 결과는 답·목록·로그인 확인이 모두 끝난 뒤에만 적는다 — 로딩 중 폴백 장으로 한 주가 굳지 않게.
 * lockable=false(질문 흐름 미리보기)면 고정을 읽지도 쓰지도 않는다. settled=false 면 읽기만 한다(호출자 쪽 입력 확인 중).
 * 답이 하나도 없어 오늘 편성 카드로 돌아간 장(0점 폴백)도 같은 주는 고정한다 — 처음 고른 답은 다음 주부터 담긴다.
 */
export function useWeeklyCard<P extends { card: CardPublic }>({
  lockable,
  settled,
  choose,
  reasonOf,
  basisOf,
}: {
  lockable: boolean;
  settled: boolean;
  /**
   * 렌더마다 새로 만들지 않게 호출자가 useCallback 으로 넘긴다. seed 는 이번 주 일요일(동점 순서 씨앗).
   * woven 은 지난주 엮은 날들의 주제(API-HD-134 `last_week_topics`) — 비로그인·134 실패면 [] 다.
   */
  choose: (cards: readonly CardPublic[], seed: string, woven: readonly string[]) => P | null;
  reasonOf: (pick: P | null) => string;
  basisOf: (pick: P | null) => WeeklyBasis;
}): WeeklyCardState<P> {
  const today = useKstDate();
  const weekStart = weekStartOf(today);
  const list = useCardList();
  const { user, isLoading, isError } = useCurrentUser();
  const loadedUser = useSyncExternalStore(subscribePersonal, readPersonalLoadedUser, () => null);
  const userId = user?.id ?? null;
  // 로그인 확인 중·오류면 어느 키인지 모른다 — 읽지도 쓰지도 않는다
  const known = lockable && !isLoading && !isError;
  const accountId = known ? userId : null;
  const server = useWeeklyBookmark(accountId, today);
  // 탭을 연 채 주가 바뀌면 지난 응답은 쓰지 않는다
  const week = server.data && server.data.this_week.week_start === weekStart ? server.data : undefined;
  const serverCard = week?.this_week.card ?? null;
  const wovenTopics = week?.last_week_topics ?? NO_TOPICS;
  const raw = useSyncExternalStore(
    subscribeWeeklyPick,
    () => (known ? readWeeklyPickRaw(userId) : ""),
    () => "",
  );
  const lock = useMemo(() => parseWeeklyPick(raw, weekStart), [raw, weekStart]);
  const inList = lock && list.data ? (list.data.find((c) => c.id === lock.cardId) ?? null) : null;
  const pick = useMemo(
    () => (list.data && !inList && !serverCard ? choose(list.data, weekStart, wovenTopics) : null),
    [list.data, inList, serverCard, choose, weekStart, wovenTopics],
  );
  // 고정한 장이 목록에 없으면(폴백으로 고정한 그날 편성 카드 등) id 로 한 번 찾는다
  const lockedById = useCardById(!serverCard && list.isSuccess && lock && !inList ? lock.cardId : null);
  const lockedCard = inList ?? (lock && lockedById.data?.id === lock.cardId ? lockedById.data : null);
  const todayCard = useTodayCard(list.isSuccess && !serverCard && !lockedCard && pick === null);

  let state: WeeklyCardState<P>;
  if (lockable && isLoading) state = { status: "loading" };
  else if (accountId && server.isPending) state = { status: "loading" };
  else if (serverCard) {
    const reason =
      lock?.cardId === serverCard.id
        ? lock.reason
        : week?.this_week.basis === "jeongseong"
          ? WEEK_REASON_JEONGSEONG
          : week?.this_week.basis === "woven"
            ? WEEK_REASON_WOVEN
            : WEEK_REASON_GENERAL;
    state = { status: "ready", card: serverCard, pick: null, reason, isFallback: reason === FALLBACK_REASON };
  } else if (list.isError) state = { status: "error", retry: () => void list.refetch() };
  else if (list.isPending) state = { status: "loading" };
  else if (lock && lockedCard)
    state = {
      status: "ready",
      card: lockedCard,
      pick: null,
      reason: lock.reason,
      isFallback: lock.reason === FALLBACK_REASON,
    };
  else if (lock && !inList && lockedById.isPending) state = { status: "loading" };
  else if (pick) state = { status: "ready", card: pick.card, pick, reason: reasonOf(pick), isFallback: false };
  else if (todayCard.isError) state = { status: "error", retry: () => void todayCard.refetch() };
  else if (todayCard.isPending) state = { status: "loading" };
  else state = { status: "ready", card: todayCard.data.card, pick: null, reason: reasonOf(null), isFallback: true };

  // 이 기기 고정은 고정과 다른 장을 보일 때만, 답이 확정됐을 때만 적는다(로그인은 이번 세션에 계정 답을 받은 뒤).
  // 계정 장을 그대로 보일 때는 답과 상관없이 그 장을 적는다(다음 진입 깜빡임·서버 실패 대비)
  const isAnswerSettled = userId === null || loadedUser === userId;
  const shown = state.status === "ready" ? state.card : null;
  const canWrite =
    known && shown !== null && lock?.cardId !== shown.id && (serverCard ? true : settled && isAnswerSettled);
  const writeCardId = canWrite ? (shown?.id ?? null) : null;
  const writeReason = canWrite && state.status === "ready" ? state.reason : null;
  // 종류도 함께 적는다 — 주일에 꽂은 뒤 늦게 넣을 때는 고른 결과(pick)가 이미 없다
  const writeBasis = state.status === "ready" && !serverCard ? basisOf(state.pick) : undefined;
  useEffect(() => {
    if (writeCardId === null || writeReason === null) return;
    writeWeeklyPick({ weekStart, cardId: writeCardId, reason: writeReason, basis: writeBasis }, userId);
  }, [writeCardId, writeReason, writeBasis, weekStart, userId]);

  // 계정에 이번 주 행이 없으면 고른 장을 한 번 넣는다. 지난주가 안 꽂혔으면(주일 아침) 꽂은 뒤에 넣는다. 실패하면 다시 보내지 않는다
  const queryClient = useQueryClient();
  const lastWeekOpen = week ? week.last_week.basis !== null && !week.last_week.pinned : true;
  const putCardId =
    accountId && week && week.this_week.basis === null && !lastWeekOpen && settled && isAnswerSettled && shown
      ? shown.id
      : null;
  const putBasis =
    putCardId && state.status === "ready"
      ? state.pick
        ? basisOf(state.pick)
        : ((lock?.cardId === putCardId ? lock.basis : undefined) ?? basisOf(null))
      : null;
  const attempted = useRef<string | null>(null);
  useEffect(() => {
    if (!accountId || putCardId === null || putBasis === null) return;
    const attempt = `${accountId}:${weekStart}:${putCardId}`;
    if (attempted.current === attempt) return;
    attempted.current = attempt;
    weeklyAPI.put({ card_id: putCardId, basis: putBasis }).then(
      (data) => queryClient.setQueryData(weeklyBookmarkKey(accountId, today), data),
      () => {
        // 기기 고정으로 이어 간다. 다음 진입 때 다시 넣는다
      },
    );
  }, [accountId, putCardId, putBasis, weekStart, today, queryClient]);

  return state;
}

/** 카드 한 장(API-HD-050). 고정한 장이 목록에서 빠졌는지 볼 때만 쓴다 */
function useCardById(id: string | null) {
  return useQuery({
    queryKey: [...CARDS_LIST_KEY, "one", id],
    queryFn: () => cardsAPI.get(id ?? ""),
    enabled: id !== null,
    retry: false,
    staleTime: 10 * 60_000,
  });
}

const NO_TOPICS: readonly string[] = [];

const generalBasis = (): WeeklyBasis => "general";

/**
 * 고른 답에 맞춘 카드 한 장. 겹치는 카드가 없으면 오늘 편성 카드 + FALLBACK_REASON.
 * 답(`input`)을 넘기면 저장값 대신 그 값으로 고른다(질문 흐름 안에서 아직 저장 전인 답) — 이때는 주 고정을 쓰지 않는다.
 * reason 은 미리보기(input)면 첫 말씀 문장(buildReason), 아니면 홈 까닭 줄(homeReason)이다 — 주 고정된 까닭을 그대로 그린다.
 */
export function usePersonalCard(input?: Pick<PersonalAnswers, "interests" | "moods">): PersonalCardState {
  const { answers } = usePersonalAnswers();
  const source = input ?? answers;
  const choose = useCallback(
    (cards: readonly CardPublic[], seed: string) => pickPersonalCard(cards, source, seed),
    [source],
  );
  return useWeeklyCard({
    lockable: !input,
    // 홈·/bookmark 는 정성 주제로 고른 장을 같은 키에 적는다(useThemeHomeCard).
    // 이 훅은 고정을 읽기만 해서 정성 주제 없이 고른 장이 주 고정으로 먼저 적히지 않게 한다
    settled: false,
    choose,
    reasonOf: input ? buildReason : homeReason,
    basisOf: generalBasis,
  });
}
