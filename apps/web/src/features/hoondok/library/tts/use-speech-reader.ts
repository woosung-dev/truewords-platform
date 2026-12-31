"use client";

// PLAN-HD-008 원문 소리 내어 읽기. 브라우저 내장 음성(Web Speech API)만 쓴다 — 서버 TTS·오디오 파일은 비범위다.
// 단락(청크) 하나를 문장으로 쪼개 한 문장씩 이어 말한다. 긴 큐를 한 번에 넣으면 일부 브라우저가 중간에 멈춘다.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ListenSource } from "./use-listen-queue";

export type SpeechParagraph = {
  id: string;
  text: string;
  /** AI 음성을 받을 자리(/hoondok/tts 아래). 없으면 id 를 원문 청크로 본다 */
  audioPath?: string;
};
export type SpeechStatus = "idle" | "playing" | "paused" | "ended";
export const SPEECH_RATES = [0.8, 1.0, 1.2] as const;
export type SpeechRate = (typeof SPEECH_RATES)[number];

/** 이보다 긴 문장은 쉼표에서 한 번 더 나눈다 — 한 발화가 길면 브라우저가 끊기거나 늦게 시작한다. */
const MAX_SENTENCE = 200;

/** 단락을 발화 단위로 나눈다. 문장 끝(. ? ! 。) + 공백, 문단 경계(빈 줄)에서 자르고 긴 문장은 쉼표에서 더 자른다. */
export function splitSentences(text: string): string[] {
  const sentences = text
    .split(/\n\s*\n|(?<=[.?!。])\s+/)
    .map((part) => part.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  return sentences.flatMap((sentence) => {
    if (sentence.length <= MAX_SENTENCE) return [sentence];
    const pieces: string[] = [];
    let current = "";
    for (const clause of sentence.split(/(?<=,)\s+/)) {
      if (current && current.length + clause.length + 1 > MAX_SENTENCE) {
        pieces.push(current);
        current = clause;
      } else {
        current = current ? `${current} ${clause}` : clause;
      }
    }
    if (current) pieces.push(current);
    return pieces;
  });
}

function synth(): SpeechSynthesis | null {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return null;
  if (typeof window.SpeechSynthesisUtterance === "undefined") return null;
  return window.speechSynthesis;
}

function koreanVoice(engine: SpeechSynthesis): SpeechSynthesisVoice | undefined {
  return engine.getVoices().find((voice) => voice.lang?.toLowerCase().replace("_", "-").startsWith("ko"));
}

type ChainContext = {
  engine: SpeechSynthesis;
  source: ListenSource;
  rate: number;
  isCurrent: (token: number) => boolean;
  onParagraph: (index: number) => void;
  onFinish: (status: "ended" | "idle") => void;
  /** 듣는 시간이 다 됐다. 이 문장은 아직 읽지 않았다. */
  onRest: (at: Waiting) => void;
};
/** 멈춘 채 기다리는 자리 — 이어 듣기가 여기서 새로 말하기 시작한다 */
type Waiting = { index: number; sentence: number };

/** 한 문장씩 이어 말한다. 옛 세대(token)의 콜백은 아무것도 바꾸지 않는다. */
function speakChain(ctx: ChainContext, paragraphIndex: number, sentenceIndex: number, token: number): void {
  if (!ctx.isCurrent(token)) return;
  const paragraph = ctx.source.at(paragraphIndex);
  if (!paragraph) {
    // 구간 끝까지 읽었다. 보통은 마지막 단락을 읽는 동안 다음 구간을 받아 두어 여기서 기다리지 않는다.
    const more = ctx.source.extend();
    if (!more) ctx.onFinish("ended");
    else
      void more.then((hasMore) => {
        if (hasMore) speakChain(ctx, paragraphIndex, 0, token);
        else if (ctx.isCurrent(token)) ctx.onFinish("ended");
      });
    return;
  }
  if (!ctx.source.at(paragraphIndex + 1)) void ctx.source.extend();
  const sentences = splitSentences(paragraph.text);
  if (sentenceIndex >= sentences.length) {
    // 단락 끝(빈 단락 포함) — 다음 단락으로 간다.
    speakChain(ctx, paragraphIndex + 1, 0, token);
    return;
  }
  ctx.onParagraph(paragraphIndex);
  if (ctx.source.shouldRest()) {
    ctx.onRest({ index: paragraphIndex, sentence: sentenceIndex });
    return;
  }
  const utterance = new window.SpeechSynthesisUtterance(sentences[sentenceIndex]);
  utterance.lang = "ko-KR";
  const voice = koreanVoice(ctx.engine);
  if (voice) utterance.voice = voice;
  utterance.rate = ctx.rate;
  utterance.onend = () => speakChain(ctx, paragraphIndex, sentenceIndex + 1, token);
  utterance.onerror = (event) => {
    if (!ctx.isCurrent(token)) return;
    // 취소는 세대가 이미 바뀌어 여기까지 오지 않는다. 그 밖의 오류는 멈추고 처음 상태로 둔다.
    if (event.error === "interrupted" || event.error === "canceled") return;
    ctx.onFinish("idle");
  };
  ctx.engine.speak(utterance);
}

const noopSubscribe = () => () => {};
function subscribeVoices(onChange: () => void) {
  const engine = synth();
  engine?.addEventListener?.("voiceschanged", onChange);
  return () => engine?.removeEventListener?.("voiceschanged", onChange);
}
/** 음성 목록이 아직 비어 있으면 모른다(null) — 로드 전에 "한국어 음성 없음" 을 띄우지 않는다. */
function voiceSnapshot(): boolean | null {
  const engine = synth();
  if (!engine) return null;
  if (engine.getVoices().length === 0) return null;
  return Boolean(koreanVoice(engine));
}

/** controlledRate 를 주면 속도는 호출자가 소유한다(PLAN-HD-011 기기 기억값). setRate 는 여전히 읽던 단락부터 다시 읽는다. */
export function useSpeechReader(source: ListenSource, resetKey: string | number, controlledRate?: SpeechRate) {
  const isSupported = useSyncExternalStore(
    noopSubscribe,
    () => synth() !== null,
    () => false,
  );
  const hasKoreanVoice = useSyncExternalStore(subscribeVoices, voiceSnapshot, () => null);
  const [status, setStatus] = useState<SpeechStatus>("idle");
  const [currentIndex, setCurrentIndex] = useState(0);
  // cue 로 멈춘 채 준비만 한 상태 — 아직 한 번도 말하지 않았다. resume 이 그 단락부터 새로 시작한다.
  const [isCued, setIsCued] = useState(false);
  // 멈춰 있지만 엔진에 걸린 발화가 없다(cue·듣는 시간 끝). 이어 듣기가 여기서 새로 말한다.
  const waiting = useRef<Waiting | null>(null);
  const [rateState, setRateState] = useState<SpeechRate>(controlledRate ?? 1.0);
  const rate = controlledRate ?? rateState;

  // 세대 토큰 — 취소·재시작마다 올린다. cancel() 뒤에 늦게 오는 onend/onerror 는 옛 세대라 무시한다.
  const generation = useRef(0);
  const rateRef = useRef<SpeechRate>(rate);
  useEffect(() => {
    rateRef.current = rate;
  }, [rate]);

  // 구간이 바뀌면 처음 상태로 돌린다(렌더 중 조정 — 이펙트 안 setState 를 피한다).
  const [seenKey, setSeenKey] = useState(resetKey);
  if (seenKey !== resetKey) {
    setSeenKey(resetKey);
    setStatus("idle");
    setCurrentIndex(0);
    setIsCued(false);
  }
  // 구간을 바꾸거나 화면을 떠나면 말하던 것을 멈춘다.
  // biome-ignore lint/correctness/useExhaustiveDependencies: resetKey(구간)가 바뀌면 cleanup 으로 낭독을 멈추는 트리거
  useEffect(
    () => () => {
      generation.current += 1;
      synth()?.cancel();
    },
    [resetKey],
  );

  const start = useCallback(
    (index: number, sentence = 0) => {
      const engine = synth();
      if (!engine || !source.at(0)) return;
      generation.current += 1;
      waiting.current = null;
      engine.cancel();
      // cancel() 은 일시정지 상태를 풀지 않는다 — 멈춘 채 다른 단락부터 읽게 하면 새 발화가 묶여 있지 않게 푼다.
      if (engine.paused) engine.resume();
      setIsCued(false);
      setCurrentIndex(index);
      setStatus("playing");
      speakChain(
        {
          engine,
          source,
          rate: rateRef.current,
          isCurrent: (token) => token === generation.current,
          onParagraph: setCurrentIndex,
          onFinish: setStatus,
          onRest: (at) => {
            waiting.current = at;
            setStatus("paused");
          },
        },
        index,
        sentence,
        generation.current,
      );
    },
    [source],
  );

  const play = useCallback(
    (fromIndex?: number) => start(fromIndex ?? (status === "ended" ? 0 : currentIndex)),
    [start, status, currentIndex],
  );
  /** 말하지 않고 그 단락에 멈춘 상태로 둔다(PLAN-HD-011 대체 경로). iOS 는 제스처 밖의 첫 발화를 막을 수 있어
   * 자동으로 시작하지 않는다 — 사용자가 "이어 듣기" 를 누르면 resume 이 그 단락부터 읽는다. */
  const cue = useCallback(
    (index: number) => {
      const engine = synth();
      if (!engine || !source.at(0)) return;
      generation.current += 1;
      engine.cancel();
      waiting.current = { index, sentence: 0 };
      setCurrentIndex(index);
      setIsCued(true);
      setStatus("paused");
    },
    [source],
  );
  const pause = useCallback(() => {
    const engine = synth();
    if (!engine || status !== "playing") return;
    engine.pause();
    setStatus("paused");
  }, [status]);
  const resume = useCallback(() => {
    const engine = synth();
    if (!engine || status !== "paused") return;
    if (waiting.current) {
      start(waiting.current.index, waiting.current.sentence);
      return;
    }
    engine.resume();
    setStatus("playing");
  }, [status, start]);
  const stop = useCallback(() => {
    generation.current += 1;
    synth()?.cancel();
    waiting.current = null;
    setIsCued(false);
    setStatus("idle");
    setCurrentIndex(0);
  }, []);
  const setRate = useCallback(
    (next: SpeechRate) => {
      rateRef.current = next;
      setRateState(next);
      // 발화 중 속도는 바뀌지 않는다 — 읽던 단락 처음부터 새 속도로 다시 읽는다.
      if (status === "playing" || status === "paused") start(currentIndex);
    },
    [status, currentIndex, start],
  );

  return { isSupported, hasKoreanVoice, status, currentIndex, rate, isCued, play, cue, pause, resume, stop, setRate };
}
