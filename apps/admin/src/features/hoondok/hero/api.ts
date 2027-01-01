import type {
  HeroBatch,
  HeroDay,
  HeroFocusChange,
  HeroImage,
  HeroPromptInput,
  HeroPromptView,
  HeroSetInput,
  HeroSetView,
} from "@truewords/api-client-ts/types";
import { fetchAPI } from "@/lib/api";

const base = "/admin/hoondok/hero";
export const calendarKey = ["hoondok", "hero", "calendar"] as const;
export const libraryKey = ["hoondok", "hero", "library"] as const;
export const previewUrl = (key: string) => `/api/backend${base}/images/${encodeURIComponent(key)}`;
export const slotNames = { dawn: "새벽", day: "낮", dusk: "저녁", night: "밤" };
export const setsKey = ["hoondok", "hero", "sets"] as const;
export const promptsKey = ["hoondok", "hero", "prompts"] as const;
export const uploadKey = ["hoondok", "hero", "upload"] as const;

function resources<Input, View>(name: "sets" | "prompts") {
  const url = `${base}/${name}`;
  return {
    list: () => fetchAPI<View[]>(url),
    save: ({ id, data }: { id?: string; data: Input }) =>
      fetchAPI<View>(id ? `${url}/${encodeURIComponent(id)}` : url, {
        method: id ? "PUT" : "POST",
        body: JSON.stringify(data),
      }),
    remove: (id: string) => fetchAPI<void>(`${url}/${encodeURIComponent(id)}`, { method: "DELETE" }),
  };
}
const kst = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
export const timeLabel = (date: string) => kst.format(new Date(date));
export const heroAPI = {
  sets: resources<HeroSetInput, HeroSetView>("sets"),
  prompts: resources<HeroPromptInput, HeroPromptView>("prompts"),
  calendar: (year: number, month: number) => fetchAPI<HeroDay[]>(`${base}/calendar?year=${year}&month=${month}`),
  library: () => fetchAPI<HeroImage[]>(`${base}/images`),
  upload: (body: FormData) => fetchAPI<HeroImage>(`${base}/images`, { method: "POST", body }),
  focus: (changes: HeroFocusChange[]) =>
    fetchAPI<void>(`${base}/focus`, { method: "PUT", body: JSON.stringify({ changes }) }),
  assign: (data: HeroBatch) => fetchAPI<void>(`${base}/calendar`, { method: "PATCH", body: JSON.stringify(data) }),
};
