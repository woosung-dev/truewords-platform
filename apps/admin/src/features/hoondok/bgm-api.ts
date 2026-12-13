import type { BgmTrackAdmin, BgmTrackAdminListResponse, BgmTrackUpdate } from "@truewords/api-client-ts/types";
import { fetchAPI } from "@/lib/api";

// 훈독 배경음 관리 (API-HD-085·086). 모든 훈독이 같은 목록을 쓴다 — 말씀마다 따로 두지 않는다.
export type { BgmTrackAdmin };

export const BGM_KEY = ["admin", "hoondok", "bgm"] as const;
export const BGM_TITLE_MAX = 40;
export const BGM_DESCRIPTION_MAX = 120;
export const BGM_IMAGE_ACCEPT = "image/png,image/jpeg,image/webp";
export const BGM_AUDIO_ACCEPT = "audio/mpeg,audio/mp4,audio/x-m4a,audio/aac,audio/ogg,audio/wav,.mp3,.m4a,.ogg,.wav";

const BASE = "/admin/hoondok/bgm/tracks";
const json = (method: string, body?: unknown) => ({
  method,
  body: body === undefined ? undefined : JSON.stringify(body),
});

export const bgmAPI = {
  list: async () => (await fetchAPI<BgmTrackAdminListResponse>(BASE)).items,
  create: (input: { title: string; description: string; isActive: boolean; image: File; audio: File }) => {
    const form = new FormData();
    form.append("title", input.title);
    form.append("description", input.description);
    form.append("is_active", String(input.isActive));
    form.append("image", input.image);
    form.append("audio", input.audio);
    return fetchAPI<BgmTrackAdmin>(BASE, { method: "POST", body: form });
  },
  update: (id: string, data: BgmTrackUpdate) => fetchAPI<BgmTrackAdmin>(`${BASE}/${id}`, json("PATCH", data)),
  replaceFile: (id: string, kind: "image" | "audio", file: File) => {
    const form = new FormData();
    form.append("file", file);
    return fetchAPI<BgmTrackAdmin>(`${BASE}/${id}/${kind}`, { method: "PUT", body: form });
  },
  remove: (id: string) => fetchAPI<void>(`${BASE}/${id}`, json("DELETE")),
};

export function formatBytes(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)}MB` : `${Math.max(1, Math.round(bytes / 1024))}KB`;
}
