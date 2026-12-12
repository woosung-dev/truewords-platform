// 새김 밑줄 — 글자 범위. 한 절(단락)의 본문 글자 위치 [start, end) 로 저장한다(키 "절:시작-끝").
// 예전 저장본은 문장 하나를 통째로 고르는 키("절-문장")였다. 읽을 때는 그 문장의 글자 범위로 바꿔 보이고,
// 그 절을 고치는 순간 새 키로 다시 쓴다. 겹치거나 맞닿은 범위는 하나로 합친다.
import type { Verse } from "./text";

export type MarkRange = { start: number; end: number };

/** 화면에 그리는 절 본문. 문장 사이 공백 한 칸 — 저장한 글자 위치의 기준이다 */
export const verseText = (verse: Verse) => verse.sentences.join(" ");

const RANGE_KEY = /^(\d{1,3}):(\d{1,5})-(\d{1,5})$/;
const SENTENCE_KEY = /^(\d{1,3})-(\d{1,3})$/;

export const isMarkKey = (value: unknown): value is string =>
  typeof value === "string" && (RANGE_KEY.test(value) || SENTENCE_KEY.test(value));

export const rangeKey = (verseIndex: number, range: MarkRange) => `${verseIndex}:${range.start}-${range.end}`;

function sentenceRange(verse: Verse, sentenceIndex: number): MarkRange | null {
  if (sentenceIndex >= verse.sentences.length) return null;
  let start = 0;
  for (let i = 0; i < sentenceIndex; i++) start += verse.sentences[i].length + 1;
  return { start, end: start + verse.sentences[sentenceIndex].length };
}

/** 키 하나를 절 번호와 글자 범위로. 원문이 바뀌어 맞지 않으면 null */
export function parseMark(verses: Verse[], key: string): { verse: number; range: MarkRange } | null {
  const ranged = RANGE_KEY.exec(key);
  if (ranged) {
    const [v, start, end] = [Number(ranged[1]), Number(ranged[2]), Number(ranged[3])];
    const verse = verses[v];
    if (!verse) return null;
    const length = verseText(verse).length;
    const range = { start: Math.min(start, length), end: Math.min(end, length) };
    return range.end > range.start ? { verse: v, range } : null;
  }
  const sentence = SENTENCE_KEY.exec(key);
  if (sentence) {
    const v = Number(sentence[1]);
    const verse = verses[v];
    const range = verse ? sentenceRange(verse, Number(sentence[2])) : null;
    return range ? { verse: v, range } : null;
  }
  return null;
}

/** 범위를 시작순으로 정렬하고 겹치거나 맞닿은 것을 합친다 */
export function mergeRanges(ranges: MarkRange[]): MarkRange[] {
  const sorted = ranges.filter((r) => r.end > r.start).sort((a, b) => a.start - b.start);
  const out: MarkRange[] = [];
  for (const r of sorted) {
    const last = out.at(-1);
    if (last && r.start <= last.end) last.end = Math.max(last.end, r.end);
    else out.push({ ...r });
  }
  return out;
}

/** 절마다 합친 밑줄 범위 */
export function rangesByVerse(verses: Verse[], marks: string[]): Map<number, MarkRange[]> {
  const raw = new Map<number, MarkRange[]>();
  for (const key of marks) {
    const mark = parseMark(verses, key);
    if (!mark) continue;
    raw.set(mark.verse, [...(raw.get(mark.verse) ?? []), mark.range]);
  }
  return new Map([...raw].map(([v, ranges]) => [v, mergeRanges(ranges)]));
}

/** 앞뒤 공백을 범위 밖으로 민다 — 끌어 고르면 공백이 딸려 오기 쉽다 */
function trimRange(text: string, range: MarkRange): MarkRange {
  let { start, end } = range;
  while (start < end && /\s/.test(text[start])) start++;
  while (end > start && /\s/.test(text[end - 1])) end--;
  return { start, end };
}

function rewrite(verses: Verse[], marks: string[], verseIndex: number, next: MarkRange[]): string[] {
  // 다른 절의 키는 그대로 두고(예전 문장 키 포함), 이 절의 키만 새 범위 키로 바꾼다
  const others = marks.filter((key) => parseMark(verses, key)?.verse !== verseIndex);
  return [...others, ...next.map((r) => rangeKey(verseIndex, r))];
}

/** 범위에 밑줄을 더한다. 공백뿐인 범위는 무시한다 */
export function addMark(verses: Verse[], marks: string[], verseIndex: number, range: MarkRange): string[] {
  const verse = verses[verseIndex];
  if (!verse) return marks;
  const trimmed = trimRange(verseText(verse), range);
  if (trimmed.end <= trimmed.start) return marks;
  const current = rangesByVerse(verses, marks).get(verseIndex) ?? [];
  return rewrite(verses, marks, verseIndex, mergeRanges([...current, trimmed]));
}

/** 범위의 밑줄을 지운다. 걸친 밑줄은 남는 부분만 남긴다 */
export function removeMark(verses: Verse[], marks: string[], verseIndex: number, range: MarkRange): string[] {
  const current = rangesByVerse(verses, marks).get(verseIndex) ?? [];
  const next: MarkRange[] = [];
  for (const r of current) {
    if (r.end <= range.start || r.start >= range.end) next.push(r);
    else {
      if (r.start < range.start) next.push({ start: r.start, end: range.start });
      if (r.end > range.end) next.push({ start: range.end, end: r.end });
    }
  }
  return rewrite(verses, marks, verseIndex, next);
}

/** 범위가 밑줄과 겹치는지 */
export function overlapsMark(verses: Verse[], marks: string[], verseIndex: number, range: MarkRange): boolean {
  return (rangesByVerse(verses, marks).get(verseIndex) ?? []).some((r) => r.start < range.end && r.end > range.start);
}

/** 밑줄 친 글귀들(절·위치 순). 책갈피 카드·이어하기 흔적에 쓴다 */
export function markedTexts(verses: Verse[], marks: string[]): string[] {
  const out: string[] = [];
  const byVerse = rangesByVerse(verses, marks);
  for (const v of [...byVerse.keys()].sort((a, b) => a - b)) {
    const text = verseText(verses[v]);
    for (const r of byVerse.get(v) ?? []) {
      const piece = text.slice(r.start, r.end).trim();
      if (piece) out.push(piece);
    }
  }
  return out;
}

/** 본문을 밑줄/보통 조각으로 나눈다(그리기용) */
export function segments(text: string, ranges: MarkRange[]): { text: string; start: number; isMarked: boolean }[] {
  const out: { text: string; start: number; isMarked: boolean }[] = [];
  let at = 0;
  for (const r of ranges) {
    if (r.start > at) out.push({ text: text.slice(at, r.start), start: at, isMarked: false });
    out.push({ text: text.slice(r.start, r.end), start: r.start, isMarked: true });
    at = r.end;
  }
  if (at < text.length) out.push({ text: text.slice(at), start: at, isMarked: false });
  return out;
}
