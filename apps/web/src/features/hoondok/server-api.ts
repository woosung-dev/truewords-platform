import { createApiClient } from "@truewords/api-client-ts";
import { API_ORIGIN } from "@/lib/origins";

/**
 * 서버 컴포넌트·라우트 핸들러의 공개 읽기. API origin 에 쿠키 없이 직접 가고 캐시하지 않는다.
 * 백엔드가 멈춰도 화면이 매달리지 않게 timeoutMs 를 넘기면 던진다 — 폴백은 부르는 로더가 정한다.
 */
export function serverGet<T>(
  path: string,
  timeoutMs: number,
  fetchImpl: typeof globalThis.fetch = globalThis.fetch,
): Promise<T> {
  const { request } = createApiClient({ baseUrl: API_ORIGIN, fetch: fetchImpl });
  return request<T>(path, { cache: "no-store", signal: AbortSignal.timeout(timeoutMs) });
}
