import type {
  WeeklyBookmarkHistory,
  WeeklyBookmarkPick,
  WeeklyBookmarkResponse,
  WeeklyBookmarkWeek,
  WovenLine,
} from "@truewords/api-client-ts/types";
import { hoondokRequest } from "../api-client";

// 이번 주 말씀 카드 (API-HD-134~137·156). 화면 모델은 생성 SDK 타입 그대로다. 본인만 보는 값이라 로그인한 화면에서만 부른다.
export type { WeeklyBookmarkHistory, WeeklyBookmarkPick, WeeklyBookmarkResponse, WeeklyBookmarkWeek, WovenLine };

const PATH = "/hoondok/me/weekly-bookmark";

export const weeklyAPI = {
  get: () => hoondokRequest<WeeklyBookmarkResponse>(PATH),
  /** 이번 주 행이 없을 때만 넣는다(멱등). 이미 있으면 서버 값을 그대로 돌려준다 */
  put: (pick: WeeklyBookmarkPick) =>
    hoondokRequest<WeeklyBookmarkResponse>(PATH, { method: "PUT", body: JSON.stringify(pick) }),
  /** 지난주 책갈피를 정원에 꽂는다 */
  pin: () => hoondokRequest<WeeklyBookmarkResponse>(`${PATH}/pin`, { method: "POST" }),
  /** 이번 주 봉투를 열었다고 계정에 남긴다(멱등) */
  open: () => hoondokRequest<WeeklyBookmarkResponse>(`${PATH}/open`, { method: "POST" }),
  /** 정원 "지난 주들". before 는 이 주(week_start) 미만부터 */
  list: (before: string | null) =>
    hoondokRequest<WeeklyBookmarkHistory>(
      `/hoondok/me/weekly-bookmarks${before ? `?before=${encodeURIComponent(before)}` : ""}`,
    ),
};
