import type {
  AiDailyImage,
  AiDailyToday,
  MeditationDay,
  MeditationHistory,
  MeditationHistoryItem,
  MeditationProgress,
  MeditationRecord,
  MeditationRecordInput,
  MeditationRecordSaved,
  MyMeditationRecord,
} from "@truewords/api-client-ts/types";
import { hoondokRequest as request } from "../api-client";

// 네 단계 훈독(새김 → 발견 → 적용 → 기도). 콘텐츠는 공개라 로그인 없이 읽는다.
// 로그인한 사람의 진행(밑줄·고른 답·적은 글)은 계정 기록(API-HD-094)에 둔다 — 본인만 읽는다.
export type {
  AiDailyImage,
  AiDailyToday,
  MeditationDay,
  MeditationHistory,
  MeditationHistoryItem,
  MeditationProgress,
  MeditationRecord,
  MeditationRecordInput,
  MeditationRecordSaved,
  MyMeditationRecord,
};

export const meditateAPI = {
  /** 오늘(KST) 공개된 콘텐츠. 공개분이 없거나 권리가 닫힌 날은 서버가 null(쉬는 날)을 준다. 실패는 그대로 던진다. */
  today: async (): Promise<AiDailyToday | null> =>
    (await request<AiDailyToday | null>("/hoondok/ai-daily/today", { cache: "no-store" })) ?? null,
};

/** 오늘 편성 글에 대한 내 네 단계 훈독 기록 (API-HD-094). 로그인 필수 */
export const recordAPI = {
  mine: () => request<MyMeditationRecord>("/hoondok/me/meditate/record", { cache: "no-store" }),
  /** 오늘 글이 아니면 409, 형식이 틀리면 422. X-Requested-With 는 SDK transport 가 붙인다.
   *  keepalive 는 창을 닫는 순간의 저장도 끝까지 나가게 한다 */
  put: (input: MeditationRecordInput) =>
    request<MeditationRecordSaved>("/hoondok/me/meditate/record", {
      method: "PUT",
      body: JSON.stringify(input),
      keepalive: true,
    }),
};

/** 지난 네 단계 훈독 — 마친 기록만 (API-HD-095·096). 로그인 필수이고 본인 것만 읽는다 */
export const pastAPI = {
  /** 날짜 내림차순 한 쪽. before 는 그 날짜 미만(다음 쪽은 받은 next_before 를 넘긴다) */
  list: (before: string | null, limit = 30) => {
    const params = new URLSearchParams({ limit: String(limit) });
    if (before) params.set("before", before);
    return request<MeditationHistory>(`/hoondok/me/meditate/records?${params}`, { cache: "no-store" });
  },
  /** 그날 하루. 없거나 마치지 않았으면 404 */
  day: (openDate: string) =>
    request<MeditationDay>(`/hoondok/me/meditate/records/${encodeURIComponent(openDate)}`, { cache: "no-store" }),
};
