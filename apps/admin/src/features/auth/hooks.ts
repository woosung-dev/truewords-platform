"use client";

import { useQuery } from "@tanstack/react-query";
import { authAPI } from "./api";

/** 현재 관리자 계정. AuthGuard 와 화면(설정 등)이 같은 키를 써서 요청은 한 번만 나간다. */
export function useMe() {
  // 401(미인증)과 일시 오류는 AuthGuard 가 구분해 처리하므로 자동 재시도하지 않는다.
  return useQuery({ queryKey: ["auth", "me"], queryFn: authAPI.me, retry: false });
}

/** viewer 는 보기만 한다. 화면에서 쓰기 버튼을 숨기는 데만 쓰고 최종 권한은 서버가 검사한다(role 은 대문자로 올 수 있다). */
export function useIsViewer() {
  const { data } = useMe();
  return data?.role.toLowerCase() === "viewer";
}
