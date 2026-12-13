"use client";

// 방향 C 훅. 정성 상태(서버 + 이 기기 맺은 기록)와, 정성 주제가 들어간 책갈피 한 장 고르기.
import { useQuery } from "@tanstack/react-query";
import type { CardPublic, TodayCardResponse } from "@truewords/api-client-ts/types";
import { useMemo, useSyncExternalStore } from "react";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { cardsAPI } from "../cards/api";
import { pickThemedCard, type ThemedPick, themedReason } from "../personal/pick";
import { useCardList, usePersonalAnswers } from "../personal/use-personal";
import { CARDS_TODAY_KEY } from "../query-keys";
import { useJeongseongCurrent } from "../use-jeongseong";
import { useKstDate } from "../use-kst-date";
import { parseClosings, readClosingsRaw, subscribeClosings } from "./closings";
import { type ThemeOption, themePickInput } from "./theme";
import { type ThemeJeongseongState, themeJeongseongState } from "./theme-state";

/** 이 기기에 맺은 정성(최근 순). */
export function useClosings() {
  const raw = useSyncExternalStore(subscribeClosings, readClosingsRaw, () => "");
  return useMemo(() => parseClosings(raw), [raw]);
}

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
  const closings = useClosings();
  // 주제 배열이 렌더마다 새로 생기지 않게 — 책갈피 고르기(useThemedCard)가 이 값을 의존성으로 쓴다
  const ready = useMemo(() => themeJeongseongState(query.data, closings), [query.data, closings]);
  if (isLoading) return { state: null, isError: false, isLoggedIn: false };
  if (!user) return { state: { kind: "none", ended: null }, isError: false, isLoggedIn: false };
  if (query.isError) return { state: { kind: "none", ended: null }, isError: true, isLoggedIn: true };
  if (query.isPending) return { state: null, isError: false, isLoggedIn: true };
  return { state: ready, isError: false, isLoggedIn: true };
}

export type ThemedCardState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; card: CardPublic | null; pick: ThemedPick | null; reason: string };

/**
 * 나의 책갈피 한 장(로그인). 정성 주제(theme)가 있으면 그 주제로 먼저, 없거나 맞는 장이 없으면 요즘 마음·관심 주제(계정 값)로,
 * 그것도 없으면 그날 공통 카드 + FALLBACK_REASON. 고르기는 기기에서 하고 카드 요청에 선택값을 싣지 않는다.
 * 비로그인은 고르지 않는다(enabled=false) — 홈은 그날 공통 카드와 로그인 안내를 보인다.
 */
export function useThemedCard(theme: readonly ThemeOption[] | null, enabled = true): ThemedCardState {
  const today = useKstDate();
  const account = usePersonalAnswers();
  const answers = account.answers;
  const list = useCardList(enabled);
  const pick = useMemo(() => {
    if (!list.data) return null;
    return pickThemedCard(list.data, { ...answers, theme: theme ? themePickInput(theme) : null }, today);
  }, [list.data, answers, theme, today]);
  const needsFallback = enabled && list.isSuccess && !account.isLoading && pick === null;
  const todayCard = useQuery({
    queryKey: CARDS_TODAY_KEY,
    queryFn: async (): Promise<TodayCardResponse> => cardsAPI.today(),
    enabled: needsFallback,
    retry: false,
  });

  if (account.isLoading) return { status: "loading" };
  if (list.isError) return { status: "error" };
  if (list.isPending) return { status: "loading" };
  if (pick) return { status: "ready", card: pick.card, pick, reason: themedReason(pick) };
  if (todayCard.isError) return { status: "error" };
  if (todayCard.isPending) return { status: "loading" };
  return { status: "ready", card: todayCard.data.card, pick: null, reason: themedReason(null) };
}
