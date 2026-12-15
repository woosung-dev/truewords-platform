import type { PersonalAnswers as AccountAnswers, PersonalAnswersPut } from "@truewords/api-client-ts/types";
import { hoondokRequest as request } from "../api-client";

// 맞춤 첫 말씀 답 (API-HD-126~128). 로그인 필수. 신앙·마음 값이라 로그·오류 수집에 싣지 않는다.
// PUT·DELETE 의 X-Requested-With 는 SDK transport 가 붙인다.
export type { AccountAnswers, PersonalAnswersPut };

const PATH = "/hoondok/me/personal";

export const personalAPI = {
  get: () => request<AccountAnswers>(PATH, { cache: "no-store" }),
  /** 답 전체를 바꾼다. source=device 는 계정에 답이 없을 때만 들어간다(계정 값 우선) */
  put: (body: PersonalAnswersPut, keepalive = false) =>
    request<AccountAnswers>(PATH, { method: "PUT", body: JSON.stringify(body), keepalive }),
  clear: (keepalive = false) => request<void>(PATH, { method: "DELETE", keepalive }),
};
