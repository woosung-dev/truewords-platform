import { ApiError } from "@truewords/api-client-ts";
import type { AiDailyImage, AiDailyToday } from "@truewords/api-client-ts/types";
import { hoondokRequest as request } from "../api-client";

// 네 단계 훈독(새김 → 발견 → 적용 → 기도). 공개 콘텐츠라 로그인 없이 읽고, 사용자가 고르거나 적은 것은 서버로 보내지 않는다.
export type { AiDailyImage, AiDailyToday };

export const meditateAPI = {
  /** 오늘(KST) 공개된 콘텐츠. 공개분이 없거나 권리가 닫힌 날은 404 → null(쉬는 날). 그 밖의 실패는 그대로 던진다. */
  today: async (): Promise<AiDailyToday | null> => {
    try {
      return await request<AiDailyToday>("/hoondok/ai-daily/today", { cache: "no-store" });
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return null;
      throw error;
    }
  },
};
