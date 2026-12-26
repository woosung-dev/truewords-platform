"use client";

// 원문 단락 하나를 그린다 — 보이는 문단 고르기, 형광펜·카드·검색어 밑줄, 단락 번호 버튼. 화면 상태는 모두 prop 으로 받는다.
import type { WordChunk } from "@truewords/api-client-ts/types";
import { NotebookPen } from "lucide-react";
import { Fragment, memo, type ReactNode, type RefObject, useMemo, useRef } from "react";
import { CardMarkOverlay, useMarkedParagraphs } from "@/features/hoondok/cards/components/words-card";
import { verseNumber } from "../api";
import {
  type Decoration,
  type Paragraph,
  partsToRanges,
  segmentChunk,
  splitParagraphs,
  type Segment as TextPiece,
} from "../highlight-range";
import { markSearchTerms } from "../search-highlight";

/** 조각 하나. 형광펜(바깥) → 책갈피 카드 밑줄 → 검색어 밑줄 → 낭독이 건너뛰는 글자(안쪽) 순서로 감싼다. */
function PieceText({ piece }: { piece: TextPiece }) {
  let node: ReactNode = piece.text;
  if (piece.isSkipped) node = <span className="verse__skip">{node}</span>;
  if (piece.isSearchHit) node = <mark className="sq-hit">{node}</mark>;
  if (piece.isCardMark) node = <span className="wd-card-ul">{node}</span>;
  if (piece.highlight)
    node = (
      <mark className={`hl hl-${piece.highlight.color}`} data-hl-id={piece.highlight.id}>
        {node}
      </mark>
    );
  return node;
}

// 원문 PDF 의 쪽 이동 링크 글자만 남은 문단
const JUNK_PARAGRAPH = /^\s*(back|top)\s*$/i;
// 장·절 제목 줄 ("제 1 장창조원리", "제2절 …", "Ⅰ. 하나님의 이성성상") — 짧은 줄만
const HEADING_PARAGRAPH = /^\s*(제\s*\d{1,3}\s*[편장절]|[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+\s*\.)/;

function isJunkParagraph(text: string) {
  return JUNK_PARAGRAPH.test(text);
}

/** 이 청크에서 화면에 보이는 문단인지 가리는 함수. 본문 표시와 듣기·분량이 같은 규칙을 쓴다 —
 *  칸 경계 구간은 서버가 정한 범위(문단 경계)만 보이고,
 *  쪽 이동 찌꺼기("back") 문단과 서버가 고른 책 안 차례 문단(hidden_starts)은 어디서나 감춘다. */
function isVisibleParagraph(chunk: WordChunk): (paragraph: Paragraph) => boolean {
  const viewStart = chunk.view_start ?? 0;
  const viewEnd = chunk.view_end ?? chunk.display_text.length;
  const hidden = new Set(chunk.hidden_starts ?? []);
  return (paragraph) =>
    paragraph.start >= viewStart &&
    paragraph.start < viewEnd &&
    !hidden.has(paragraph.start) &&
    !isJunkParagraph(paragraph.text);
}

/** 화면에 보이는 글 — view 범위 안에서 차례·찌꺼기 문단을 뺀 것. 듣기와 구간 분량에 쓴다. */
export function visibleText(chunk: WordChunk) {
  return splitParagraphs(chunk.display_text)
    .filter(isVisibleParagraph(chunk))
    .map((paragraph) => paragraph.text)
    .join("\n\n");
}

/** 낭독할 글 — 보이는 글에서 이 책이 읽지 않는 글자(skip_ranges)를 뺀 것. AI 목소리는 서버가 같은 규칙으로 뺀다. */
export function spokenText(chunk: WordChunk) {
  const skips = chunk.skip_ranges ?? [];
  if (skips.length === 0) return visibleText(chunk);
  return splitParagraphs(chunk.display_text)
    .filter(isVisibleParagraph(chunk))
    .map((paragraph) => {
      let text = "";
      let at = paragraph.start;
      for (const { start, end } of skips) {
        if (end <= at || start >= paragraph.end) continue;
        text += chunk.display_text.slice(at, Math.max(start, at));
        // 문장 끝 바로 뒤 출처를 빼면 다음 문장이 붙는다 — 문장이 나뉘도록 한 칸 띄운다
        if (/[.?!]$/.test(text)) text += " ";
        at = Math.min(end, paragraph.end);
      }
      return text + chunk.display_text.slice(at, paragraph.end);
    })
    .filter((text) => text.trim())
    .join("\n\n");
}

function isHeadingParagraph(text: string) {
  return text.length <= 60 && HEADING_PARAGRAPH.test(text);
}

/** 단락 하나. 형광펜은 고른 구절만 감싼다(API-HD-053) — 구간 계산은 ../highlight-range 가 맡는다.
 *  표시는 서버가 정리한 display_text(문단 "\n\n")이고, 인용은 원본 text 를 쓴다.
 *  문단 span 의 글자는 display_text 조각 그대로여야 한다 — 선택 → 오프셋 계산이 data-start 와 글자 수로 위치를 잡는다.
 *  낭독·선택 상태가 바뀔 때 장 전체를 다시 그리지 않게 memo 로 감싼다 — prop 은 모두 값이거나 고정된 참조다. */
export const Verse = memo(function Verse({
  chunk,
  decorations,
  isSelected,
  isSpeaking,
  onSelect,
  cardText,
  cardRibbonRef,
  isArrival,
  searchQuery,
}: {
  /** view_start·view_end 가 있으면 그 범위의 문단만 보인다(칸 경계 구간, API-HD-016) */
  chunk: WordChunk;
  /** 이 단락에 걸친 형광펜 구간 */
  decorations: Decoration[];
  isSelected: boolean;
  isSpeaking: boolean;
  onSelect: (chunkId: string) => void;
  /** 오늘의 책갈피가 꽂힌 단락이면 카드 본문 (PLAN-HD-012) — 그 문장에 밑줄·여백 리본 */
  cardText?: string | null;
  cardRibbonRef?: RefObject<HTMLSpanElement | null>;
  /** 검색·나의 기록·이어 읽기로 들어온 단락 — 도착 순간에만 은은하게 번졌다 사라진다 */
  isArrival?: boolean;
  /** 검색으로 들어온 단락이면 검색어. 밑줄은 저장하지 않는 임시 표시다(형광펜 = 배경색과 구분) */
  searchQuery?: string;
}) {
  const number = verseNumber(chunk.chunk_index);
  const text = chunk.display_text;
  const skipRanges = chunk.skip_ranges;
  const marked = useMarkedParagraphs(text, cardText);
  const pieces = useMemo(() => {
    // 책갈피 카드 밑줄이 있는 단락에는 검색어 밑줄을 긋지 않는다(원래 규칙 그대로)
    const extra: Decoration[] = marked
      ? marked.paragraphs.flatMap((paragraph) =>
          partsToRanges(paragraph.key, paragraph.parts, (part) => part.isMarked).map((range) => ({
            kind: "card" as const,
            ...range,
          })),
        )
      : searchQuery
        ? splitParagraphs(text).flatMap((paragraph) =>
            partsToRanges(paragraph.start, markSearchTerms(paragraph.text, searchQuery), (part) => part.hit).map(
              (range) => ({ kind: "search" as const, ...range }),
            ),
          )
        : [];
    const skipped = (skipRanges ?? []).map((range) => ({ kind: "skip" as const, ...range }));
    return segmentChunk(text, extra.length || skipped.length ? [...decorations, ...extra, ...skipped] : decorations);
  }, [text, decorations, marked, searchQuery, skipRanges]);
  // 문단만 골라내고 글자는 그대로라 형광펜 오프셋이 맞는다
  const isVisible = isVisibleParagraph(chunk);
  const visible = pieces.filter(({ paragraph }) => isVisible(paragraph));
  // 다음 칸 첫 청크에서 가져온 꼬리 — 앞 단락에 이어지는 글이라 번호를 다시 달지 않는다
  const isTail = chunk.view_end != null;
  const verseRef = useRef<HTMLParagraphElement>(null);
  if (visible.length === 0) return null;
  const className = [
    "verse",
    isTail && "verse--tail",
    isSelected && "verse--on",
    isSpeaking && "verse--speaking",
    marked && "verse--card",
    marked && !marked.isMatched && "verse--card-all",
    isArrival && "verse--arrive",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <p
      className={className}
      id={`verse-${chunk.chunk_index}`}
      data-chunk-index={chunk.chunk_index}
      data-chunk-id={chunk.chunk_id}
      ref={verseRef}
    >
      {marked && cardRibbonRef && (
        <CardMarkOverlay verseRef={verseRef} isMatched={marked.isMatched} ribbonRef={cardRibbonRef} />
      )}
      {/* 본문 전체를 버튼으로 만들면 긴 인용문이 링크 이름이 된다(DES §2.2) — 번호만 조작 대상이다 */}
      {isTail ? (
        <span className="verse__n" aria-hidden="true" />
      ) : (
        <button
          type="button"
          className="verse__n"
          aria-label={`단락 ${number} 표시하기`}
          onClick={() => onSelect(chunk.chunk_id)}
        >
          {number}
        </button>
      )}
      <span className="verse__tx">
        {visible.map(({ paragraph, segments }) => (
          <span
            key={paragraph.start}
            className={isHeadingParagraph(paragraph.text) ? "verse__para verse__para--h" : "verse__para"}
            data-start={paragraph.start}
          >
            {segments.map((piece) => (
              <Fragment key={piece.start}>
                <PieceText piece={piece} />
                {piece.memoAfter.map((id) => (
                  // 메모 표지는 글자가 아니다 — 선택·오프셋 계산에서 빠지도록 data-hl-ui 로 표시한다
                  <button
                    key={id}
                    type="button"
                    className="hl-memo"
                    data-hl-ui=""
                    data-hl-memo={id}
                    aria-label="노트 보기"
                  >
                    <NotebookPen size={14} aria-hidden="true" />
                  </button>
                ))}
              </Fragment>
            ))}
          </span>
        ))}
      </span>
    </p>
  );
});
