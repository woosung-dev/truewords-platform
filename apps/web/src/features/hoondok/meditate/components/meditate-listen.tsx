"use client";

// 새김 단계의 떠 있는 알약 — 말씀 듣기와 글자 크기. 이전/다음 막대 바로 위에 늘 보인다(스크롤해도 숨기지 않는다).
// 소리는 원문 뷰와 같은 재생기(useReadAloud)를 쓰고, 같은 문장이면 서버가 같은 음성 파일을 준다.
// 떠나면(다음 단계·닫기) 화면이 사라지며 재생도 멈춘다.
import { HeadphonesIcon } from "@phosphor-icons/react/dist/ssr/Headphones";
import { ChevronDown, Pause, Play } from "lucide-react";
import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { READER_RANGES, readerSizePx } from "../../library/reader-prefs";
import { playbackLabel, togglePlayback } from "../../library/tts/tts-bar";
import type { ListenSection } from "../../library/tts/use-listen-queue";
import { type ReadAloud, useReadAloud } from "../../library/tts/use-read-aloud";
import { dailyAudioPath } from "../../library/tts/voice-api";
import { VoiceSheet } from "../../library/tts/voice-sheet";
import type { AiDailyToday } from "../api";
import { verseText } from "../marks";
import type { Verse } from "../text";
import { type MeditateSettings, MeditateSettingsSheet } from "./meditate-settings";

// 오늘 말씀은 한 구간이라 이어 받을 것이 없다
const noMore = (): Promise<ListenSection> => Promise.reject(new Error("이어질 구간이 없습니다"));
const isActive = (reader: ReadAloud) => reader.status === "playing" || reader.status === "paused";

/** 새김 말씀 듣기. listening 은 지금 읽는 절의 순번(듣는 중이 아니면 null)이다. */
export function useWordListen(content: AiDailyToday, verses: Verse[], onListen: (isListening: boolean) => void) {
  const section = useMemo<ListenSection>(
    () => ({
      page: 1,
      // 절과 source_paragraphs 는 순서와 개수가 같다(parseVerses). 기기 음성도 번호까지 읽는다 — AI 목소리와 같게
      paragraphs: verses.map((verse, index) => ({
        id: `${content.id}:${index}`,
        text: [verse.n, verseText(verse)].filter((part) => part !== null).join(" "),
        audioPath: dailyAudioPath(content.id, index),
      })),
      hasNext: false,
    }),
    [content.id, verses],
  );
  const reader = useReadAloud(section, content.id, noMore);
  const isPlaying = reader.status === "playing";
  useEffect(() => {
    if (!isPlaying) return;
    onListen(true);
    return () => onListen(false);
  }, [isPlaying, onListen]);

  const listening = isActive(reader) ? reader.currentIndex : null;
  const previous = useRef<number | null>(null);
  useEffect(() => {
    const from = previous.current;
    previous.current = listening;
    if (from === null || listening === null || from === listening) return;
    // 읽던 절이 화면에 있을 때만 다음 절로 따라간다 — 다른 곳을 보고 있으면 끌어오지 않는다
    const nodes = document.querySelectorAll<HTMLElement>(".md-word .md-verse");
    const seen = nodes[from]?.getBoundingClientRect();
    if (!seen || seen.bottom < 0 || seen.top > window.innerHeight) return;
    // jsdom 에는 scrollIntoView 가 없다
    nodes[listening]?.scrollIntoView?.({ block: "start", behavior: "smooth" });
  }, [listening]);
  return { reader, listening };
}

export function WordDock({
  reader,
  verses,
  settings,
}: {
  reader: ReadAloud;
  verses: Verse[];
  settings: MeditateSettings;
}) {
  const [isSizing, setIsSizing] = useState(false);
  const [sheet, setSheet] = useState<"voice" | "reader" | null>(null);
  const whoRef = useRef<HTMLButtonElement>(null);
  const sizeRef = useRef<HTMLButtonElement>(null);
  const wasSizing = useRef(false);
  useEffect(() => {
    if (wasSizing.current && !isSizing) sizeRef.current?.focus({ preventScroll: true });
    wasSizing.current = isSizing;
  }, [isSizing]);

  // 소리를 낼 수 없는 브라우저면 듣기 칸을 두지 않는다. 확인하는 동안에는 자리를 지킨다
  const canListen = reader.isSupported || reader.isResolving;
  const isPlaying = reader.status === "playing";
  const number = verses[reader.currentIndex]?.n;
  const state = reader.resumeHint
    ? "눌러서 이어 듣기"
    : reader.restedMinutes !== null
      ? `${reader.restedMinutes}분 듣고 멈췄어요`
      : reader.label;

  return (
    <>
      <div className="md-dock">
        {isSizing ? (
          <SizePanel settings={settings} onMore={() => setSheet("reader")} onClose={() => setIsSizing(false)} />
        ) : (
          <div className="md-dock__row">
            {canListen && isActive(reader) ? (
              <>
                <button
                  type="button"
                  className="md-dock__play"
                  aria-label={playbackLabel(reader)}
                  aria-busy={reader.isLoading || undefined}
                  style={
                    { "--p": `${((reader.currentIndex + 1) / Math.max(reader.total, 1)) * 100}%` } as CSSProperties
                  }
                  onClick={() => togglePlayback(reader)}
                >
                  {reader.isLoading ? (
                    <span className="btn__spinner" aria-hidden="true" />
                  ) : isPlaying ? (
                    <Pause size={18} aria-hidden="true" />
                  ) : (
                    <Play size={18} aria-hidden="true" />
                  )}
                </button>
                <button
                  ref={whoRef}
                  type="button"
                  className="md-dock__who"
                  aria-haspopup="dialog"
                  aria-expanded={sheet === "voice"}
                  onClick={() => setSheet("voice")}
                >
                  <b>{number ? `말씀 ${number}` : "오늘 말씀"}</b>
                  <span>
                    {state}
                    <ChevronDown size={14} aria-hidden="true" />
                  </span>
                </button>
              </>
            ) : (
              canListen && (
                <button
                  type="button"
                  className="md-dock__btn md-dock__btn--listen"
                  disabled={reader.isResolving}
                  onClick={() => reader.play()}
                >
                  <HeadphonesIcon size={22} aria-hidden="true" />
                  말씀 듣기
                </button>
              )
            )}
            <button ref={sizeRef} type="button" className="md-dock__btn" onClick={() => setIsSizing(true)}>
              <SizeGlyph />
              글자 크기
            </button>
          </div>
        )}
        {reader.resumeHint && (
          <p className="wd-sr" role="status">
            {reader.resumeHint}
          </p>
        )}
      </div>
      {sheet === "voice" && <VoiceSheet reader={reader} opener={whoRef} onClose={() => setSheet(null)} />}
      {sheet === "reader" && <MeditateSettingsSheet settings={settings} onClose={() => setSheet(null)} />}
    </>
  );
}

function SizeGlyph() {
  return (
    <span className="md-dock__glyph" aria-hidden="true">
      <small>가</small>가
    </span>
  );
}

function SizePanel({
  settings,
  onMore,
  onClose,
}: {
  settings: MeditateSettings;
  onMore: () => void;
  onClose: () => void;
}) {
  const { min, max } = READER_RANGES.size;
  const { size } = settings.prefs;
  const set = (next: number) => settings.update({ size: next });
  const rangeRef = useRef<HTMLInputElement>(null);
  useEffect(() => rangeRef.current?.focus({ preventScroll: true }), []);
  return (
    <div className="md-dock__size">
      <button type="button" aria-label="글자 작게" disabled={size <= min} onClick={() => set(size - 1)}>
        <small>가</small>
      </button>
      <input
        ref={rangeRef}
        type="range"
        min={min}
        max={max}
        step={1}
        value={size}
        aria-label="글자 크기"
        aria-valuetext={`${readerSizePx(size)}px`}
        onChange={(event) => set(Number(event.currentTarget.value))}
        onKeyDown={(event) => {
          if (event.key === "Escape") onClose();
        }}
      />
      <button type="button" aria-label="글자 크게" disabled={size >= max} onClick={() => set(size + 1)}>
        <b>가</b>
      </button>
      <button type="button" className="md-dock__more" aria-haspopup="dialog" onClick={onMore}>
        글꼴·줄 간격
      </button>
      <button type="button" className="md-dock__ok" onClick={onClose}>
        완료
      </button>
    </div>
  );
}
