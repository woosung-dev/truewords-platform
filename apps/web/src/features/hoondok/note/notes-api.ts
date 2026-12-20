import type {
  DailyNoteSaved,
  MeditateNoteInput,
  MeditateNoteList,
  MeditateNoteSaved,
  Note,
  NoteList,
  PrayNoteInput,
} from "@truewords/api-client-ts/types";
import { hoondokRequest as request } from "../api-client";

// 오늘의 한 줄·마음 한 장 한 줄 (API-HD-113~117). 본인만 읽는 글이라 내용을 로그·오류 수집에 싣지 않는다.
// PUT·POST·DELETE 의 X-Requested-With 는 SDK transport 가 붙인다.
export type { Note, NoteList };
export type NoteKind = "daily" | "pray";

const PATH = "/hoondok/me/notes";

function listPath(kind: NoteKind, before: string | null, limit?: number): string {
  const query = new URLSearchParams();
  if (before) query.set("before", before);
  if (limit) query.set("limit", String(limit));
  const qs = query.toString();
  return `${PATH}/${kind}${qs ? `?${qs}` : ""}`;
}

export const notesAPI = {
  /** 그날 오늘의 한 줄 저장(덮어쓰기). 빈 글이면 지운다. keep_existing 이면 서버에 그날 글이 있을 때 그대로 둔다. */
  saveDaily: (date: string, body: { text: string; keep_existing?: boolean }) =>
    request<DailyNoteSaved>(`${PATH}/daily/${encodeURIComponent(date)}`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  /** 날짜 내림차순. before 는 그 날짜 미만, limit 은 날짜 수 */
  list: (kind: NoteKind, before: string | null = null, limit?: number) =>
    request<NoteList>(listPath(kind, before, limit), { cache: "no-store" }),
  /** 마음 한 장 한 줄 — 201. 같은 id 를 다시 보내면 처음 것을 돌려준다(재전송에 겹치지 않는다) */
  addPray: (body: PrayNoteInput) => request<Note>(`${PATH}/pray`, { method: "POST", body: JSON.stringify(body) }),
  /** 묵상 카드 질문 하나의 답 저장(API-HD-146) — (요약, 질문 번호)마다 한 건을 덮어쓴다. 빈 글이면 지우고 note 가 null 이다 */
  saveMeditate: (body: MeditateNoteInput) =>
    request<MeditateNoteSaved>(`${PATH}/meditate`, { method: "PUT", body: JSON.stringify(body) }),
  /** 한 요약의 묵상 답(API-HD-147). 질문은 5개까지라 기본 쪽(30일) 하나로 다 온다 */
  listMeditate: (summaryId: string) =>
    request<MeditateNoteList>(`${PATH}/meditate?summary_id=${encodeURIComponent(summaryId)}`, { cache: "no-store" }),
  /** 묵상 답 묶음(API-HD-147). 날짜 내림차순, before 는 그 날짜 미만, limit 은 날짜 수(≤60). volume 을 주면 그 권만 */
  listMeditatePage: ({ volume, before, limit }: { volume?: string; before?: string | null; limit?: number } = {}) => {
    const query = new URLSearchParams();
    if (volume) query.set("volume", volume);
    if (before) query.set("before", before);
    if (limit) query.set("limit", String(limit));
    const qs = query.toString();
    return request<MeditateNoteList>(`${PATH}/meditate${qs ? `?${qs}` : ""}`, { cache: "no-store" });
  },
  /** 한 건 지우기 — 204. 남의 것·없는 것은 404 */
  remove: async (id: string): Promise<void> => {
    await request<Record<string, never>>(`${PATH}/${encodeURIComponent(id)}`, { method: "DELETE" });
  },
};
