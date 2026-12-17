"use client";

// 방향 C 훅. 정성 상태(서버 정성 + 계정에 마친 기록)와, 정성 주제가 들어간 책갈피 한 장 고르기.
import type { CardPublic } from "@truewords/api-client-ts/types";
import { useCallback, useMemo } from "react";
import { useCurrentUser } from "@/features/identity/use-current-user";
import type { JeongseongOfficialPeriod } from "../jeongseong-api";
import { pickThemedCard, type ThemedPick, themedReason } from "../personal/pick";
import { usePersonalAnswers, useWeeklyCard, type WeeklyBasis } from "../personal/use-personal";
import { useJeongseongCurrent } from "../use-jeongseong";
import { type ThemeOption, themePickInput } from "./theme";
import { type ThemeJeongseongState, themeJeongseongState } from "./theme-state";
import { useJeongseongClosings } from "./use-closings";

const NO_CLOSINGS: never[] = [];

/**
 * 정성 상태. 계정·정성 조회가 끝나기 전에는 state 가 null 이다 — 시작 줄과 정성 줄이 번갈아 보이지 않게.
 * 비로그인은 정성이 없는 상태(none)다. official = 함께하는 공식 정성(개인 정성과 따로 간다), 없거나 모르면 null.
 * officialToClose = 오늘이 마지막 날이고 아직 마치지 않은 공식 정성(마친 날 감사 계기, DEC-PWA-042), 아니면 null.
 */
export function useThemeJeongseong(): {
  state: ThemeJeongseongState | null;
  isError: boolean;
  isLoggedIn: boolean;
  official: JeongseongOfficialPeriod | null;
  officialToClose: JeongseongOfficialPeriod | null;
} {
  const { user, isLoading } = useCurrentUser();
  const query = useJeongseongCurrent(Boolean(user));
  const closingsQuery = useJeongseongClosings(user);
  // [가정] 마친 목록을 못 읽으면 마친 것이 없다고 본다 — 정성 화면 전체를 오류로 막지 않는다
  const closings = closingsQuery.data ?? NO_CLOSINGS;
  // 주제 배열이 렌더마다 새로 생기지 않게 — 책갈피 고르기(useThemedCard)가 이 값을 의존성으로 쓴다
  const ready = useMemo(() => themeJeongseongState(query.data, closings), [query.data, closings]);
  const none = { official: null, officialToClose: null };
  if (isLoading) return { state: null, isError: false, isLoggedIn: false, ...none };
  if (!user) return { state: { kind: "none", ended: null }, isError: false, isLoggedIn: false, ...none };
  if (query.isError) return { state: { kind: "none", ended: null }, isError: true, isLoggedIn: true, ...none };
  // 마친 목록이 오기 전에는 판단하지 않는다 — 마친 정성이 잠깐 "마치기 전"으로 보이지 않게
  if (query.isPending || closingsQuery.isPending) return { state: null, isError: false, isLoggedIn: true, ...none };
  const official = query.data?.official ?? null;
  // 공식 정성은 끝난 다음 날 서버가 저절로 마친다 — 마치기 화면은 마지막 날(today_day = 기간)에만 연다
  const isOfficialLastDay =
    official !== null &&
    official.today_day === official.duration_days &&
    !closings.some((r) => r.period_id === official.id);
  return {
    state: ready,
    isError: false,
    isLoggedIn: true,
    official,
    officialToClose: isOfficialLastDay ? official : null,
  };
}

/** 개인 정성 주제로 고른 장만 jeongseong, 지난주 엮은 주제로 고른 장은 woven 이다(공식 정성은 고르기에 쓰지 않는다) */
const themedBasis = (pick: ThemedPick | null): WeeklyBasis =>
  pick?.source === "jeongseong" ? "jeongseong" : pick?.source === "woven" ? "woven" : "general";

export type ThemedCardState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; card: CardPublic | null; pick: ThemedPick | null; reason: string };

/**
 * 나의 책갈피 한 장. 정성 주제(theme)가 있으면 그 주제로 먼저, 없거나 맞는 장이 없으면 지난주 엮은 주제로, 그다음 요즘 마음·관심 주제로,
 * 그것도 없으면 그날 공통 카드 + FALLBACK_REASON. 고르기는 기기 안에서 한다(답은 로그인이면 계정에 저장).
 * 같은 주에는 처음 고른 장을 그대로 둔다(useWeeklyCard). theme 이 undefined 면 정성을 아직 모르는 것이라 고정을 적지 않는다.
 */
export function useThemedCard(theme: readonly ThemeOption[] | null | undefined): ThemedCardState {
  const { answers } = usePersonalAnswers();
  const choose = useCallback(
    (cards: readonly CardPublic[], seed: string, woven: readonly string[]) =>
      pickThemedCard(cards, { ...answers, theme: theme ? themePickInput(theme) : null, woven }, seed),
    [answers, theme],
  );
  const state = useWeeklyCard({
    lockable: true,
    settled: theme !== undefined,
    choose,
    reasonOf: themedReason,
    basisOf: themedBasis,
  });
  if (state.status === "error") return { status: "error" };
  if (state.status === "loading") return state;
  return { status: "ready", card: state.card, pick: state.pick, reason: state.reason };
}

/**
 * 방향 C 홈 판의 고르기: 진행 중인 정성(마치지 않은 것)이 있으면 그 주제로 한 장을 고른다.
 * card — undefined = 아직 모름(스켈레톤), null = 카드 없음(서고 안내). 고른 장을 못 받으면 오늘의 카드를 둔다.
 * 받은 화면(/c/)도 홈과 같은 장인지 볼 때 이 훅을 쓴다.
 */
export function useThemeHomeCard(todayCard: CardPublic | null | undefined) {
  const { state, isError, officialToClose } = useThemeJeongseong();
  const active = state?.kind === "active" && !state.isClosed ? state : null;
  // 정성 조회 중(state null)이나 조회 실패면 undefined — 정성 주제를 모르는 채로 오늘 장을 고정하지 않게
  const picked = useThemedCard(state === null || isError ? undefined : active ? active.theme : null);
  const card =
    state === null || picked.status === "loading" ? undefined : picked.status === "ready" ? picked.card : todayCard;
  return { card, active, picked, officialToClose };
}
