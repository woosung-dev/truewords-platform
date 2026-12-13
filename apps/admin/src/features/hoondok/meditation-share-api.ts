import type {
  MeditationShareAdminItem,
  MeditationShareAdminList,
  MeditationShareAdminUpdate,
} from "@truewords/api-client-ts/types";
import { fetchAPI } from "@/lib/api";

// 훈독 나눔 관리 (API-HD-089·090). 운영자는 숨기기·다시 보이기만 한다 — 글을 고치거나 지우지 않는다(지우기는 작성자 몫).
export type { MeditationShareAdminItem };

export const MEDITATION_SHARES_KEY = ["admin", "hoondok", "meditation-shares"] as const;
export type ShareStatusFilter = "" | "visible" | "hidden";

const BASE = "/admin/hoondok/meditate-shares";

export const meditationShareAPI = {
  list: (query: { date?: string; status?: ShareStatusFilter; page: number }) => {
    const params = new URLSearchParams({ page: String(query.page), page_size: "50" });
    if (query.date) params.set("date", query.date);
    if (query.status) params.set("status", query.status);
    return fetchAPI<MeditationShareAdminList>(`${BASE}?${params}`);
  },
  setStatus: (id: string, status: MeditationShareAdminUpdate["status"]) =>
    fetchAPI<MeditationShareAdminItem>(`${BASE}/${id}`, { method: "PATCH", body: JSON.stringify({ status }) }),
};
