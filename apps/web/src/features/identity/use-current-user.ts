"use client";

import { queryOptions, useQuery } from "@tanstack/react-query";
import { ApiError } from "@truewords/api-client-ts";
import { identityAPI } from "./api";
import type { HoondokUser } from "./types";

export const CURRENT_USER_KEY = ["hoondok", "me"] as const;

/** 401 은 "미인증(null)". 5xx·네트워크 단절은 error 로 남겨 오프라인을 미인증으로 오판하지 않는다. */
export async function fetchCurrentUser(): Promise<HoondokUser | null> {
  try {
    return (await identityAPI.me()).user;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}

/** /me 쿼리 정의. 같은 키를 보는 곳(prefs-sync)이 옵션을 함께 쓴다. */
export const currentUserQueryOptions = queryOptions({
  queryKey: CURRENT_USER_KEY,
  queryFn: fetchCurrentUser,
  retry: false,
  // 오류 화면 아래에 계정 구독이 다시 붙을 때마다 조회와 로딩 화면이 반복되지 않도록 한다.
  retryOnMount: false,
  staleTime: 5 * 60_000,
});

export function useCurrentUser() {
  const query = useQuery(currentUserQueryOptions);
  return { user: query.data ?? null, isLoading: query.isPending, isError: query.isError, refetch: query.refetch };
}
