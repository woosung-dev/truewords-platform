import type { SummaryAdminResponse, SummaryInput } from "./api";

// 말씀 AI 요약 작성본을 이 탭의 sessionStorage 에 맡겨 두고 다시 불러온다.
// 저장 키 형식은 이미 저장된 작성본과 맞아야 하므로 바꾸지 않는다.
export function draftKey(id = "new", version = 0): string {
  return `truewords:summary-draft:${id}:${version}`;
}

// 이 탭에서 작성한 임시 값만 복구한다. 손상된 저장 값은 무시한다.
function isStoredDraft(value: unknown): value is SummaryInput {
  if (!value || typeof value !== "object") return false;
  const data = value as Record<string, unknown>;
  const source = data.source as Record<string, unknown> | undefined;
  const body = data.body as Record<string, unknown> | undefined;
  return (
    ["content_right_id", "slug", "group_title", "title", "lead"].every((key) => typeof data[key] === "string") &&
    (data.position === undefined || (typeof data.position === "number" && Number.isFinite(data.position))) &&
    [data.key_points, data.reflection_questions, data.uncertainty].every(
      (list) => Array.isArray(list) && list.every((item) => typeof item === "string"),
    ) &&
    Array.isArray(data.evidence) &&
    !!body &&
    body.type === "doc" &&
    Array.isArray(body.content) &&
    !!source &&
    ["edition", "locator", "text", "sha256"].every((key) => typeof source[key] === "string") &&
    typeof source.verified === "boolean" &&
    Array.isArray(source.chunk_ids) &&
    source.chunk_ids.every((id) => typeof id === "string") &&
    Array.isArray(data.images) &&
    data.images.every(
      (image) =>
        image &&
        typeof image === "object" &&
        (image.kind === "concept" || image.kind === "scene") &&
        typeof image.asset_id === "string" &&
        typeof image.alt === "string" &&
        typeof image.caption === "string",
    )
  );
}
function isStoredRecord(value: unknown): value is SummaryAdminResponse {
  if (!isStoredDraft(value)) return false;
  const data = value as unknown as Record<string, unknown>;
  return (
    typeof data.id === "string" &&
    typeof data.version === "number" &&
    typeof data.review_status === "string" &&
    typeof data.published === "boolean" &&
    Array.isArray(data.assets) &&
    data.assets.every(
      (asset: unknown) =>
        !!asset &&
        typeof asset === "object" &&
        typeof (asset as Record<string, unknown>).id === "string" &&
        typeof (asset as Record<string, unknown>).url === "string",
    )
  );
}

/**
 * 작성본을 읽는다. 저장 값이 JSON 이 아니면 지우고 빈 결과를 돌려준다.
 * 저장소 자체가 막혀 있으면 예외를 그대로 던진다 — 호출한 쪽이 '임시 보관 불가'로 표시한다.
 */
export function readDraft(key: string): { values: SummaryInput | null; record: SummaryAdminResponse | null } {
  const stored = window.sessionStorage.getItem(key);
  let parsed: unknown;
  try {
    parsed = stored ? JSON.parse(stored) : null;
  } catch {
    window.sessionStorage.removeItem(key);
    return { values: null, record: null };
  }
  // 예전 형식은 값만, 지금 형식은 { values, record } 봉투로 저장돼 있다.
  const envelope = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  const values = envelope?.values ?? parsed;
  const record = envelope?.record;
  return {
    values: isStoredDraft(values) ? values : null,
    record: isStoredRecord(record) ? record : null,
  };
}

export function writeDraft(key: string, values: SummaryInput, record?: SummaryAdminResponse): void {
  window.sessionStorage.setItem(key, JSON.stringify({ values, record }));
}

export function clearDraft(key: string): void {
  window.sessionStorage.removeItem(key);
}
