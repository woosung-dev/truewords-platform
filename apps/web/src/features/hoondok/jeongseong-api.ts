import type {
  JeongseongClosingDetail,
  JeongseongClosingInput,
  JeongseongClosingItem,
  JeongseongClosingListResponse,
  JeongseongClosingSaved,
  JeongseongCreate,
  JeongseongCurrentResponse,
  JeongseongPeriodResponse,
  JeongseongTodayResponse,
} from "@truewords/api-client-ts/types";
import { hoondokRequest as request } from "./api-client";

// 정성 기간 (API-HD-009). 브라우저에서 쿠키와 함께 /api/backend 프록시로 간다.
// POST·DELETE 에 필요한 X-Requested-With 는 createApiClient 의 transport 가 붙인다.
export type {
  JeongseongClosingDetail,
  JeongseongClosingInput,
  JeongseongClosingItem,
  JeongseongCreate,
  JeongseongCurrentResponse,
  JeongseongPeriodResponse,
};
export type JeongseongProgress = JeongseongPeriodResponse["progress"];
/** 막 마친 기간(마무리 카드용) — 완료한 날 수는 서버가 보내지 않는다. */
export type JeongseongLastEnded = NonNullable<JeongseongCurrentResponse["last_ended"]>;
export type JeongseongDuration = JeongseongCreate["duration_days"];

const PATH = "/hoondok/me/jeongseong";

export const jeongseongAPI = {
  today: () => request<JeongseongTodayResponse>(`${PATH}/today`, { cache: "no-store" }),
  /** 진행 중인 기간 + 진행률, 없으면 period null. 막 마친 기간은 last_ended. */
  current: () => request<JeongseongCurrentResponse>(PATH),
  /** 시작 — 201. 409 이미 진행 중 · 422 검증 · 401 미인증. */
  create: (body: JeongseongCreate) =>
    request<JeongseongPeriodResponse>(PATH, { method: "POST", body: JSON.stringify(body) }),
  /** 그만두기 — 204. 진행 중인 기간이 없으면 404 ApiError. */
  abandon: async (): Promise<void> => {
    await request<Record<string, never>>(PATH, { method: "DELETE" });
  },
  /** 맺은 정성 (API-HD-097~099). 본인만 읽는 기록이라 내용을 로그·오류 수집에 싣지 않는다. */
  closings: {
    /** 전부, 최근 맺은 순 */
    list: () => request<JeongseongClosingListResponse>(`${PATH}/closings`),
    /** 한 건 — 없는 기간·맺지 않은 기간은 404 ApiError */
    get: (periodId: string) => request<JeongseongClosingDetail>(`${PATH}/closings/${encodeURIComponent(periodId)}`),
    /** 맺기(덮어쓰기). 404 남의·없는 기간 · 409 끝나기 전(이른 맺기는 DELETE 먼저) · 422 받지 않은 장·글자 수·맺은 날 범위 */
    save: (periodId: string, body: JeongseongClosingInput) =>
      request<JeongseongClosingSaved>(`${PATH}/closings/${encodeURIComponent(periodId)}`, {
        method: "PUT",
        body: JSON.stringify(body),
      }),
  },
};
