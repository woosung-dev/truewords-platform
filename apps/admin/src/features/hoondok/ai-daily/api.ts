import type {
  AiDailyBatchCheck,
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
  AiDailyPromptBatch,
  AiDailyResponse,
  AiDailyScheduleDay,
  AiDailyScheduleTopicSet,
  AiDailyTocItem,
} from "@truewords/api-client-ts/types";
import type { StatusTone } from "@/components/status-badge";
import { loadErrorMessage, mutationErrorMessage } from "@/features/hoondok/api-errors";
import { ApiError, fetchAPI } from "@/lib/api";

export type {
  AiDailyBatchCheck,
  AiDailyCreate,
  AiDailyDraft,
  AiDailyImage,
  AiDailyImagePrompt,
  AiDailyImportPreview,
  AiDailyListItem,
  AiDailyResponse,
  AiDailyScheduleDay,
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
  // 편성표 — 날짜는 KST `YYYY-MM-DD`
  schedule: (start: string, end: string) =>
    fetchAPI<AiDailyScheduleDay[]>(`${BASE}/schedule?${new URLSearchParams({ start, end })}`),
  setSchedule: (days: string[], contentId: string) =>
    fetchAPI<AiDailyScheduleDay[]>(`${BASE}/schedule`, json("PUT", { days, content_id: contentId })),
  clearSchedule: (days: string[]) =>
    fetchAPI<void>(`${BASE}/schedule?${new URLSearchParams(days.map((day) => ["days", day]))}`, json("DELETE")),
  /** 편성된 날들의 주제(API-HD-139). null 이면 비운다. 지난 날·빈 날이 섞이면 409. */
  setScheduleTopic: (days: string[], topic: ScheduleTopic | null) =>
    fetchAPI<AiDailyScheduleDay[]>(`${BASE}/schedule/topic`, json("PUT", { days, topic })),
  fillSuggestions: (days: number) => fetchAPI<AiDailyScheduleDay[]>(`${BASE}/schedule/fill-suggestions?days=${days}`),
  // 대량 생성
  createBatch: (items: AiDailyCreate[]) => fetchAPI<AiDailyResponse[]>(`${BASE}/batch`, json("POST", { items })),
  promptBatch: (items: AiDailyCreate[]) =>
    fetchAPI<AiDailyPromptBatch>(`${BASE}/prompt/batch`, json("POST", { items })),
  checkExternalBatch: (items: AiDailyCreate[], raw: string) =>
    fetchAPI<AiDailyBatchCheck>(`${BASE}/import/batch/check`, json("POST", { items, raw, strict: false })),
  importExternalBatch: (items: AiDailyImport[]) =>
    fetchAPI<AiDailyResponse[]>(`${BASE}/import/batch`, json("POST", { items })),
};

export type ScheduleTopic = NonNullable<AiDailyScheduleTopicSet["topic"]>;

/** 편성 주제 — 서버 CARD_TOPIC_TAGS 23개와 같은 순서. 생성 타입과 어긋나면 타입 검사가 막는다. */
export const SCHEDULE_TOPICS = [
  "가정",
  "부부",
  "자녀·부모",
  "효정",
  "참부모님",
  "기도",
  "하나님(하늘부모님)",
  "청년",
  "위하는 삶",
  "양심",
  "사명",
  "영계·영원",
  "평화",
  "용서",
  "사랑",
  "고난·인내",
  "믿음",
  "자연·만물",
  "위로",
  "감사",
  "희망",
  "겸손",
  "기쁨",
] as const satisfies readonly ScheduleTopic[];

// 서버에 새 주제가 생기면 여기서 타입 오류가 난다
const _allTopics: Exclude<ScheduleTopic, (typeof SCHEDULE_TOPICS)[number]> extends never ? true : never = true;
void _allTopics;

/** 서버 문구(범위 오류·편성 충돌 등)를 그대로 보여 준다. 401·403 만 공통 문구로 바꾼다. */
export function serverErrorText(err: unknown, fallback: string): string {
  if (err instanceof ApiError && err.status !== 401 && err.status !== 403) return err.message;
  return loadErrorMessage(err, fallback);
}

/** 저장·변경 실패 문구 — statuses 에 든 상태 코드는 서버 문구가 더 정확해 그대로 보여 준다. */
export function mutationErrorText(err: unknown, fallback: string, statuses: number[]): string {
  if (err instanceof ApiError && statuses.includes(err.status)) return err.message;
  return mutationErrorMessage(err, fallback);
}

/** KST 날짜 문자열에 날을 더한다. UTC 자정으로 계산해 브라우저 시간대에 흔들리지 않는다. */
export function addDays(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** 편성할 수 있는 글: 준비됐고 오늘의 문장이 원문과 맞는 글. 한 번도 안 나간 글이 맨 위. */
export function schedulable(rows: AiDailyListItem[]): AiDailyListItem[] {
  return rows
    .filter((row) => row.status === "ready" && row.quote_ok)
    .sort((a, b) => Number((a.air_count ?? 0) > 0) - Number((b.air_count ?? 0) > 0));
}

type StatusFields = Pick<AiDailyListItem, "status" | "last_aired" | "next_aired">;

/** 목록·편집 화면이 같은 상태 배지를 쓴다. 날짜는 KST `YYYY-MM-DD` 문자열끼리 비교한다. */
export function statusBadge(item: StatusFields, todayIso: string): { label: string; tone: StatusTone } {
  if (item.status === "generating") return { label: "생성 중", tone: "info" };
  if (item.status === "failed") return { label: "실패", tone: "danger" };
  if (item.last_aired === todayIso) return { label: "오늘 나가는 중", tone: "success" };
  if (item.next_aired) return { label: `편성 ${item.next_aired}`, tone: "brass" };
  if (item.last_aired) return { label: `지난 송출 ${item.last_aired}`, tone: "neutral" };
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
