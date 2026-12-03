import type { AiDailyImage, AiDailyToday } from "@truewords/api-client-ts/types";
import { hoondokRequest as request } from "../api-client";

// 네 단계 훈독(새김 → 발견 → 적용 → 기도). 공개 콘텐츠라 로그인 없이 읽고, 사용자가 고르거나 적은 것은 서버로 보내지 않는다(마친 사실만 미션 완료로 보낸다).
export type { AiDailyImage, AiDailyToday };

export const meditateAPI = {
  /** 오늘(KST) 공개된 콘텐츠. 공개분이 없거나 권리가 닫힌 날은 서버가 null(쉬는 날)을 준다. 실패는 그대로 던진다. */
  today: async (): Promise<AiDailyToday | null> =>
    (await request<AiDailyToday | null>("/hoondok/ai-daily/today", { cache: "no-store" })) ?? null,
};
