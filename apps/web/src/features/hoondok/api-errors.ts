import { ApiError } from "@truewords/api-client-ts";

/** 다시 보내 볼 만한 실패. 409(날짜가 바뀜)·422(형식)는 다시 보내도 같다 */
export function isRetryable(error: unknown): boolean {
  if (!(error instanceof ApiError)) return true;
  return error.status >= 500 || error.status === 401 || error.status === 408 || error.status === 429;
}

/** 오류 응답의 error_code. 본문이 JSON 이 아니거나(프록시 오류 페이지 등) 모양이 다르면 null. */
export async function errorCode(response: Response): Promise<string | null> {
  try {
    const body: unknown = await response.json();
    if (body && typeof body === "object" && "error_code" in body && typeof body.error_code === "string")
      return body.error_code;
  } catch {
    // 본문 없음·JSON 아님
  }
  return null;
}
