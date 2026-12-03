import { ApiError } from "@/lib/api";

/** 등록·수정 실패 토스트 문구. 409 는 서버 문구를 그대로 쓴다. */
export function saveErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    if (err.status === 409) return err.message;
    if (err.status === 422) return "입력값을 확인해 주세요";
  }
  return fallback;
}
