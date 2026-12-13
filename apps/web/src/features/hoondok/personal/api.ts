import type { PersonalizationInput, PersonalizationResponse } from "@truewords/api-client-ts/types";
import { hoondokRequest as request } from "../api-client";

// 책갈피 개인화 (API-HD-093). 로그인 필수 — 브라우저에서 쿠키와 함께 /api/backend 프록시로 간다.
// X-Requested-With 와 credentials 는 createApiClient 의 transport 가 붙인다.
export type { PersonalizationInput, PersonalizationResponse };

export const personalizationAPI = {
  get: () => request<PersonalizationResponse>("/hoondok/me/personalization"),
  put: (body: PersonalizationInput) =>
    request<PersonalizationResponse>("/hoondok/me/personalization", { method: "PUT", body: JSON.stringify(body) }),
};
