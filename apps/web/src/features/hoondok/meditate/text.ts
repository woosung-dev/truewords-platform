import type { AiDailyImage, AiDailyToday } from "./api";

/** 인덱스 = 단계 번호(1~4). 0 은 비운다 */
export const STEP_NAMES = ["", "새김", "발견", "적용", "기도"] as const;
export const STEP_TITLES = [
  "",
  "말씀을 마음에 새겨요",
  "하늘부모님의 뜻을 찾아요",
  "내 삶에 옮겨요",
  "기도로 마무리해요",
] as const;
export const STEP_DESC = [
  "",
  "말씀에 밑줄 긋기",
  "하늘부모님의 뜻 찾기",
  "작은 실천 하나 고르기",
  "기도문 읽고 마음 남기기",
] as const;
export const STEP_MINUTES = ["", "2분", "2분", "2분", "1분"] as const;

// 원문 단락 문자열을 화면용 절(번호 · 문장들 · 끝 출처)로 나눈다. 단락은 "1 본문 … (135-347, 85.12.16, p. 23)" 꼴이다.
export type Verse = {
  /** 단락 번호. 앞 숫자가 없으면 null */
  n: number | null;
  sentences: string[];
  /** 끝의 강연 출처 괄호. 없으면 null */
  cite: string | null;
  /** 오늘의 핵심 문장 위치. 못 찾으면 -1(강조 없이 그린다) */
  keyIndex: number;
};

const LEAD_NUMBER = /^(\d+)\s+([\s\S]*)$/;
const CITATION = /\s*(\([^()]*\d{2}\.\d{1,2}\.\d{1,2}[^()]*\))\s*$/;
const SENTENCE_BREAK = /(?<=[.?!])\s+/;

const squash = (text: string) => text.replace(/\s+/g, "");

function splitParagraph(raw: string): Omit<Verse, "keyIndex"> {
  const lead = LEAD_NUMBER.exec(raw.trim());
  const n = lead ? Number(lead[1]) : null;
  let body = lead ? lead[2] : raw.trim();
  const cite = CITATION.exec(body);
  if (cite) body = body.slice(0, cite.index);
  const sentences = body
    .split(SENTENCE_BREAK)
    .map((s) => s.trim())
    .filter(Boolean);
  return { n, sentences, cite: cite ? cite[1] : null };
}

function findKey(sentences: string[], key: string): number {
  if (!key) return -1;
  return sentences.findIndex((s) => {
    const sentence = squash(s);
    return sentence.includes(key) || key.includes(sentence);
  });
}

/** 핵심 문장은 key_paragraph 절에서 먼저 찾고, 없으면 다른 절에서 찾는다. 한 곳만 강조한다. */
export function parseVerses(paragraphs: string[], keyParagraph: number, keySentence: string): Verse[] {
  const verses = paragraphs.map(splitParagraph);
  const key = squash(keySentence);
  const order = [...verses.filter((v) => v.n === keyParagraph), ...verses.filter((v) => v.n !== keyParagraph)];
  let target: { verse: Omit<Verse, "keyIndex">; index: number } | null = null;
  for (const verse of order) {
    const index = findKey(verse.sentences, key);
    if (index >= 0) {
      target = { verse, index };
      break;
    }
  }
  return verses.map((verse) => ({ ...verse, keyIndex: target?.verse === verse ? target.index : -1 }));
}

/** 홈 판 발췌 — 번호가 붙은 첫 단락(소제목 줄은 건너뛴다)에서 앞 번호와 끝 출처 괄호를 뗀 본문. 없으면 null */
export function excerptOf(paragraphs: string[]): string | null {
  for (const raw of paragraphs) {
    const verse = splitParagraph(raw);
    if (verse.n !== null && verse.sentences.length > 0) return verse.sentences.join(" ");
  }
  return null;
}

/** 말씀 카드 머리 — 원문 책 이름(work_title), 없으면 "말씀 1–3" */
export function wordHeadLabel(content: Pick<AiDailyToday, "work_title" | "paragraph_from" | "paragraph_to">): string {
  return content.work_title?.trim() || rangeLabel(content);
}

/** 말씀 카드 위치 줄 "참부모님 · 위치". 위치가 책 이름으로 시작하면 그 이름과 뒤 공백을 뗀다(머리에 이미 있다). 위치가 없으면 "참부모님" */
export function wordLocLabel(content: Pick<AiDailyToday, "work_title" | "location_label">): string {
  const title = content.work_title?.trim();
  let loc = content.location_label?.trim() ?? "";
  if (title && loc.startsWith(title)) loc = loc.slice(title.length).trimStart();
  return loc ? `참부모님 · ${loc}` : "참부모님";
}

/** "말씀 1–3" (한 단락이면 "말씀 1") */
export function rangeLabel(content: Pick<AiDailyToday, "paragraph_from" | "paragraph_to">): string {
  const { paragraph_from: from, paragraph_to: to } = content;
  return from === to ? `말씀 ${from}` : `말씀 ${from}–${to}`;
}

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

function parseIsoDate(iso: string): { y: number; m: number; d: number; weekday: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  return { y, m, d, weekday: new Date(Date.UTC(y, m - 1, d)).getUTCDay() };
}

/** "12월 2일(수)" */
export function openDateLabel(iso: string): string {
  const date = parseIsoDate(iso);
  return date ? `${date.m}월 ${date.d}일(${WEEKDAYS[date.weekday]})` : iso;
}

export function stampLabel(iso: string): string {
  const date = parseIsoDate(iso);
  return date ? `${date.y}. ${date.m}. ${date.d}` : iso;
}

/** 해당 단계(s2 발견 · s3 적용)에 놓인 그림만, 관리자가 정한 순서대로 */
export function imagesFor(images: AiDailyImage[] | undefined, placement: AiDailyImage["placement"]): AiDailyImage[] {
  return (images ?? []).filter((image) => image.placement === placement).sort((a, b) => a.sort_order - b.sort_order);
}
