import type {
  AiDailyCreate,
  AiDailyDraft,
  AiDailyImage,
  AiDailyImagePrompt,
  AiDailyImageUpdate,
  AiDailyImport,
  AiDailyImportCheck,
  AiDailyImportPreview,
  AiDailyListItem,
  AiDailyPreview,
  AiDailyPrompt,
  AiDailyResponse,
  AiDailyTocItem,
} from "@truewords/api-client-ts/types";
import type { StatusTone } from "@/components/status-badge";
import { fetchAPI } from "@/lib/api";

export type {
  AiDailyDraft,
  AiDailyImage,
  AiDailyImagePrompt,
  AiDailyImportPreview,
  AiDailyListItem,
  AiDailyResponse,
  AiDailyTocItem,
};

/** 그림 프롬프트 옵션 — 키 이름이 서버 쿼리 이름과 같다. */
export type ImagePromptOptions = Pick<
  AiDailyImagePrompt,
  "kind" | "style" | "people" | "heaven_parent" | "ratio" | "text_in_image"
>;

const BASE = "/admin/hoondok/ai-daily";
const json = (method: string, body?: unknown) => ({
  method,
  body: body === undefined ? undefined : JSON.stringify(body),
});

export const aiDailyAPI = {
  toc: () => fetchAPI<AiDailyTocItem[]>(`${BASE}/toc`),
  preview: (slug: string, from: number, to: number) =>
    fetchAPI<AiDailyPreview>(`${BASE}/preview?${new URLSearchParams({ slug, from: `${from}`, to: `${to}` })}`),
  prompt: (slug: string, from: number, to: number) =>
    fetchAPI<AiDailyPrompt>(`${BASE}/prompt?${new URLSearchParams({ slug, from: `${from}`, to: `${to}` })}`),
  checkExternal: (data: AiDailyImportCheck) =>
    fetchAPI<AiDailyImportPreview>(`${BASE}/import/check`, json("POST", data)),
  importExternal: (data: AiDailyImport) => fetchAPI<AiDailyResponse>(`${BASE}/import`, json("POST", data)),
  list: () => fetchAPI<AiDailyListItem[]>(BASE),
  get: (id: string) => fetchAPI<AiDailyResponse>(`${BASE}/${id}`),
  create: (data: AiDailyCreate) => fetchAPI<AiDailyResponse>(BASE, json("POST", data)),
  update: (id: string, version: number, draft: AiDailyDraft) =>
    fetchAPI<AiDailyResponse>(`${BASE}/${id}`, json("PATCH", { version, draft })),
  regenerate: (id: string) => fetchAPI<AiDailyResponse>(`${BASE}/${id}/regenerate`, json("POST")),
  publish: (id: string, openDate: string) =>
    fetchAPI<AiDailyResponse>(`${BASE}/${id}/publish`, json("POST", { open_date: openDate })),
  unpublish: (id: string) => fetchAPI<AiDailyResponse>(`${BASE}/${id}/unpublish`, json("POST")),
  remove: (id: string) => fetchAPI<void>(`${BASE}/${id}`, json("DELETE")),
  imagePrompt: (id: string, options: ImagePromptOptions) =>
    fetchAPI<AiDailyImagePrompt>(`${BASE}/${id}/image-prompt?${new URLSearchParams(options)}`),
  uploadImage: (id: string, file: File, kind: AiDailyImage["kind"]) => {
    const form = new FormData();
    form.append("file", file);
    form.append("kind", kind);
    return fetchAPI<AiDailyResponse>(`${BASE}/${id}/images`, { method: "POST", body: form });
  },
  updateImage: (id: string, imageId: string, data: AiDailyImageUpdate) =>
    fetchAPI<AiDailyResponse>(`${BASE}/${id}/images/${imageId}`, json("PATCH", data)),
  removeImage: (id: string, imageId: string) =>
    fetchAPI<AiDailyResponse>(`${BASE}/${id}/images/${imageId}`, json("DELETE")),
};

type StatusFields = Pick<AiDailyListItem, "status" | "published" | "open_date">;

/** 목록·편집 화면이 같은 상태 배지를 쓴다. 날짜는 KST `YYYY-MM-DD` 문자열끼리 비교한다. */
export function statusBadge(item: StatusFields, todayIso: string): { label: string; tone: StatusTone } {
  if (item.status === "generating") return { label: "생성 중", tone: "info" };
  if (item.status === "failed") return { label: "실패", tone: "danger" };
  if (item.published && item.open_date) {
    if (item.open_date > todayIso) return { label: `공개 예정 ${item.open_date}`, tone: "brass" };
    if (item.open_date === todayIso) return { label: "공개 중", tone: "success" };
    return { label: `지난 공개 ${item.open_date}`, tone: "neutral" };
  }
  return { label: "준비됨", tone: "warning" };
}

/** 원문 단락 중 "번호 + 공백"으로 시작하지 않는 줄은 소제목이다(모델에 보내지 않고 인용 검증도 안 한다). */
export function isSubtitle(paragraph: string): boolean {
  return !/^\d{1,3} /.test(paragraph);
}

const EXTERNAL = "external:";

/** 만든 경로 표시. 외부 AI로 만들어 가져온 글은 model 이 `external:<AI 이름>` 이다. */
export function sourceLabel(model: string): string {
  return model.startsWith(EXTERNAL) ? `${model.slice(EXTERNAL.length)}로 만들어 가져옴` : `모델 ${model}`;
}
