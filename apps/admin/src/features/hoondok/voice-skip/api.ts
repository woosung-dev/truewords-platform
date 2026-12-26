import type {
  VoiceSkipBook,
  VoiceSkipBookItems,
  VoiceSkipBookWrite,
  VoiceSkipCounts,
  VoiceSkipItemResponse,
  VoiceSkipItemWrite,
  VoiceSkipOverview,
  VoiceSkipPreview,
  VoiceSkipPreviewInput,
} from "@truewords/api-client-ts/types";
import { fetchAPI } from "@/lib/api";
import { contentRightsKey } from "../rights-keys";

const BASE = "/admin/hoondok/voice-skip";

// 권리를 바꾸면 원문을 공개한 책도 바뀐다. 권리 접두사 아래에 두어 함께 무효화되게 한다.
export const voiceSkipKey = [...contentRightsKey, "voice-skip"] as const;
export const voiceSkipOverviewKey = [...voiceSkipKey, "overview"] as const;

/** 낭독 제외 항목 admin API (API-HD-157~164). */
export const voiceSkipAPI = {
  overview: () => fetchAPI<VoiceSkipOverview>(BASE),
  /** 항목마다 공개한 책 전체에서 찾은 곳. 책 글을 처음 받을 때는 몇 초 걸린다. */
  counts: () => fetchAPI<VoiceSkipCounts>(`${BASE}/counts`),
  book: (volume: string) => fetchAPI<VoiceSkipBookItems>(`${BASE}/book?volume=${encodeURIComponent(volume)}`),
  saveBook: (data: VoiceSkipBookWrite) =>
    fetchAPI<VoiceSkipBook>(`${BASE}/book`, { method: "PUT", body: JSON.stringify(data) }),
  createItem: (data: VoiceSkipItemWrite) =>
    fetchAPI<VoiceSkipItemResponse>(`${BASE}/items`, { method: "POST", body: JSON.stringify(data) }),
  updateItem: (id: string, data: VoiceSkipItemWrite) =>
    fetchAPI<VoiceSkipItemResponse>(`${BASE}/items/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  removeItem: (id: string) => fetchAPI<void>(`${BASE}/items/${id}`, { method: "DELETE" }),
  /** 저장하기 전에 달라지는 곳을 센다. 아무것도 바꾸지 않는다. */
  preview: (data: VoiceSkipPreviewInput) =>
    fetchAPI<VoiceSkipPreview>(`${BASE}/preview`, { method: "POST", body: JSON.stringify(data) }),
};
