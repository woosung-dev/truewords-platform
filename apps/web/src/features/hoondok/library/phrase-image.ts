// 원문 구절 보내기 (SCR-PWA-009 구절 메뉴 → SCR-PWA-024 모양 시트). 화면과 이미지 라우트(/words-image)가 함께 쓰는 순수 모듈.
// 이미지 주소에는 구절 글을 싣지 않는다 — 권·구간 번호·오프셋만 싣고, 글과 출처는 라우트가 원문 API(API-HD-016)에서
// 다시 읽어 자른다. 그래서 원문 공개가 허용된 권만 그려지고, 주소를 고쳐 다른 글을 인쇄할 수 없다. 저장하는 것은 없다.
import type { WordChunk } from "@truewords/api-client-ts/types";
import { bookName } from "@/features/hoondok/cards/components/book";
import {
  CARD_BACKGROUNDS,
  type CardBackground,
  type CardLook,
  PHOTO_FORMATS,
  type PhotoFormat,
  SOURCE_MODES,
  type SourceMode,
} from "@/features/hoondok/cards/look";
import type { TextRange } from "./highlight-range";

/** 사진 한 장에 넣는 구절 글자 수 상한 [가정] — 글자 크기 단계(card-image imageQuoteSize)의 가장 작은 칸 안에서 두 비율 모두 넘치지 않는 길이 */
export const PHRASE_MAX = 200;
const VOLUME_MAX = 300;

type ChunkText = Pick<WordChunk, "chunk_index" | "display_text">;

/** 이미지 주소에 싣는 구간. page 는 원문 API 의 구간 번호(화면이 본 그 구간)다 */
export type PhraseRef = {
  volume: string;
  page: number;
  startChunkIndex: number;
  startOffset: number;
  endChunkIndex: number;
  endOffset: number;
};
export type PhraseQuery = PhraseRef & CardLook;

export type PhraseCut = { ok: true; text: string } | { ok: false; reason: "range" | "too-long" };

/**
 * 구간 글을 원문에서 자른다. 시작~끝 사이 청크가 모두 있고 오프셋이 display_text 안이어야 한다.
 * 문단·청크 사이 줄바꿈과 겹친 공백은 한 칸으로 줄인다(사진은 한 덩어리 글로 그린다).
 */
export function cutPhrase(chunks: ChunkText[], ref: Omit<PhraseRef, "volume" | "page">): PhraseCut {
  const { startChunkIndex, startOffset, endChunkIndex, endOffset } = ref;
  if (endChunkIndex < startChunkIndex) return { ok: false, reason: "range" };
  if (startChunkIndex === endChunkIndex && endOffset <= startOffset) return { ok: false, reason: "range" };
  const byIndex = new Map(chunks.map((chunk) => [chunk.chunk_index, chunk.display_text]));
  const pieces: string[] = [];
  for (let index = startChunkIndex; index <= endChunkIndex; index += 1) {
    const text = byIndex.get(index);
    if (text === undefined) return { ok: false, reason: "range" };
    const from = index === startChunkIndex ? startOffset : 0;
    const to = index === endChunkIndex ? endOffset : text.length;
    if (from < 0 || to > text.length || from > to) return { ok: false, reason: "range" };
    pieces.push(text.slice(from, to));
  }
  const text = pieces.join(" ").replace(/\s+/g, " ").trim();
  if (!text) return { ok: false, reason: "range" };
  if (Array.from(text).length > PHRASE_MAX) return { ok: false, reason: "too-long" };
  return { ok: true, text };
}

/** 출처 줄. 자세히 = "책 이름 · N단락"(여러 단락이면 "N~M단락"), 책 이름만 = 책 이름 [가정: 시안 보드 10 "평화경 · 303단락"] */
export function phraseSourceLabel(
  book: { work_title: string; volume: string },
  ref: Pick<PhraseRef, "startChunkIndex" | "endChunkIndex">,
): string {
  // 화면의 단락 번호는 chunk_index + 1 이다(library/api verseNumber)
  const first = ref.startChunkIndex + 1;
  const last = ref.endChunkIndex + 1;
  return `${bookName(book)} · ${first === last ? first : `${first}~${last}`}단락`;
}

export function phraseRef(volume: string, page: number, range: TextRange): PhraseRef {
  return {
    volume,
    page,
    startChunkIndex: range.startChunkIndex,
    startOffset: range.startOffset,
    endChunkIndex: range.endChunkIndex,
    endOffset: range.endOffset,
  };
}

/** /words-image?v=&p=&s=청크:글자&e=청크:글자&f=&bg=&src= (주소 쿼리는 parsePhraseQuery 가 허용 목록으로만 읽는다) */
export function phraseImagePath(ref: PhraseRef, look: CardLook): string {
  const params = new URLSearchParams({
    v: ref.volume,
    p: String(ref.page),
    s: `${ref.startChunkIndex}:${ref.startOffset}`,
    e: `${ref.endChunkIndex}:${ref.endOffset}`,
    f: look.format,
    bg: look.bg,
    src: look.src,
  });
  return `/words-image?${params}`;
}

export function phraseFileName(format: PhotoFormat): string {
  return format === "story" ? "말씀-구절-세로.png" : "말씀-구절.png";
}

const POSITION = /^(\d{1,7}):(\d{1,7})$/;
const PAGE = /^[1-9]\d{0,6}$/;

function position(value: string | null): [number, number] | null {
  const match = value ? POSITION.exec(value) : null;
  return match ? [Number(match[1]), Number(match[2])] : null;
}

function oneOf<T extends string>(allowed: readonly T[], value: string | null): T | null {
  return allowed.find((item) => item === value) ?? null;
}

/** 이미지 주소 쿼리. 하나라도 비었거나 꼴이 틀리면 null(→ 400). 모양 값도 목록 밖이면 기본값으로 바꾸지 않고 거절한다 */
export function parsePhraseQuery(params: URLSearchParams): PhraseQuery | null {
  const volume = params.get("v")?.trim() ?? "";
  const page = params.get("p") ?? "";
  const start = position(params.get("s"));
  const end = position(params.get("e"));
  const format = oneOf(PHOTO_FORMATS, params.get("f"));
  const bg = oneOf<CardBackground>(CARD_BACKGROUNDS, params.get("bg"));
  const src = oneOf<SourceMode>(SOURCE_MODES, params.get("src"));
  if (!volume || volume.length > VOLUME_MAX || !PAGE.test(page) || !start || !end || !format || !bg || !src) {
    return null;
  }
  return {
    volume,
    page: Number(page),
    startChunkIndex: start[0],
    startOffset: start[1],
    endChunkIndex: end[0],
    endOffset: end[1],
    format,
    bg,
    src,
  };
}
