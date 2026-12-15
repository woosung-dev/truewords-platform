import type {
  SummaryInput,
  SummaryUpdate,
  SummaryAdminResponse,
  SummaryActionInput,
  SummaryMediaResponse,
  SummaryTocItem,
  SummaryExternalPrompt,
  SummaryExternalResult,
  SummaryExternalItem,
  SourceBook,
  SourceSnapshotInfo,
  SourcePassages,
  SourceRangeResult,
} from "@truewords/api-client-ts/types";
import { fetchAPI } from "@/lib/api";

export type { SummaryInput, SummaryAdminResponse, SummaryTocItem, SummaryExternalPrompt, SummaryExternalItem };
export type SummaryWork = "cheonseong" | "pyeonghwa" | "chambumo" | "changjo";
const BASE = "/admin/hoondok/ai-summaries";
export const summariesAPI = {
  // 경전 목차 발행 관리 목록(천성경 199절·평화경 182 연설문·장·참부모경 184절·창조원리 6절). 거르기는 화면에서 한다(편 이름·개수를 함께 보여야 해서).
  toc: (work: SummaryWork) => fetchAPI<SummaryTocItem[]>(`${BASE}/toc?work=${work}`),
  get: (id: string) => fetchAPI<SummaryAdminResponse>(`${BASE}/${id}`),
  create: (data: SummaryInput) =>
    fetchAPI<SummaryAdminResponse>(BASE, {
      method: "POST",
      body: JSON.stringify(data),
    }),
  update: (id: string, data: SummaryUpdate) =>
    fetchAPI<SummaryAdminResponse>(`${BASE}/${id}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),
  action: (id: string, data: SummaryActionInput) =>
    fetchAPI<SummaryAdminResponse>(`${BASE}/${id}/actions`, {
      method: "POST",
      body: JSON.stringify(data),
    }),
  // 요약 삭제 — 공개 중이면 409(먼저 내림). 그림 파일도 서버가 지운다.
  remove: (id: string, version: number) => fetchAPI<void>(`${BASE}/${id}?version=${version}`, { method: "DELETE" }),
  // 외부 AI 로 만들기: 프롬프트 내보내기 → 결과 검사 → 초안으로 가져오기(있으면 작업본만 덮어쓰기)
  externalPrompt: (slugs: string[]) =>
    fetchAPI<SummaryExternalPrompt>(`${BASE}/external/prompt`, {
      method: "POST",
      body: JSON.stringify({ slugs }),
    }),
  externalCheck: (raw: string, strict: boolean) =>
    fetchAPI<SummaryExternalResult>(`${BASE}/external/check`, {
      method: "POST",
      body: JSON.stringify({ raw, strict }),
    }),
  externalImport: (raw: string, strict: boolean, sourceLabel: string, versions: Record<string, number>) =>
    fetchAPI<SummaryExternalResult>(`${BASE}/external/import`, {
      method: "POST",
      body: JSON.stringify({ raw, strict, source_label: sourceLabel, versions }),
    }),
  upload: (id: string, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return fetchAPI<SummaryMediaResponse>(`${BASE}/${id}/media`, {
      method: "POST",
      body: form,
    });
  },
};

// 원문 구간 고르기(source-picker)가 쓰는 원문 책·스냅샷·구간 호출.
const SOURCE = "/admin/hoondok";
export const sourceAPI = {
  books: () => fetchAPI<SourceBook[]>(`${SOURCE}/source-books`),
  snapshot: (bookId: string) =>
    fetchAPI<SourceSnapshotInfo>(`${SOURCE}/source-books/${bookId}/snapshots`, { method: "POST" }),
  passages: (snapshotId: string, offset = 0, blockId?: string) => {
    const query = new URLSearchParams({ offset: String(offset), limit: "40" });
    if (blockId) query.set("start_block_id", blockId);
    return fetchAPI<SourcePassages>(`${SOURCE}/source-snapshots/${snapshotId}/passages?${query}`);
  },
  // 블록 하나만 조회한다(저장한 구간의 첫·끝 블록 복원용).
  block: (snapshotId: string, blockId: string) =>
    fetchAPI<SourcePassages>(`${SOURCE}/source-snapshots/${snapshotId}/passages?start_block_id=${blockId}&limit=1`),
  ranges: (contentRightId: string) =>
    fetchAPI<SourceRangeResult[]>(`${SOURCE}/source-ranges?content_right_id=${contentRightId}`),
  // id 가 있으면 수정(PUT), 없으면 새로 만든다(POST).
  saveRange: (id: string | undefined, body: object) =>
    fetchAPI<SourceRangeResult>(`${SOURCE}/source-ranges${id ? `/${id}` : ""}`, {
      method: id ? "PUT" : "POST",
      body: JSON.stringify(body),
    }),
  split: (id: string, body: object) =>
    fetchAPI<SourceRangeResult[]>(`${SOURCE}/source-ranges/${id}/split`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  merge: (id: string | undefined, body: object) =>
    fetchAPI<SourceRangeResult>(`${SOURCE}/source-ranges/${id}/merge`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
};
