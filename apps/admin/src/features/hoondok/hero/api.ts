import type { HeroAssignment, HeroDay, HeroImage } from "@truewords/api-client-ts/types";
import { fetchAPI } from "@/lib/api";

const base = "/admin/hoondok/hero";
export const calendarKey = ["hoondok", "hero", "calendar"] as const;
export const libraryKey = ["hoondok", "hero", "library"] as const;
export const previewUrl = (key: string) => `/api/backend${base}/images/${encodeURIComponent(key)}`;
export const slotNames = { dawn: "새벽", day: "낮", dusk: "저녁", night: "밤" };
const kst = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
export const timeLabel = (date: string) => kst.format(new Date(date));
export const heroAPI = {
  calendar: (year: number, month: number) => fetchAPI<HeroDay[]>(`${base}/calendar?year=${year}&month=${month}`),
  library: () => fetchAPI<HeroImage[]>(`${base}/images`),
  upload: (body: FormData) => fetchAPI<HeroImage>(`${base}/images`, { method: "POST", body }),
  assign: (data: HeroAssignment) => fetchAPI<void>(`${base}/calendar`, { method: "PUT", body: JSON.stringify(data) }),
};
