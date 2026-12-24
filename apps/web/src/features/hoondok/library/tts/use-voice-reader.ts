"use client";

// PLAN-HD-011 AI 목소리 듣기. 단락(청크)을 서버가 문장으로 나눠 만든 mp3 를 순서대로 재생하고, 바로 다음 문장
// (단락의 마지막 문장이면 다음 단락 첫 문장) 하나를 미리 받아 둔다. 단락의 문장 수는 첫 응답 헤더로 안다.
// 구간 끝에서도 같은 audio 요소로 바로 이어 재생한다 — 소리가 비면 화면이 꺼진 iPhone 이 다음 재생을 막는다.
// 상태 모양은 useSpeechReader 와 같다(듣기 바가 둘을 같은 방식으로 그린다). 실패하면 onFailure 로 알리고 멈춘다 —
// 브라우저 음성으로 이어 읽을지는 호출자(useReadAloud)가 정한다.
import { useCallback, useEffect, useRef, useState } from "react";
import type { ListenSource } from "./use-listen-queue";
import type { SpeechRate, SpeechStatus } from "./use-speech-reader";
import { type AiVoiceId, chunkSentenceAudioUrl, fetchVoiceAudio, VoiceAudioError } from "./voice-api";

export type VoiceFailure = VoiceAudioError["reason"];

type Options = {
  source: ListenSource;
  resetKey: string | number;
  rate: SpeechRate;
  /** 받기·재생 실패. index 는 실패한 단락이다. */
  onFailure: (reason: VoiceFailure, index: number) => void;
};

// 0.05초 무음 WAV. 사용자가 누른 그 순간 audio 요소를 한 번 재생해 두면 iOS Safari 가 이후 비동기 play() 를 막지 않는다.
// [가정] mp3 를 받은 뒤(제스처 밖) 부르는 play() 가 iOS 에서 막히는 문제를 이 방식으로 푼다 — 실기기 확인 필요.
function silentWav(): string {
  const samples = 400; // 8kHz × 0.05s
  const bytes = new Uint8Array(44 + samples);
  const view = new DataView(bytes.buffer);
  const text = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i += 1) view.setUint8(offset + i, value.charCodeAt(i));
  };
  text(0, "RIFF");
  view.setUint32(4, 36 + samples, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, 8000, true);
  view.setUint32(28, 8000, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  text(36, "data");
  view.setUint32(40, samples, true);
  bytes.fill(128, 44); // 8bit 무음
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `data:audio/wav;base64,${btoa(binary)}`;
}
let silentSrc: string | null = null;

type Position = { index: number; sentence: number };
type Loaded = { src: string; count: number | null };

export function useVoiceReader({ source, resetKey, rate, onFailure }: Options) {
  const [status, setStatus] = useState<SpeechStatus>("idle");
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isLoading, setIsLoading] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  // 세대 토큰 — 시작·정지마다 올린다. 늦게 끝난 받기·ended 는 옛 세대라 무시한다.
  const generation = useRef(0);
  // url → (objectURL, 단락 문장 수) 약속. 지금 문장과 다음 문장만 남기고 치운다.
  const blobs = useRef(new Map<string, Promise<Loaded>>());
  // 단락 id → 문장 수. 구간이 바뀌면 비운다.
  const sentenceCounts = useRef(new Map<string, number>());
  // 지금 문장 번호. 화면은 단락 단위라 상태로 두지 않는다 — 이어 듣기가 이 문장부터 다시 받는다.
  const currentSentence = useRef(0);
  // 오디오에 지금 문장 소리가 걸려 있다. 아니면(받는 중·이전 문장 소리) 이어 듣기가 그 문장부터 다시 시작한다.
  const ready = useRef(false);
  // 사용자가 멈춤을 눌렀거나 듣는 시간이 다 됐다. 문장 사이(다음 문장을 받는 틈)에 멈추면 받은 소리를 걸어만 두고 재생하지 않는다.
  const isHeld = useRef(false);
  const latest = useRef({ rate, onFailure });
  useEffect(() => {
    latest.current = { rate, onFailure };
    if (audioRef.current) audioRef.current.playbackRate = rate;
  }, [rate, onFailure]);

  const audio = useCallback((): HTMLAudioElement => {
    if (!audioRef.current) audioRef.current = new Audio();
    return audioRef.current;
  }, []);

  const release = useCallback((keep: Set<string>) => {
    for (const [url, promise] of blobs.current) {
      if (keep.has(url)) continue;
      blobs.current.delete(url);
      void promise.then(({ src }) => URL.revokeObjectURL(src)).catch(() => {});
    }
  }, []);

  const load = useCallback((url: string): Promise<Loaded> => {
    const cached = blobs.current.get(url);
    if (cached) return cached;
    const promise = fetchVoiceAudio(url).then(({ blob, sentenceCount }) => ({
      src: URL.createObjectURL(blob),
      count: sentenceCount,
    }));
    blobs.current.set(url, promise);
    // 실패한 약속은 남기지 않는다 — 다음 시도에서 다시 받는다.
    promise.catch(() => blobs.current.delete(url));
    return promise;
  }, []);

  /** (단락, 문장) 다음 차례. 단락 문장 수를 아직 모르면 null. */
  const nextOf = useCallback(
    (index: number, sentence: number): Position | null => {
      const count = sentenceCounts.current.get(source.at(index)?.id ?? "");
      if (count === undefined) return null;
      return sentence + 1 < count ? { index, sentence: sentence + 1 } : { index: index + 1, sentence: 0 };
    },
    [source],
  );

  // ended 에서 다음 문장을 부를 때 자기 자신을 참조한다 — 최신 playAt 을 ref 로 건넨다.
  const playAtRef = useRef<(at: Position, voice: AiVoiceId, token: number) => Promise<void>>(async () => {});
  const playAt = useCallback(
    async ({ index, sentence }: Position, voice: AiVoiceId, token: number): Promise<void> => {
      if (token !== generation.current) return;
      ready.current = false;
      let paragraph = source.at(index);
      while (!paragraph) {
        // 구간 끝까지 읽었다. 보통은 마지막 단락을 읽는 동안 다음 구간을 받아 두어 여기서 기다리지 않는다.
        const more = source.extend();
        if (more && !isHeld.current) setIsLoading(true);
        const hasMore = more !== null && (await more);
        if (token !== generation.current) return;
        if (!hasMore) {
          setStatus("ended");
          setIsLoading(false);
          return;
        }
        paragraph = source.at(index);
      }
      if (!source.at(index + 1)) void source.extend();
      setCurrentIndex(index);
      currentSentence.current = sentence;
      const url = chunkSentenceAudioUrl(paragraph.id, sentence, voice);
      const urlOf = (at: Position | null) => {
        const id = at && source.at(at.index)?.id;
        return id ? chunkSentenceAudioUrl(id, at.sentence, voice) : null;
      };
      const before = urlOf(nextOf(index, sentence));
      release(new Set([url, ...(before ? [before] : [])]));
      let loaded: Loaded;
      try {
        loaded = await load(url);
      } catch (error) {
        if (token !== generation.current) return;
        setStatus("idle");
        setIsLoading(false);
        latest.current.onFailure(error instanceof VoiceAudioError ? error.reason : "error", index);
        return;
      }
      if (token !== generation.current) return;
      // [가정] 헤더가 빠지면 문장 1개로 보고 다음 단락으로 넘어간다 — 서버는 항상 보낸다.
      sentenceCounts.current.set(paragraph.id, loaded.count ?? 1);
      const next = nextOf(index, sentence) ?? { index: index + 1, sentence: 0 };
      const nextUrl = urlOf(next);
      const element = audio();
      element.src = loaded.src;
      ready.current = true;
      element.playbackRate = latest.current.rate;
      element.onended = () => {
        if (token !== generation.current) return;
        // 듣는 시간이 다 됐으면 다음 문장을 걸어 두기만 한다 — "이어 듣기" 가 거기서 바로 시작한다.
        if (source.shouldRest()) {
          isHeld.current = true;
          setStatus("paused");
        }
        void playAtRef.current(next, voice, token);
      };
      setIsLoading(false);
      if (nextUrl) load(nextUrl).catch(() => {}); // 미리 받기 실패는 그 문장 차례에 다시 시도한다
      if (isHeld.current) return;
      try {
        await element.play();
      } catch {
        // 자동 재생이 막혔다(제스처 밖). 멈춘 상태로 두면 사용자가 "이어 듣기" 로 다시 누른다.
        if (token === generation.current) setStatus("paused");
      }
    },
    [audio, load, release, nextOf, source],
  );

  useEffect(() => {
    playAtRef.current = playAt;
  }, [playAt]);

  const start = useCallback(
    (fromIndex: number, voice: AiVoiceId, fromSentence = 0) => {
      if (!source.at(0)) return;
      generation.current += 1;
      ready.current = false;
      isHeld.current = false;
      const element = audio();
      element.pause();
      // 누른 순간 재생을 한 번 걸어 둔다(iOS 제스처 잠금 해제). 실제 소리는 받은 뒤 바뀐다.
      silentSrc ??= silentWav();
      element.src = silentSrc;
      element.play()?.catch(() => {});
      setCurrentIndex(fromIndex);
      setStatus("playing");
      setIsLoading(true);
      void playAt({ index: fromIndex, sentence: fromSentence }, voice, generation.current);
    },
    [audio, playAt, source],
  );

  const pause = useCallback(() => {
    if (status !== "playing") return;
    isHeld.current = true;
    audioRef.current?.pause();
    setStatus("paused");
  }, [status]);

  const resume = useCallback(
    (voice: AiVoiceId) => {
      if (status !== "paused") return;
      const element = audioRef.current;
      // 지금 문장 소리가 아직 걸리지 않았으면 그 문장부터 다시 시작한다(받아 둔 약속을 재사용한다).
      if (!element || !ready.current) {
        start(currentIndex, voice, currentSentence.current);
        return;
      }
      isHeld.current = false;
      setStatus("playing");
      element.play()?.catch(() => setStatus("paused"));
    },
    [status, currentIndex, start],
  );

  const stop = useCallback(() => {
    generation.current += 1;
    ready.current = false;
    audioRef.current?.pause();
    currentSentence.current = 0;
    setStatus("idle");
    setCurrentIndex(0);
    setIsLoading(false);
  }, []);

  // 구간이 바뀌면 처음 상태로 돌린다(렌더 중 조정 — useSpeechReader 와 같은 방식).
  const [seenKey, setSeenKey] = useState(resetKey);
  if (seenKey !== resetKey) {
    setSeenKey(resetKey);
    setStatus("idle");
    setCurrentIndex(0);
    setIsLoading(false);
  }
  // 구간을 바꾸거나 화면을 떠나면 재생을 멈추고 받아 둔 소리를 치운다.
  // biome-ignore lint/correctness/useExhaustiveDependencies: resetKey(구간)가 바뀌면 cleanup 으로 재생을 멈추는 트리거
  useEffect(
    () => () => {
      generation.current += 1;
      audioRef.current?.pause();
      release(new Set());
      sentenceCounts.current.clear();
      currentSentence.current = 0;
    },
    [resetKey, release],
  );

  return { status, currentIndex, isLoading, start, pause, resume, stop };
}
