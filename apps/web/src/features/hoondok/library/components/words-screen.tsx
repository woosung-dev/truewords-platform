"use client";

// SCR-PWA-009 원문 뷰. PLAN-HD-007 로 장 목차(API-HD-024)·이어 읽기(API-HD-025)가 붙었다. 단락 단위는 Qdrant 청크다(§2-12).
// 공개 AI 요약이 있는 칸은 읽기 도구 "AI 요약"이 전체 화면 요약(SummaryScreen)을 연다 — 요약이 없는 칸은 도구가 없다.
// PLAN-HD-008 로 표시 텍스트(display_text)·브라우저 음성 듣기(../tts)가 더해졌다.
// PLAN-HD-011 로 듣기는 AI 목소리(단락 mp3)가 기본이고 브라우저 음성은 대체 경로다.
// API-HD-053 로 형광펜·메모는 사용자가 고른 구절 단위다. 본문을 눌러 단락 시트를 여는 경로는 없앴다 — 글자 선택과
// 다툰다. 단락 시트는 번호 버튼으로만 연다.
// 폰·태블릿에서 듣기 바(.wd-chrome)와 하단 독은 내리면 접히고 올리면 앱바 아래로 돌아온다(use-reading-chrome).
import { useQuery } from "@tanstack/react-query";
import { ApiError } from "@truewords/api-client-ts";
import type { HighlightItem, WordChunk } from "@truewords/api-client-ts/types";
import { ArrowDown, BookOpenText, NotebookPen } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Fragment,
  type MouseEvent,
  memo,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { AuthorityBadge } from "@/components/hoondok";
import {
  CardMarkOverlay,
  CardPulloutBar,
  useMarkedParagraphs,
  useWordsCard,
} from "@/features/hoondok/cards/components/words-card";
import { isHoondokCardsEnabled } from "@/features/hoondok/flag";
import { sectionsKey, wordsKey } from "@/features/hoondok/query-keys";
import { useHoondokScreenTitle } from "@/features/hoondok/screen-title";
import { handleSegmentKeyDown } from "@/features/hoondok/segmented-keyboard";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { useVolumeMeditateNotes } from "../../note/use-meditate-notes";
import { SummaryMarks, usePublishedSummaries } from "../../summaries/marks";
import { summariesAt, summaryPositionSet } from "../../summaries/section-link";
import { libraryAPI, verseNumber, type WordsQuery, wordsHref, wordsPageHref } from "../api";
import { chapterMeditateNotes } from "../chapter-notes";
import { readHintDismissed, readLastColor, writeHintDismissed, writeLastColor } from "../highlight-prefs";
import {
  anchorHighlights,
  type Decoration,
  findWholeChunkHighlight,
  type HighlightColor,
  highlightInput,
  inputFromItem,
  MAX_QUOTE,
  partsToRanges,
  segmentChunk,
  splitParagraphs,
  type Segment as TextPiece,
  type TextRange,
  toHighlightColor,
  wholeChunkRange,
} from "../highlight-range";
import { writeLastReading } from "../last-reading";
import { useMeditateDrafts } from "../meditate-drafts";
import { cutPhrase, PHRASE_MAX } from "../phrase-image";
import { ancestorsOf, chapterProgress } from "../read-ranges";
import { readerStyle } from "../reader-prefs";
import { charsMinutes, chunksMinutes } from "../reading-time";
import { sectionAt } from "../resume";
import { hasSearchHit, markSearchTerms } from "../search-highlight";
import { TtsBar } from "../tts/tts-bar";
import { useReadAloud } from "../tts/use-read-aloud";
import { type AiVoiceId, chunkSentenceAudioUrl } from "../tts/voice-api";
import { bookmarkExcerpt, useBookmarks, useBookmarkWriter } from "../use-bookmarks";
import { useReadingSync, useReadRanges } from "../use-read-sync";
import { useReaderSettings } from "../use-reader-settings";
import { isPendingHighlight, useHighlights, useHighlightWriter, useSavedReadingPosition } from "../use-reading";
import { useReadingChrome } from "../use-reading-chrome";
import { type HighlightActions, HighlightLayer } from "./highlight-layer";
import { HighlightNotes } from "./highlight-notes";
import { MeditateCard } from "./meditate-card";
import { MemoSheet, RecordGateSheet } from "./memo-sheet";
import { PassageSheet } from "./passage-sheet";
import { PhraseShareSheet } from "./phrase-share-sheet";
import { ReaderDock } from "./reader-dock";
import { ReaderHeaderActions } from "./reader-header-actions";
import { ReaderSettingsActions, ReaderSettingsBody, ReaderUnsavedMark } from "./reader-settings-panel";
import { ReaderSettingsSheet } from "./reader-settings-sheet";
import { ReaderSheet } from "./reader-sheet";
import { ReaderToast, useReaderToast } from "./reader-toast";
import { type ReaderAction, readerTools } from "./reader-tools";
import { ReadingEnd, type ReadingEndPlace } from "./reading-end";
import { SummaryScreen } from "./summary-screen";
import { tocLabel, WordsToc } from "./words-toc";

type Sheet = "passage" | "toc" | "note" | "memo" | "gate" | "gate-bookmark" | "erase" | "share" | "settings";

// PC(결정 18, 2026-12-20 7차): 1400px 부터 목차 · 본문 · 오른쪽 칸(노트 | 읽기 설정) 세 칸이다(library.css 와 같은 값).
// 그보다 좁으면(1224~1399 는 목차 | 본문 두 칸) 노트와 읽기 설정을 시트로 연다.
const SIDE_TABS = [
  { id: "note", label: "노트" },
  { id: "settings", label: "읽기 설정" },
] as const;
type SideTab = (typeof SIDE_TABS)[number]["id"];
const WIDE_READER = "(min-width: 1400px)";
// PC(≥1024)는 하단 독 대신 본문 칸 아래 도구줄을 쓴다(library.css 와 같은 값)
const PC_READER = "(min-width: 1024px)";
function subscribeMedia(query: string) {
  return (onChange: () => void) => {
    if (typeof window.matchMedia !== "function") return () => {};
    const media = window.matchMedia(query);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  };
}
const subscribeWideReader = subscribeMedia(WIDE_READER);
const subscribePcReader = subscribeMedia(PC_READER);
/** 미디어 쿼리가 맞는가. 서버·matchMedia 없는 환경(jsdom)은 좁은 화면으로 본다 */
function useMedia(query: string, subscribe: (onChange: () => void) => () => void): boolean {
  return useSyncExternalStore(
    subscribe,
    () => typeof window.matchMedia === "function" && window.matchMedia(query).matches,
    () => false,
  );
}
/** 오른쪽 칸을 두는 넓은 화면인가 */
function useWideReader(): boolean {
  return useMedia(WIDE_READER, subscribeWideReader);
}
/** 본문 칸 아래 도구줄을 쓰는 PC 화면인가 */
function usePcReader(): boolean {
  return useMedia(PC_READER, subscribePcReader);
}
/** 노트 시트 대상 — 새로 고른 구절(저장할 때 이 색으로 칠한다) 또는 이미 칠한 형광펜 */
type MemoTarget = { range: TextRange; color: HighlightColor } | { id: string };

const HIGHLIGHT_HINT = "칠할 구절을 길게 눌러 고르세요. PC에서는 끌어서 고를 수 있어요.";
const SAVE_FAILED = "기록을 저장하지 못했어요. 연결을 확인하고 다시 시도해 주세요.";
const TOO_LONG = "한 번에 4,000자까지 칠할 수 있어요. 조금 줄여서 골라 주세요.";
const PHRASE_TOO_LONG = `사진에는 ${PHRASE_MAX}자까지 담을 수 있어요. 조금 줄여서 골라 주세요.`;
const NO_DECORATIONS: Decoration[] = [];

/** ≥1024px 본문 칸 아래에 붙는 도구줄(결정 59·64). 폰·태블릿은 하단 독(ReaderDock)이 같은 도구를 보인다. */
function ReaderBar({ hasSummary, onAction }: { hasSummary: boolean; onAction: (action: ReaderAction) => void }) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: fieldset 은 기본 테두리·여백·min-width 가 생겨 툴바 배치가 바뀐다
    <div className="reader reader--top" role="group" aria-label="읽기 도구">
      {readerTools(hasSummary).map(({ action, label, Icon }) => (
        <button
          key={action}
          type="button"
          className={action === "toc" ? "reader__toc" : undefined}
          onClick={() => onAction(action)}
        >
          <Icon size={22} aria-hidden="true" />
          {label}
        </button>
      ))}
    </div>
  );
}

/** 조각 하나. 형광펜(바깥) → 책갈피 카드 밑줄 → 검색어 밑줄(안쪽) 순서로 감싼다. */
function PieceText({ piece }: { piece: TextPiece }) {
  let node: ReactNode = piece.text;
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

/** 화면에 보이는 글 — view 범위 안에서 차례·찌꺼기 문단을 뺀 것. 듣기와 구간 분량에 쓴다. */
function visibleText(chunk: WordChunk) {
  const viewStart = chunk.view_start ?? 0;
  const viewEnd = chunk.view_end ?? chunk.display_text.length;
  const hidden = new Set(chunk.hidden_starts ?? []);
  return splitParagraphs(chunk.display_text)
    .filter(
      (paragraph) =>
        paragraph.start >= viewStart &&
        paragraph.start < viewEnd &&
        !hidden.has(paragraph.start) &&
        !isJunkParagraph(paragraph.text),
    )
    .map((paragraph) => paragraph.text)
    .join("\n\n");
}

function isHeadingParagraph(text: string) {
  return text.length <= 60 && HEADING_PARAGRAPH.test(text);
}

/** 단락 하나. 형광펜은 고른 구절만 감싼다(API-HD-053) — 구간 계산은 ../highlight-range 가 맡는다.
 *  표시는 서버가 정리한 display_text(문단 "\n\n")이고, 인용은 원본 text 를 쓴다.
 *  문단 span 의 글자는 display_text 조각 그대로여야 한다 — 선택 → 오프셋 계산이 data-start 와 글자 수로 위치를 잡는다.
 *  낭독·선택 상태가 바뀔 때 장 전체를 다시 그리지 않게 memo 로 감싼다 — prop 은 모두 값이거나 고정된 참조다. */
const Verse = memo(function Verse({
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
    return segmentChunk(text, extra.length ? [...decorations, ...extra] : decorations);
  }, [text, decorations, marked, searchQuery]);
  // 칸 경계 구간은 서버가 정한 범위(문단 경계)만 보인다. 글자는 그대로라 형광펜 오프셋이 맞는다.
  // 쪽 이동 찌꺼기("back") 문단과 서버가 고른 책 안 차례 문단(hidden_starts)은 어디서나 감춘다.
  const viewStart = chunk.view_start ?? 0;
  const viewEnd = chunk.view_end ?? text.length;
  const hidden = new Set(chunk.hidden_starts ?? []);
  const visible = pieces.filter(
    ({ paragraph }) =>
      paragraph.start >= viewStart &&
      paragraph.start < viewEnd &&
      !hidden.has(paragraph.start) &&
      !isJunkParagraph(paragraph.text),
  );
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

export function WordsScreen({
  volume,
  page,
  chunkId,
  section,
  at,
  cardId,
  searchQuery,
  isResume,
}: {
  volume: string;
  page: number;
  chunkId?: string;
  section?: number;
  /** 이 청크를 품는 구간을 연다(URL at). 이어 읽기 링크가 쓴다 */
  at?: number;
  /** 홈 이어 읽기 카드로 들어왔을 때(URL from=resume). 표시용이라 원문 API 로 보내지 않는다 */
  isResume?: boolean;
  /** 검색 결과로 들어왔을 때의 검색어(URL q). 원문 API 로 보내지 않고 화면 표시에만 쓴다 */
  searchQuery?: string;
  /** 오늘의 책갈피에서 "봉투에 다시 넣기" 로 왔을 때의 카드 id (PLAN-HD-012). chunk_id 단락 안 문장에 밑줄을 긋는다 */
  cardId?: string;
}) {
  const wordsCard = useWordsCard(cardId, chunkId);
  const cardRibbonRef = useRef<HTMLSpanElement>(null);
  const [selectedChunkId, setSelectedChunkId] = useState<string | null>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  // 전체 화면 AI 요약이 열려 있는가(지역 상태 — 원문 주소는 그대로다)
  const [isSummaryOpen, setIsSummaryOpen] = useState(false);
  // 읽기 끝 묵상 카드가 열려 있는가(지역 상태 — 누를 때만 연다)
  const [isMeditateOpen, setIsMeditateOpen] = useState(false);
  // 묵상 답 중 아직 저장하지 않은 글 — 카드를 닫았다 열어도, 로그인하고 돌아와도 남는다(요약·질문 번호마다)
  const meditateDrafts = useMeditateDrafts();
  const [memoTarget, setMemoTarget] = useState<MemoTarget | null>(null);
  /** 노트가 있는 형광펜을 지우기 전 확인 — 지우는 순간의 값을 들고 있어 되돌리기가 그대로 되살린다 */
  const [eraseItem, setEraseItem] = useState<HighlightItem | null>(null);
  /** 사진으로 보낼 구절(SCR-PWA-024 모양 시트) */
  const [shareRange, setShareRange] = useState<TextRange | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  // 첫 사용 안내를 닫았는가(이 기기). 원문은 브라우저에서만 불러오므로 서버 렌더에는 이 안내가 없다.
  const [isHintDismissed, setIsHintDismissed] = useState(readHintDismissed);
  const [showSearchMarks, setShowSearchMarks] = useState(true);
  // 읽기 설정(글꼴·정렬·크기·간격). 본문 칸의 CSS 변수로만 걸려 단락 DOM·형광펜 기준(글자 위치)은 그대로다
  const readerSettings = useReaderSettings();
  const isWide = useWideReader();
  const isPc = usePcReader();
  const [sideTab, setSideTab] = useState<SideTab>("note");
  const citedNoticeRef = useRef<HTMLParagraphElement>(null);
  const rootRef = useRef<HTMLElement>(null);
  const chromeAnchorRef = useRef<HTMLDivElement>(null);
  const chromeRef = useRef<HTMLDivElement>(null);
  const { user, isLoading: isUserLoading } = useCurrentUser();
  const isLoggedIn = Boolean(user);
  const userId = user?.id ?? null;
  const summaries = usePublishedSummaries(volume);
  const router = useRouter();

  const wordsQuery: WordsQuery = { chunkId, section, at };
  const query = useQuery({
    queryKey: wordsKey(volume, page, wordsQuery),
    queryFn: ({ signal }) => libraryAPI.words(volume, page, wordsQuery, signal),
    retry: false,
    // [가정] 말씀 본문은 권리가 허용된 데이터만 보여준다(#307 권리 규칙과 함께 들어온 값).
    // 권리가 바뀌면 다음에 열 때 바로 반영되고 원문이 메모리 캐시에 남지 않도록, 캐시하지 않고 열 때마다 다시 받는다.
    staleTime: 0,
    gcTime: 0,
  });
  const sections = useQuery({
    queryKey: sectionsKey(volume),
    queryFn: ({ signal }) => libraryAPI.sections(volume, signal),
    retry: false,
    staleTime: 0,
  });
  useHoondokScreenTitle(query.isSuccess ? query.data.work_title : null);

  const highlights = useHighlights(volume, isLoggedIn);
  // 노트 맨 위의 묵상 답 — 권으로 받고 지금 장의 요약으로 거른다
  const volumeMeditate = useVolumeMeditateNotes(userId, volume);
  const toast = useReaderToast();
  const showToast = toast.show;
  const bookmarks = useBookmarks(isLoggedIn, volume);
  const bookmarkWriter = useBookmarkWriter();
  const highlightWriter = useHighlightWriter(volume, () => showToast(SAVE_FAILED));
  const doc = query.isSuccess ? query.data : null;
  useReadingChrome(rootRef, chromeAnchorRef, chromeRef, doc !== null);
  const firstChunkIndex = doc?.chunks[0]?.chunk_index ?? null;
  // 이어 읽기 도착 단락. 머리줄 "읽던 자리"로 페이지 중간 단락을 남길 수 있어, 저장값(at)이 이 페이지 본문 단락이면
  // 그 단락이고 아니면 구간 첫 단락이다.
  const isAtBody = at !== undefined && Boolean(doc?.chunks.some((c) => c.chunk_index === at && c.view_end == null));
  const resumeIndex = isResume && firstChunkIndex !== null ? (isAtBody ? (at ?? null) : firstChunkIndex) : null;
  // 이어 읽기: 로그인은 계정(API-HD-025)에만, 비로그인은 이 기기에만 남긴다. 페이지를 열 때 한 번이라 스크롤마다 보내지 않는다.
  // 같은 값 반복 PUT 은 훅이 막는다. 비로그인 기기 값과 읽음 표시는 로그인 뒤 계정으로 한 번 올린다(useReadingSync).
  // 이어 읽기로 들어오면 도착 단락을 다시 남긴다 — 구간 첫 단락으로 덮으면 남겨 둔 읽던 자리가 사라진다.
  const openedIndex = resumeIndex ?? firstChunkIndex;
  useSavedReadingPosition(isLoggedIn, volume, openedIndex);
  useReadingSync(userId);
  const isGuest = !isUserLoading && !user;
  const lastVolume = doc?.volume ?? null;
  const lastPage = doc?.page ?? null;
  useEffect(() => {
    if (isGuest && lastVolume && openedIndex !== null)
      writeLastReading({ volume: lastVolume, chunkIndex: openedIndex });
  }, [isGuest, lastVolume, openedIndex]);
  const readRanges = useReadRanges(volume, userId);

  // 목차·검색 결과·나의 기록으로 들어오면 목표 단락이 페이지 중간일 수 있다 — 그 단락까지 한 번 내려 준다.
  // 목차는 장 시작 단락, 검색·나의 기록은 chunk_id 가 가리키는 단락이다.
  const tocStart = sections.data?.sections.find((item) => item.position === section)?.start_chunk_index ?? null;
  const citedIndex = chunkId ? (doc?.chunks.find((chunk) => chunk.chunk_id === chunkId)?.chunk_index ?? null) : null;
  const scrollTarget = tocStart ?? citedIndex;
  // 목차로 장·절에 들어오면 시작 단락 바로 위에 "이 장(절)의 AI 요약" 표지를 둔다 — 머리에 두면 스크롤로 지나친다.
  // 절 요약은 같은 제목의 하위 절 칸에도 붙는다(summaries/section-link).
  const chapterMarks = summariesAt(summaries.data ?? [], sections.data?.sections ?? [], section);
  const chapterSummaries = chapterMarks.items;
  const marksAtStart =
    tocStart !== null && chapterSummaries.length > 0 && Boolean(doc?.chunks.some((c) => c.chunk_index === tocStart));
  // 이어 읽기 도착이 구간 첫 단락이면 그 위 라벨, 페이지 중간 단락이면 그 단락이 도착 자리다. 화면 밖일 때만 내린다 —
  // 이미 보이는데 내리면 위의 장 머리글이 앱바 뒤로 가려진다.
  const isResumeLabeled = resumeIndex !== null && resumeIndex === firstChunkIndex;
  useEffect(() => {
    if (resumeIndex === null) return;
    const label = document.getElementById(isResumeLabeled ? "wd-resume" : `verse-${resumeIndex}`);
    if (!label) return;
    const { top, bottom } = label.getBoundingClientRect();
    if (top >= 0 && bottom <= window.innerHeight) return;
    label.scrollIntoView?.({ block: "start" });
  }, [resumeIndex, isResumeLabeled]);
  // 이어 읽기가 아닌 ?at= (오늘 훈독 "책에서 읽기"·목차 단락 묶음)도 그 단락이 구간 중간이고 화면 밖이면 한 번 내린다.
  // 도착 라벨·강조는 이어 읽기에만 둔다. [가정] 시안의 도착 깜박임은 두지 않는다.
  const atIndex = !isResume && isAtBody && at !== firstChunkIndex ? (at ?? null) : null;
  useEffect(() => {
    if (atIndex === null) return;
    const verse = document.getElementById(`verse-${atIndex}`);
    if (!verse) return;
    const { top, bottom } = verse.getBoundingClientRect();
    if (top >= 0 && bottom <= window.innerHeight) return;
    verse.scrollIntoView?.({ block: "start" });
  }, [atIndex]);
  useEffect(() => {
    if (scrollTarget === null || lastPage === null) return;
    const target = document.getElementById(marksAtStart ? "wd-sum-marks" : `verse-${scrollTarget}`);
    // 검색어가 긴 단락 뒤쪽에 있으면 단락 머리 대신 첫 검색어를 화면 가운데로 보낸다.
    const hit = target?.querySelector(".sq-hit");
    // jsdom 에는 scrollIntoView 가 없다 — 없으면 아무 일도 하지 않는다.
    if (hit) hit.scrollIntoView?.({ block: "center" });
    else target?.scrollIntoView?.({ block: "start" });
  }, [scrollTarget, lastPage, marksAtStart]);

  // 듣기: 단락(청크)마다 표시 텍스트를 읽는다. 구간이 바뀌면 멈추고 처음 상태로 돌아간다.
  const docChunks = doc?.chunks;
  // 형광펜을 이 페이지 단락별 구간으로 — 다른 페이지 단락에 걸친 부분은 그리지 않는다
  const decorationsByChunk = useMemo(
    () => anchorHighlights(highlights.items, docChunks ?? []),
    [highlights.items, docChunks],
  );
  // 칸 마지막 구간 끝에 붙은 다음 칸 꼬리(view_end)는 앞 단락에 잇는 글이라 단락 수·듣기에서 뺀다
  const bodyChunks = useMemo(() => (docChunks ?? []).filter((chunk) => chunk.view_end == null), [docChunks]);
  const speechParagraphs = useMemo(
    () => bodyChunks.map((chunk) => ({ id: chunk.chunk_id, text: visibleText(chunk) })),
    [bodyChunks],
  );
  // 구간 분량 — 꼬리(view_end) 청크까지 포함한 보이는 글자 수. 렌더마다 단락을 다시 나누지 않게 기억한다
  const pageChars = useMemo(
    () => (docChunks ?? []).reduce((sum, chunk) => sum + visibleText(chunk).length, 0),
    [docChunks],
  );
  // 단락 번호를 누르면 단락 시트를 연다. memo 된 Verse 가 다시 그려지지 않게 참조를 고정한다
  const openPassage = useCallback((chunkKey: string) => {
    setSelectedChunkId(chunkKey);
    setHint(null);
    setSheet("passage");
  }, []);
  // AI 목소리는 청크 id 만 보낸다 — 서버가 같은 display_text 를 조회해 합성한다(임의 텍스트 합성 금지).
  const audioUrl = useCallback(
    (index: number, sentence: number, voice: AiVoiceId) =>
      chunkSentenceAudioUrl(speechParagraphs[index]?.id ?? "", sentence, voice),
    [speechParagraphs],
  );
  const reader = useReadAloud(speechParagraphs, `${volume}|${lastPage ?? ""}`, audioUrl);
  const isReading = reader.status === "playing" || reader.status === "paused";
  const speakingIndex = isReading ? (bodyChunks[reader.currentIndex]?.chunk_index ?? null) : null;
  useEffect(() => {
    if (speakingIndex === null) return;
    // 읽는 단락을 화면 가운데로 따라간다. jsdom 에는 scrollIntoView 가 없다.
    document.getElementById(`verse-${speakingIndex}`)?.scrollIntoView?.({ block: "center", behavior: "smooth" });
  }, [speakingIndex]);

  if (query.isPending)
    return (
      <section className="col col--read" data-reader="">
        <div className="wd-loading" role="status" aria-busy="true">
          {/* 문구는 스크린리더용, 화면에는 머리글·단락 자리만 보인다(PLAN-HD-008 트랙 C) */}
          <span className="wd-sr">원문을 불러오고 있어요</span>
          <span className="wd-skel wd-skel--head" aria-hidden="true" />
          <span className="wd-skel wd-skel--meta" aria-hidden="true" />
          {[0, 1, 2, 3].map((index) => (
            <span key={index} className="wd-skel wd-skel--verse" aria-hidden="true" />
          ))}
        </div>
      </section>
    );
  if (query.isError || !doc) {
    const isMissing = query.error instanceof ApiError && query.error.status === 404;
    return (
      <section className="col col--read" data-reader="">
        <div className="empty" role="status">
          <span className="empty__ic">
            <BookOpenText size={26} />
          </span>
          <p className="empty__title">{isMissing ? "이 원문을 열 수 없어요" : "원문을 불러오지 못했어요"}</p>
          <p className="empty__body">
            {isMissing
              ? "원문 공개가 허용되지 않았거나 해당 구간을 찾을 수 없어요."
              : "연결을 확인하고 다시 시도해 주세요."}
          </p>
          {!isMissing && (
            <button className="btn btn-line" type="button" onClick={() => void query.refetch()}>
              다시 시도
            </button>
          )}
          <Link className="btn btn-line" href="/library">
            서고로 돌아가기
          </Link>
        </div>
      </section>
    );
  }

  const tocSections = sections.data?.sections ?? [];
  // 공개된 절 요약이 있는 장과 그 절 — 목차에 "AI 요약" 표지를 붙인다
  const summaryPositions = summaryPositionSet(summaries.data ?? [], tocSections);
  const currentSection = doc.section ?? null;
  const sectionDetail = currentSection
    ? (tocSections.find((item) => item.position === currentSection.position) ?? null)
    : null;
  // 장·절이면 그 칸을 품는 위 목차(편 › 장)를 머리글 위에 작게 보인다 — 목차 속 자리
  const parentPath = sectionDetail
    ? ancestorsOf(tocSections, sectionDetail)
        .map((item) => item.title)
        .join(" › ")
    : "";
  const selectedChunk = doc.chunks.find((chunk) => chunk.chunk_id === selectedChunkId) ?? null;
  // 지금 칸의 공개 요약 — 머리 표지와 같은 기준. 장은 그 아래 절 요약까지, 절은 그 절 요약만. 전체 화면 요약이 글로 보인다.
  const sectionMarks = summariesAt(summaries.data ?? [], tocSections, currentSection?.position);
  const sectionSummaries = sectionMarks.items;
  // 요약이 있다고 확인된 칸만 "AI 요약" 도구와 "오늘 말씀 읽었습니다"를 보인다. 불러오는 중·실패도 숨긴다 —
  // 버튼이 나타났다 사라지며 자리가 흔들리지 않게 한다. 요약이 사라지면(다른 칸으로 이동) 열린 요약 화면도 닫힌다.
  const hasSummary = summaries.isSuccess && sectionSummaries.length > 0;
  // 닫힌 채로 남겨야 요약이 다시 생겨도(요약 있는 칸으로 돌아옴) 저절로 열리지 않는다.
  // 위에 이른 return 이 있어 effect 대신 렌더 중에 고친다(React 가 바로 다시 그린다).
  if (isSummaryOpen && !hasSummary) setIsSummaryOpen(false);
  // 묵상 카드는 요약 있는 칸의 마지막 구간에서만 — 그 칸의 첫 공개 요약 질문을 쓴다 [가정]
  const isSectionEnd = currentSection !== null && (doc.section_part ?? 1) === (doc.section_parts ?? 1);
  const meditateSummaryId = hasSummary && isSectionEnd ? (sectionSummaries[0]?.id ?? null) : null;
  if (isMeditateOpen && !meditateSummaryId) setIsMeditateOpen(false);
  const chapterMeditate = chapterMeditateNotes(volumeMeditate.data ?? [], sectionSummaries);
  // 이 장에 요약이 있을 때만 묵상을 못 불러온 것이 노트에 의미가 있다(요약이 없으면 묵상도 없다)
  const retryMeditate =
    volumeMeditate.isError && sectionSummaries.length > 0 ? () => void volumeMeditate.refetch() : undefined;
  const openSummary = () => {
    setHint(null);
    setIsSummaryOpen(true);
  };
  /** 요약의 근거 단락을 원문에서 읽는다. 지금 구간에 있으면 요약을 닫고 그 단락으로, 아니면 그 단락이 있는 구간으로 간다. */
  const openSource = (evidence: { chunk_index: number; chunk_id: string }) => {
    setIsSummaryOpen(false);
    if (!doc.chunks.some((chunk) => chunk.chunk_index === evidence.chunk_index)) {
      router.push(wordsHref(volume, evidence.chunk_id));
      return;
    }
    // 요약 화면이 빠진 다음 프레임에 내린다. jsdom 에는 scrollIntoView 가 없다.
    requestAnimationFrame(() =>
      document
        .getElementById(`verse-${evidence.chunk_index}`)
        ?.scrollIntoView?.({ block: "center", behavior: "smooth" }),
    );
  };
  const currentPath = `${wordsHref(volume)}?page=${doc.page}`;
  const workTitle = doc.work_title;
  // 구간 분량과 칸 안 위치(API-HD-016 section_part/parts). 목차가 없는 권은 칸 정보를 쓰지 않는다.
  const pageMinutes = charsMinutes(pageChars);
  const firstIndex = doc.chunks[0]?.chunk_index ?? 0;
  const lastIndex = bodyChunks.at(-1)?.chunk_index ?? firstIndex;
  const hasPlace = currentSection !== null && tocSections.length > 0;
  const following = hasPlace ? sectionAt(tocSections, lastIndex + 1) : null;
  const place: ReadingEndPlace = {
    page: doc.page,
    totalPages: doc.total_pages,
    section: hasPlace ? (currentSection?.title ?? null) : null,
    part: doc.section_part ?? 1,
    parts: doc.section_parts ?? 1,
    nextSection: following && following.position !== currentSection?.position ? following.title : null,
    nextMinutes:
      doc.next_page_size == null ? null : chunksMinutes(doc.next_page_size, pageChars / Math.max(bodyChunks.length, 1)),
    chapter: sectionDetail ? chapterProgress(tocSections, readRanges, sectionDetail) : null,
    firstChunk: firstIndex,
    lastChunk: lastIndex,
  };
  // 검색으로 들어온 경우에만 밑줄 안내를 보인다. 책갈피 카드로 들어온 단락은 카드 밑줄이 우선이다.
  const searchMarksOn = Boolean(searchQuery) && !cardId && showSearchMarks;
  const citedChunk = chunkId ? doc.chunks.find((chunk) => chunk.chunk_id === chunkId) : undefined;
  const citedHasHit = Boolean(searchQuery && citedChunk && hasSearchHit(citedChunk.display_text, searchQuery));

  // 새 형광펜은 로그인 계정에만 남는다. 첫 사용 안내는 이 권에 형광펜이 하나도 없을 때만 보인다.
  // 이어 읽기 도착에서는 띄우지 않는다 — 형광펜 조회가 원문보다 늦게 끝나면 안내가 라벨 위에 끼어들어
  // 도착한 단락이 한 번 밀려 내려간다. 안내는 다음에 원문을 그냥 열 때 보인다.
  const isFirstHintShown =
    !isHintDismissed &&
    resumeIndex === null &&
    (isLoggedIn ? highlights.isSuccess && highlights.items.length === 0 : true);
  const memoItem = memoTarget && "id" in memoTarget ? highlights.items.find((item) => item.id === memoTarget.id) : null;

  function closeSheet() {
    setSheet(null);
    setMemoTarget(null);
    setEraseItem(null);
    setShareRange(null);
  }
  // Aa: 넓은 화면은 오른쪽 칸의 '읽기 설정' 탭으로 옮기고 그 탭에 초점을 둔다. 좁은 화면은 시트를 연다
  function openSettings() {
    if (!isWide) {
      setSheet("settings");
      return;
    }
    setSideTab("settings");
    requestAnimationFrame(() => document.getElementById("wd-side-settings")?.focus());
  }
  function handleReaderAction(action: ReaderAction) {
    if (action === "toc") {
      setSheet("toc");
      return;
    }
    if (action === "highlight") {
      setHint(HIGHLIGHT_HINT);
      return;
    }
    if (action === "summary") {
      openSummary();
      return;
    }
    setHint(null);
    // 넓은 화면은 노트가 오른쪽 칸에 있다 — 가운데는 본문 그대로 두고 그 탭을 연다
    if (isWide) {
      setSideTab("note");
      requestAnimationFrame(() => document.getElementById("wd-side-note")?.focus());
      return;
    }
    setSheet("note");
  }

  // 북마크는 구간 단위다 — 구간 안 어느 단락에 남았든 켜진 것으로 보고, 끄면 그 구간의 것을 모두 뺀다.
  // 구간 경계는 목차에 따라 바뀔 수 있어(API-HD-016) 구간 번호가 아니라 단락 번호로 찾는다.
  const pageBookmarks = bookmarks.items.filter(
    (item) => item.chunk_index >= firstIndex && item.chunk_index <= lastIndex,
  );
  function addBookmark() {
    const first = bodyChunks[0];
    if (!first) return;
    const text = bodyChunks.map(visibleText).find((value) => value.trim()) ?? "";
    bookmarkWriter.add.mutate(
      {
        volume,
        chunk_id: first.chunk_id,
        chunk_index: first.chunk_index,
        excerpt: bookmarkExcerpt(text, workTitle),
      },
      {
        onSuccess: () => showToast("북마크했어요", { label: "목록 보기", run: () => handleReaderAction("note") }),
        onError: () => showToast(SAVE_FAILED),
      },
    );
  }
  function toggleBookmark() {
    if (!isLoggedIn) {
      setSheet("gate-bookmark");
      return;
    }
    // 이미 남긴 북마크인지 모르는 채로 저장하지 않는다
    if (bookmarks.isError) {
      void bookmarks.refetch();
      showToast("북마크를 불러오지 못했어요. 잠시 뒤 다시 눌러 주세요.");
      return;
    }
    if (pageBookmarks.length === 0) {
      addBookmark();
      return;
    }
    bookmarkWriter.remove.mutate(
      pageBookmarks.map((item) => item.id),
      {
        onSuccess: () => showToast("북마크를 뺐어요", { label: "되돌리기", run: addBookmark }),
        onError: () => showToast(SAVE_FAILED),
      },
    );
  }
  /** 노트 목록에서 고른 기록. 지금 구간에 있으면 다시 불러오지 않고 그 단락으로 내리고, 아니면 링크대로 이동한다. */
  function openRecord(event: MouseEvent<HTMLAnchorElement>, chunkIndex: number) {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return; // 새 탭·창으로 열기
    closeSheet();
    setIsSummaryOpen(false);
    if (!bodyChunks.some((chunk) => chunk.chunk_index === chunkIndex)) return;
    event.preventDefault();
    // 시트가 빠진 다음 프레임에 내린다. jsdom 에는 scrollIntoView 가 없다.
    requestAnimationFrame(() => document.getElementById(`verse-${chunkIndex}`)?.scrollIntoView?.({ block: "start" }));
  }

  /** 지우고 5초 동안 되돌릴 수 있다 — 되돌리기는 노트까지 같은 값으로 다시 만든다. */
  function eraseHighlight(item: HighlightItem) {
    highlightWriter.remove.mutate(item.id);
    showToast(item.note ? "형광펜과 노트를 지웠어요" : "형광펜을 지웠어요", {
      label: "되돌리기",
      run: () => highlightWriter.create.mutate(inputFromItem(item)),
    });
  }
  async function copyQuote(quote: string, chunkIndex: number) {
    const text = `${quote}\n\n${workTitle} · 단락 ${verseNumber(chunkIndex)}`;
    try {
      await navigator.clipboard.writeText(text);
      showToast("복사했어요");
    } catch {
      showToast("복사하지 못했어요. 글자를 길게 눌러 직접 복사해 주세요.");
    }
  }
  /** 단락 시트 "단락 전체 칠하기": 없으면 칠하고, 다른 색이면 바꾸고, 지금 색을 다시 누르면 지운다. */
  function paintWholeChunk(chunk: WordChunk, color: HighlightColor) {
    const current = findWholeChunkHighlight(highlights.items, chunk);
    if (current && isPendingHighlight(current.id)) return;
    if (current && toHighlightColor(current.color) === color) {
      eraseHighlight(current);
      return;
    }
    writeLastColor(color);
    if (current) {
      highlightWriter.update.mutate({ id: current.id, patch: { color } });
      return;
    }
    const range = wholeChunkRange(chunk);
    if (!range) return;
    if (range.quote.length > MAX_QUOTE) {
      showToast("이 단락은 너무 길어 전체를 칠할 수 없어요. 본문에서 구절을 골라 칠해 주세요.");
      return;
    }
    highlightWriter.create.mutate(highlightInput(volume, range, color));
  }
  async function saveMemo(note: string): Promise<boolean> {
    if (!memoTarget) return false;
    try {
      if ("range" in memoTarget)
        await highlightWriter.create.mutateAsync(highlightInput(volume, memoTarget.range, memoTarget.color, note));
      else await highlightWriter.update.mutateAsync({ id: memoTarget.id, patch: { note: note || null } });
    } catch {
      // 실패 알림은 쓰기 훅이 띄운다 — 시트는 열어 두어 적은 글을 지킨다
      return false;
    }
    closeSheet();
    showToast(note ? "노트를 내 계정에 저장했어요" : "노트를 지웠어요");
    return true;
  }
  /** 노트 읽기 화면의 노트 삭제 — 형광펜은 남기고, 5초 안에 되돌리면 같은 노트를 다시 붙인다. */
  function deleteNote(item: HighlightItem) {
    const note = item.note;
    highlightWriter.update.mutate({ id: item.id, patch: { note: null } });
    closeSheet();
    showToast("노트를 지웠어요", {
      label: "되돌리기",
      run: () => highlightWriter.update.mutate({ id: item.id, patch: { note } }),
    });
  }
  const highlightActions: HighlightActions = {
    onCreate: (range, color) => {
      if (!isLoggedIn) {
        setSheet("gate");
        return;
      }
      if (range.quote.length > MAX_QUOTE) {
        showToast(TOO_LONG);
        return;
      }
      writeLastColor(color);
      highlightWriter.create.mutate(highlightInput(volume, range, color));
    },
    onOpenMemo: (target) => {
      if (!isLoggedIn) {
        setSheet("gate");
        return;
      }
      if ("range" in target && target.range.quote.length > MAX_QUOTE) {
        showToast(TOO_LONG);
        return;
      }
      setMemoTarget("range" in target ? { range: target.range, color: readLastColor() } : target);
      setSheet("memo");
    },
    onCopy: (quote, chunkIndex) => void copyQuote(quote, chunkIndex),
    // 구절 사진은 외부 공유라 말씀 카드와 같은 카드 플래그를 따른다 — 꺼져 있으면 메뉴에 보내기 칸이 없다
    onShare: isHoondokCardsEnabled()
      ? (range) => {
          const cut = cutPhrase(doc.chunks, range);
          if (!cut.ok) {
            showToast(
              cut.reason === "too-long" ? PHRASE_TOO_LONG : "이 구절은 사진으로 만들 수 없어요. 다시 골라 주세요.",
            );
            return;
          }
          setShareRange(range);
          setSheet("share");
        }
      : undefined,
    onRecolor: (item, color) => {
      writeLastColor(color);
      highlightWriter.update.mutate({ id: item.id, patch: { color } });
    },
    onErase: (item) => {
      if (!item.note) {
        eraseHighlight(item);
        return;
      }
      setEraseItem(item);
      setSheet("erase");
    },
  };
  // 모달 시트가 열려 있으면 바깥 알림은 누를 수 없다 — 열린 시트 안에 그린다
  const toastNode = toast.toast && <ReaderToast toast={toast.toast} onDismiss={toast.dismiss} />;
  const notes = (
    <HighlightNotes
      volume={volume}
      items={highlights.items}
      bookmarks={bookmarks.items}
      isLoggedIn={isLoggedIn}
      returnTo={currentPath}
      onOpen={openRecord}
      meditate={chapterMeditate}
      onRetryMeditate={retryMeditate}
      scope={sectionMarks.scope}
    />
  );

  return (
    <section
      className="col col--read words"
      data-reader=""
      data-rd-font={readerSettings.prefs.font}
      data-rd-align={readerSettings.prefs.align}
      data-wide={isWide || undefined}
      style={readerStyle(readerSettings.prefs)}
      ref={rootRef}
    >
      <ReaderHeaderActions
        // 누른 즉시 바뀌어 보이고, 실패하면 저장된 상태로 돌아간다
        isBookmarked={bookmarkWriter.add.isPending || (pageBookmarks.length > 0 && !bookmarkWriter.remove.isPending)}
        isBookmarkDisabled={isUserLoading || (isLoggedIn && bookmarks.isPending) || bookmarkWriter.isPending}
        onToggleBookmark={toggleBookmark}
        onOpenSettings={openSettings}
      />
      <aside className="toc" aria-label={tocLabel(tocSections)}>
        <WordsToc
          volume={volume}
          workTitle={doc.work_title}
          sections={tocSections}
          currentPosition={currentSection?.position ?? null}
          summaryPositions={summaryPositions}
          readRanges={readRanges}
          firstChunkIndex={firstIndex}
          totalChunks={doc.total_chunks}
        />
      </aside>
      <div className="words__main">
        {/* 저작물 제목은 앱바 h1 이 이미 보여준다(screens.ts titleSource: "work") */}
        {!marksAtStart && <SummaryMarks items={sectionSummaries} scope={sectionMarks.scope} onOpen={openSummary} />}
        <div className="masthead">
          {parentPath && <span className="masthead__up">{parentPath}</span>}
          {currentSection && <span className="masthead__nm">{currentSection.title}</span>}
          <span className="masthead__dt">
            {place.section && place.parts > 1
              ? `${place.part} / ${place.parts} 구간`
              : place.section
                ? null
                : `${doc.page} / ${doc.total_pages} 구간`}
            {place.section && place.parts === 1 ? "" : " · "}약 {pageMinutes}분
          </span>
          {place.section && place.parts > 1 && (
            <span className="wd-parts" aria-hidden="true">
              {Array.from({ length: place.parts }, (_, index) => index + 1).map((part) => (
                <i key={part} data-on={part === place.part || undefined} data-read={part < place.part || undefined} />
              ))}
            </span>
          )}
        </div>
        <div className="src lede-src">
          {/* 장 데이터가 날짜·장소를 가진 권만 실제 값을 보인다. 없는 값은 지어내지도, 결측 문구로 채우지도 않는다
              (PLAN-HD-008). 파일 이름(volume 키)은 사람에게 의미가 없어 보이지 않는다 */}
          {sectionDetail?.spoken_on && <span>{sectionDetail.spoken_on}</span>}
          {sectionDetail?.place && <span>{sectionDetail.place}</span>}
          {doc.authority_grade !== "R" && <AuthorityBadge grade={doc.authority_grade} />}
        </div>
        <div className="lede-rule" />
        <div ref={chromeAnchorRef} />
        <div className="wd-chrome" ref={chromeRef}>
          <TtsBar
            reader={reader}
            title={
              place.section
                ? `듣기 · ${place.section}${place.parts > 1 ? ` ${place.part}/${place.parts}` : ""}`
                : `듣기 · ${doc.page}구간`
            }
            total={bodyChunks.length}
            nextHref={doc.page < doc.total_pages ? wordsPageHref(volume, doc.page + 1) : null}
          />
          {/* 도구를 누른 순간에는 크롬이 보이는 상태다 — 안내를 크롬 안에 두어야 스크롤 위치와 무관하게 보인다.
              PC 는 도구줄이 본문 아래에 붙어 있어 안내도 도구줄 위에 둔다 */}
          {hint && !isPc && (
            <p className="notice" role="status">
              {hint}
            </p>
          )}
        </div>
        <div className="wd-panel">
          {tocSections.length === 0 && (
            <p className="notice">
              이 권은 장 목차가 아직 없어 원문을 순서대로 보여드려요. 단락 번호는 책의 장·절 번호가 아닙니다.
            </p>
          )}
          {chunkId && (
            // 밑줄을 지우면 버튼이 사라진다 — 같은 안내 줄로 초점을 옮겨 키보드·스크린리더 위치를 지킨다
            <p
              className={`notice${searchQuery && !wordsCard.card ? " notice--search" : ""}`}
              role="status"
              tabIndex={-1}
              ref={citedNoticeRef}
            >
              {wordsCard.card
                ? "이번 주 말씀 카드가 꽂힌 자리예요."
                : !searchMarksOn
                  ? "인용한 말씀이 포함된 원문 구간이에요."
                  : citedHasHit
                    ? "검색어에 밑줄을 그었어요. 저장되지 않는 표시예요."
                    : "검색어가 그대로 나오지는 않지만 뜻이 가까운 구간이에요."}
              {searchMarksOn && citedHasHit && (
                <button
                  className="notice__action"
                  type="button"
                  onClick={() => {
                    setShowSearchMarks(false);
                    citedNoticeRef.current?.focus();
                  }}
                >
                  밑줄 지우기
                </button>
              )}
            </p>
          )}
          {isFirstHintShown && (
            <p className="notice wd-hl-hint">
              글자를 길게 누르면 원하는 구절에 형광펜과 노트를 남길 수 있어요.
              <button
                className="notice__action"
                type="button"
                onClick={() => {
                  writeHintDismissed();
                  setIsHintDismissed(true);
                }}
              >
                알겠어요
              </button>
            </p>
          )}
          {isResumeLabeled && (
            <p className="wd-resume" id="wd-resume" role="status">
              <span className="wd-resume__lab">
                <ArrowDown size={15} aria-hidden="true" />
                여기서부터 이어 읽어요
              </span>
            </p>
          )}
          <HighlightLayer chunks={doc.chunks} items={highlights.items} actions={highlightActions}>
            {doc.chunks.map((chunk) => {
              const isCardChunk = wordsCard.card?.chunk_id === chunk.chunk_id;
              return (
                <Fragment key={chunk.chunk_id}>
                  {marksAtStart && chunk.chunk_index === tocStart && (
                    <div id="wd-sum-marks">
                      <SummaryMarks items={chapterSummaries} scope={chapterMarks.scope} onOpen={openSummary} />
                    </div>
                  )}
                  <Verse
                    chunk={chunk}
                    decorations={decorationsByChunk.get(chunk.chunk_index) ?? NO_DECORATIONS}
                    isSelected={chunk.chunk_id === selectedChunkId}
                    isSpeaking={chunk.chunk_index === speakingIndex}
                    onSelect={openPassage}
                    cardText={isCardChunk ? wordsCard.card?.text : null}
                    cardRibbonRef={cardRibbonRef}
                    isArrival={(!cardId && chunk.chunk_id === chunkId) || chunk.chunk_index === resumeIndex}
                    searchQuery={searchMarksOn && chunk.chunk_id === chunkId ? searchQuery : undefined}
                  />
                  {isCardChunk && wordsCard.card && (
                    <CardPulloutBar card={wordsCard.card} isToday={wordsCard.isToday} ribbonRef={cardRibbonRef} />
                  )}
                </Fragment>
              );
            })}
          </HighlightLayer>
          <ReadingEnd
            volume={volume}
            workTitle={workTitle}
            place={place}
            userId={userId}
            canRecordStudy={hasSummary}
            meditate={
              meditateSummaryId ? { summaryId: meditateSummaryId, onOpen: () => setIsMeditateOpen(true) } : null
            }
          />
        </div>
        <div className="reader-foot">
          {hint && isPc && (
            <p className="notice" role="status">
              {hint}
            </p>
          )}
          <ReaderBar hasSummary={hasSummary} onAction={handleReaderAction} />
        </div>
      </div>
      {isWide && (
        <aside className="wd-side" aria-label="노트와 읽기 설정">
          <div className="pill-seg" role="tablist" onKeyDown={handleSegmentKeyDown} aria-label="오른쪽 칸">
            {SIDE_TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                id={`wd-side-${item.id}`}
                aria-selected={sideTab === item.id}
                tabIndex={sideTab === item.id ? 0 : -1}
                aria-controls="wd-side-panel"
                className={sideTab === item.id ? "is-on" : ""}
                onClick={() => setSideTab(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div id="wd-side-panel" className="wd-side__panel" role="tabpanel" aria-labelledby={`wd-side-${sideTab}`}>
            {sideTab === "note" ? (
              notes
            ) : (
              <>
                <ReaderSettingsBody settings={readerSettings} />
                <div className="wd-side__foot">
                  <ReaderUnsavedMark settings={readerSettings} />
                  <ReaderSettingsActions settings={readerSettings} onToast={showToast} />
                </div>
              </>
            )}
          </div>
        </aside>
      )}
      <ReaderDock reader={reader} total={bodyChunks.length} hasSummary={hasSummary} onAction={handleReaderAction} />
      {isSummaryOpen && hasSummary && (
        <SummaryScreen
          key={currentSection?.position ?? doc.page}
          summaries={sectionSummaries}
          scope={sectionMarks.scope}
          onClose={() => setIsSummaryOpen(false)}
          onOpenSource={openSource}
        />
      )}
      {isMeditateOpen && meditateSummaryId && (
        <MeditateCard
          key={meditateSummaryId}
          summaryId={meditateSummaryId}
          volume={volume}
          sectionPosition={sectionSummaries[0]?.section_position ?? currentSection?.position ?? null}
          scope={sectionMarks.scope}
          drafts={meditateDrafts.drafts}
          onDraft={meditateDrafts.onDraft}
          onClose={() => setIsMeditateOpen(false)}
          onOpenSummary={() => {
            setIsMeditateOpen(false);
            openSummary();
          }}
        />
      )}
      {sheet === null && toastNode}
      {sheet === "toc" && (
        <ReaderSheet title={tocLabel(tocSections)} onClose={closeSheet} toast={toastNode}>
          <nav className="toc toc--sheet" aria-label={tocLabel(tocSections)}>
            <WordsToc
              volume={volume}
              workTitle={doc.work_title}
              sections={tocSections}
              currentPosition={currentSection?.position ?? null}
              summaryPositions={summaryPositions}
              readRanges={readRanges}
              firstChunkIndex={firstIndex}
              totalChunks={doc.total_chunks}
              onNavigate={() => setSheet(null)}
            />
          </nav>
        </ReaderSheet>
      )}
      {sheet === "note" && (
        <ReaderSheet title="노트" onClose={closeSheet} toast={toastNode}>
          {notes}
        </ReaderSheet>
      )}
      {sheet === "passage" && selectedChunk && (
        <PassageSheet
          chunk={selectedChunk}
          wholeHighlight={findWholeChunkHighlight(highlights.items, selectedChunk)}
          isLoggedIn={isLoggedIn}
          returnTo={currentPath}
          toast={toastNode}
          onPaintWhole={(color) => paintWholeChunk(selectedChunk, color)}
          onClose={closeSheet}
          onListenFrom={
            reader.isSupported && !reader.isResolving
              ? () => {
                  // iOS 는 제스처 안에서 시작한 재생만 허용한다 — 누른 핸들러에서 바로 부른다.
                  reader.play(bodyChunks.indexOf(selectedChunk));
                  setSheet(null);
                }
              : undefined
          }
        />
      )}
      {sheet === "memo" && memoTarget && ("range" in memoTarget || memoItem) && (
        <MemoSheet
          key={"range" in memoTarget ? "new" : memoTarget.id}
          quote={"range" in memoTarget ? memoTarget.range.quote : (memoItem?.quote ?? "")}
          color={"range" in memoTarget ? memoTarget.color : toHighlightColor(memoItem?.color)}
          chunkIndex={"range" in memoTarget ? memoTarget.range.startChunkIndex : (memoItem?.start_chunk_index ?? 0)}
          initialNote={"range" in memoTarget ? "" : (memoItem?.note ?? "")}
          isNew={"range" in memoTarget}
          toast={toastNode}
          onSave={saveMemo}
          onDelete={() => memoItem && deleteNote(memoItem)}
          onClose={closeSheet}
        />
      )}
      {sheet === "erase" && eraseItem && (
        <ReaderSheet
          title="노트도 함께 지울까요?"
          onClose={closeSheet}
          toast={toastNode}
          initialFocus="close"
          closeLabel="취소"
          actions={
            <button
              className="btn btn-primary"
              type="button"
              onClick={() => {
                eraseHighlight(eraseItem);
                closeSheet();
              }}
            >
              함께 지우기
            </button>
          }
        >
          <p className="js-lede">이 구절에 적은 노트가 있어요. 형광펜을 지우면 노트도 함께 지워져요.</p>
        </ReaderSheet>
      )}
      {sheet === "share" && shareRange && (
        <PhraseShareSheet
          volume={volume}
          page={doc.page}
          workTitle={doc.work_title}
          range={shareRange}
          toast={toastNode}
          onCopy={() => void copyQuote(shareRange.quote, shareRange.startChunkIndex)}
          onShared={() => {
            closeSheet();
            showToast("보냈어요");
          }}
          onClose={closeSheet}
        />
      )}
      {(sheet === "gate" || sheet === "gate-bookmark") && (
        <RecordGateSheet
          kind={sheet === "gate" ? "highlight" : "bookmark"}
          returnTo={currentPath}
          toast={toastNode}
          onClose={closeSheet}
        />
      )}
      {sheet === "settings" && (
        <ReaderSettingsSheet settings={readerSettings} onToast={showToast} toast={toastNode} onClose={closeSheet} />
      )}
    </section>
  );
}
