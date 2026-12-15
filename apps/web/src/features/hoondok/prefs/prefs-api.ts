import type { UserPrefs, UserPrefsPatch } from "@truewords/api-client-ts/types";
import { hoondokRequest as request } from "../api-client";

// 화면 설정 (API-HD-120·121). 로그인 필수. PATCH 의 X-Requested-With 는 SDK transport 가 붙인다.
export const prefsAPI = {
  get: () => request<UserPrefs>("/hoondok/me/prefs", { cache: "no-store" }),
  /** 보낸 칸만 바꾼다. source=device 는 기기 값 올리기(서버 값을 먼저 둔다). keepalive 는 페이지를 떠나는 순간 보내기용 */
  patch: (body: UserPrefsPatch, keepalive = false) =>
    request<UserPrefs>("/hoondok/me/prefs", { method: "PATCH", body: JSON.stringify(body), keepalive }),
};
