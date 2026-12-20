// 읽기 노트 탭의 묵상 답 — 지금 읽는 장(또는 절)에 걸린 요약에 남긴 답만 고른다(API-HD-147 은 권 단위로 받는다).
import type { MeditateNote } from "@truewords/api-client-ts/types";

export type ChapterMeditateNote = { note: MeditateNote; summaryTitle: string };

/** 그 장 요약에 남긴 묵상 답. 요약은 받은 순서(목차 순), 한 요약 안에서는 질문 순서. 빈 답은 뺀다 */
export function chapterMeditateNotes(
  notes: readonly MeditateNote[],
  summaries: readonly { id: string; title: string }[],
): ChapterMeditateNote[] {
  const order = new Map(summaries.map((summary, index) => [summary.id, index]));
  const rank = (note: MeditateNote) => order.get(note.summary_id) ?? 0;
  return notes
    .filter((note) => order.has(note.summary_id) && note.text.trim() !== "")
    .sort((a, b) => rank(a) - rank(b) || a.question_index - b.question_index)
    .map((note) => ({ note, summaryTitle: summaries[rank(note)]?.title ?? "" }));
}
