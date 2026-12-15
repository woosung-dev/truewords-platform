"use client";

// 방향 C 훅. 정성 상태(서버 정성 + 계정에 맺은 기록)와, 정성 주제가 들어간 책갈피 한 장 고르기.
import { useQuery } from "@tanstack/react-query";
import type { CardPublic, TodayCardResponse } from "@truewords/api-client-ts/types";
import { useMemo } from "react";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { cardsAPI } from "../cards/api";
import { pickThemedCard, type ThemedPick, themedReason } from "../personal/pick";
import { useCardList, usePersonalAnswers } from "../personal/use-personal";
import { CARDS_TODAY_KEY } from "../query-keys";
import { useJeongseongCurrent } from "../use-jeongseong";
import { useKstDate } from "../use-kst-date";
import { type ThemeOption, themePickInput } from "./theme";
import { type ThemeJeongseongState, themeJeongseongState } from "./theme-state";
import { useJeongseongClosings } from "./use-closings";

const NO_CLOSINGS: never[] = [];

/**
 * 정성 상태. 계정·정성 조회가 끝나기 전에는 state 가 null 이다 — 시작 줄과 정성 줄이 번갈아 보이지 않게.
 * 비로그인은 정성이 없는 상태(none)다.
 */
export function useThemeJeongseong(): {
  state: ThemeJeongseongState | null;
  isError: boolean;
  isLoggedIn: boolean;
} {
  const { user, isLoading } = useCurrentUser();
  const query = useJeongseongCurrent(Boolean(user));
  const closingsQuery = useJeongseongClosings(user);
  // [가정] 맺은 목록을 못 읽으면 맺은 것이 없다고 본다 — 정성 화면 전체를 오류로 막지 않는다
  const closings = closingsQuery.data ?? NO_CLOSINGS;
  // 주제 배열이 렌더마다 새로 생기지 않게 — 책갈피 고르기(useThemedCard)가 이 값을 의존성으로 쓴다
  const ready = useMemo(() => themeJeongseongState(query.data, closings), [query.data, closings]);
  if (isLoading) return { state: null, isError: false, isLoggedIn: false };
  if (!user) return { state: { kind: "none", ended: null }, isError: false, isLoggedIn: false };
  if (query.isError) return { state: { kind: "none", ended: null }, isError: true, isLoggedIn: true };
  // 맺은 목록이 오기 전에는 판단하지 않는다 — 맺은 정성이 잠깐 "맺기 전"으로 보이지 않게
  if (query.isPending || closingsQuery.isPending) return { state: null, isError: false, isLoggedIn: true };
  return { state: ready, isError: false, isLoggedIn: true };
}

export type ThemedCardState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; card: CardPublic | null; pick: ThemedPick | null; reason: string };

/**
 * 나의 책갈피 한 장. 정성 주제(theme)가 있으면 그 주제로 먼저, 없거나 맞는 장이 없으면 요즘 마음·관심 주제로,
 * 그것도 없으면 그날 공통 카드 + FALLBACK_REASON. 고르기는 기기 안에서 한다(답은 로그인이면 계정에 저장).
 */
export function useThemedCard(theme: readonly ThemeOption[] | null): ThemedCardState {
  const today = useKstDate();
  const { answers } = usePersonalAnswers();
  const list = useCardList();
  const pick = useMemo(() => {
    if (!list.data) return null;
    return pickThemedCard(list.data, { ...answers, theme: theme ? themePickInput(theme) : null }, today);
  }, [list.data, answers, theme, today]);
  const needsFallback = list.isSuccess && pick === null;
  const todayCard = useQuery({
    queryKey: CARDS_TODAY_KEY,
    queryFn: async (): Promise<TodayCardResponse> => cardsAPI.today(),
    enabled: needsFallback,
    retry: false,
  });

  if (list.isError) return { status: "error" };
  if (list.isPending) return { status: "loading" };
  if (pick) return { status: "ready", card: pick.card, pick, reason: themedReason(pick) };
  if (todayCard.isError) return { status: "error" };
  if (todayCard.isPending) return { status: "loading" };
  return { status: "ready", card: todayCard.data.card, pick: null, reason: themedReason(null) };
}

/**
 * 방향 C 홈 판의 고르기: 진행 중인 정성(맺지 않은 것)이 있으면 그 주제로 한 장을 고른다.
 * card — undefined = 아직 모름(스켈레톤), null = 카드 없음(서고 안내). 고른 장을 못 받으면 오늘의 카드를 둔다.
 * 받은 화면(/c/)도 홈과 같은 장인지 볼 때 이 훅을 쓴다.
 */
export function useThemeHomeCard(todayCard: CardPublic | null | undefined) {
  const { state } = useThemeJeongseong();
  const active = state?.kind === "active" && !state.isClosed ? state : null;
  const picked = useThemedCard(active ? active.theme : null);
  const card =
    state === null || picked.status === "loading" ? undefined : picked.status === "ready" ? picked.card : todayCard;
  return { card, active, picked };
}
