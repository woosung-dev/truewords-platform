import type {
  MeditationShareFeed,
  MeditationShareInput,
  MeditationShareItem,
  MyMeditationShare,
} from "@truewords/api-client-ts/types";
import { hoondokRequest as request } from "../../api-client";

// 훈독 나눔 (API-HD-087·088). 목록은 비로그인도 부르지만 오늘 네 단계를 마친 로그인 사용자에게만 글이 온다.
export type { MeditationShareFeed, MeditationShareInput, MeditationShareItem, MyMeditationShare };

export const shareAPI = {
  feed: (before?: string) =>
    request<MeditationShareFeed>(`/hoondok/meditate/shares${before ? `?before=${encodeURIComponent(before)}` : ""}`, {
      cache: "no-store",
    }),
  mine: () => request<MyMeditationShare>("/hoondok/me/meditate/share", { cache: "no-store" }),
  put: (input: MeditationShareInput) =>
    request<MyMeditationShare>("/hoondok/me/meditate/share", { method: "PUT", body: JSON.stringify(input) }),
  remove: () => request<void>("/hoondok/me/meditate/share", { method: "DELETE" }),
};
