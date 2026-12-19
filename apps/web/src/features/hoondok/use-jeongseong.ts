"use client";

import { type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@truewords/api-client-ts";
import { useCurrentUser } from "@/features/identity/use-current-user";
import {
  type JeongseongCreate,
  type JeongseongCurrentResponse,
  type JeongseongPeriodResponse,
  jeongseongAPI,
  officialJeongseongAPI,
} from "./jeongseong-api";
import { JEONGSEONG_KEY, OFFICIAL_JEONGSEONG_KEY, SUMMARY_KEY } from "./query-keys";
import { useKstDate } from "./use-kst-date";

/** GET 응답 전체(진행 중 기간 + 마친 기간). 401 은 "미인증(null)" — 비로그인 홈에서 조용히 지나간다. 5xx·네트워크는 error 로 남긴다. */
async function fetchJeongseongCurrent(): Promise<JeongseongCurrentResponse | null> {
  try {
    return await jeongseongAPI.current();
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}

function selectPeriod(data: JeongseongCurrentResponse | null): JeongseongPeriodResponse | null {
  return data?.period ?? null;
}

/** 두 훅이 같은 키·같은 요청을 나눠 쓴다 — 홈 카드와 정원이 함께 떠도 GET 은 한 번이다. */
function useJeongseongQuery<T>(isEnabled: boolean, select: (data: JeongseongCurrentResponse | null) => T) {
  const { user } = useCurrentUser();
  const date = useKstDate();
  return useQuery({
    queryKey: [...JEONGSEONG_KEY, user?.id ?? null, date],
    queryFn: fetchJeongseongCurrent,
    enabled: isEnabled,
    select,
  });
}

/** data = 진행 중인 기간 | null. 없음·미인증 둘 다 null 이며, 로그인 여부는 useCurrentUser 가 안다. */
export function useJeongseong(isEnabled: boolean) {
  return useJeongseongQuery(isEnabled, selectPeriod);
}

function selectCurrent(data: JeongseongCurrentResponse | null): JeongseongCurrentResponse {
  return { period: data?.period ?? null, last_ended: data?.last_ended ?? null, official: data?.official ?? null };
}

/** data = `{ period, last_ended, official }` — 홈 카드가 마무리 카드(last_ended)·함께하는 공식 정성까지 고를 때 쓴다. 미인증은 모두 null. */
export function useJeongseongCurrent(isEnabled: boolean) {
  return useJeongseongQuery(isEnabled, selectCurrent);
}

/** 정성이 바뀌면 홈 카드(정성)와 요약을 함께 다시 읽는다. */
function invalidateJeongseong(queryClient: QueryClient): void {
  void queryClient.invalidateQueries({ queryKey: JEONGSEONG_KEY });
  void queryClient.invalidateQueries({ queryKey: SUMMARY_KEY });
}

/** 401 신호 — 사람이 읽는 문구가 아니다. 호출자는 이 값을 받으면 onboardingHref(현재 경로) 로 보낸다. */
export const UNAUTHORIZED = "unauthorized";

/** 정성 시작 실패를 화면 문구로. 409 는 서버 문구 대신 고정 문구 — 시트 안내와 홈 카드가 같은 말을 한다. */
export function createErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return UNAUTHORIZED;
    if (error.status === 409) return "이미 진행 중인 정성이 있어요";
    if (error.status === 422) return "입력값을 확인해 주세요";
  }
  return "저장하지 못했어요. 잠시 뒤 다시 시도해 주세요";
}

/** 정성 시작 (201). 성공 시 정성·요약 캐시를 다시 읽는다. 실패 분류는 createErrorMessage. */
export function useCreateJeongseong() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: JeongseongCreate) => jeongseongAPI.create(body),
    onSuccess: () => invalidateJeongseong(queryClient),
  });
}

/** 지금 공식 정성 (API-HD-132). 비로그인도 읽는다. 날이 바뀌면(05시) 일차·상태가 달라져 날짜를 키에 넣는다. */
export function useOfficialJeongseong() {
  const date = useKstDate();
  return useQuery({
    queryKey: [...OFFICIAL_JEONGSEONG_KEY, date],
    queryFn: async () => (await officialJeongseongAPI.current()).official ?? null,
  });
}

/** 공식 정성 함께하기·그만하기 뒤에는 내 정성(칩)·요약·공개 참여 수를 함께 다시 읽는다. */
function invalidateOfficial(queryClient: QueryClient): void {
  invalidateJeongseong(queryClient);
  void queryClient.invalidateQueries({ queryKey: OFFICIAL_JEONGSEONG_KEY });
}

/** 함께하기 (201, 멱등). 401 은 호출자가 로그인으로 보낸다. */
export function useJoinOfficialJeongseong() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (officialId: string) => officialJeongseongAPI.join(officialId),
    onSuccess: () => invalidateOfficial(queryClient),
  });
}

/** 공식 정성 그만하기 (204). 404(이미 함께하지 않음)도 그만한 상태로 같게 본다. */
export function useLeaveOfficialJeongseong() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      try {
        await officialJeongseongAPI.leave();
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 404)) throw error;
      }
    },
    onSuccess: () => invalidateOfficial(queryClient),
  });
}

/** 그만두기 (204). 404(이미 없음)도 "없어진 상태" 로 같게 보고 캐시를 다시 읽는다. 403·5xx 는 error. */
export function useAbandonJeongseong() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      try {
        await jeongseongAPI.abandon();
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 404)) throw error;
      }
    },
    onSuccess: () => invalidateJeongseong(queryClient),
  });
}
