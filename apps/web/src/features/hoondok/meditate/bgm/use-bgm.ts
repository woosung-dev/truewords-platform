"use client";

// 네 단계 훈독 배경음 — 곡 목록·이 기기 설정·반복 재생을 한 곳에서 다룬다.
// <audio> 하나를 /meditate 화면이 살아 있는 동안 쓰고 loop 로 계속 돈다.
// 사용자가 한 번 틀면(시작·이어하기·곡 고르기·켜기) 표지·단계·설정 시트를 오가도 끊지 않고, 끄거나 훈독을 마치면(end) 멈춘다.
// 브라우저는 사용자 동작 없이 소리를 막으므로 틀기는 늘 버튼 처리기 안에서 바로 부른다(kick·choose·setOn).
// iOS Safari 는 volume 을 바꿀 수 없다 — 그때는 페이드 없이 바로 틀고 멈춘다(페이드가 끝나지 않아 멈추지 못하던 문제).
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { BGM_TRACKS_KEY } from "../../query-keys";
import { type BgmTrackPublic, bgmAPI } from "./api";
import { type BgmPrefs, parseBgmPrefs, readBgmRaw, subscribeBgmPrefs, writeBgmPrefs } from "./prefs";

const VOLUME = 0.55;
// 켤 때는 천천히(공공장소에서 갑자기 크게 나지 않게), 끌 때는 빨리
const FADE_IN_MS = 2000;
const FADE_OUT_MS = 600;

export type Bgm = {
  tracks: BgmTrackPublic[];
  prefs: BgmPrefs;
  /** 실제로 틀 곡 — 고른 곡이 없어졌으면 첫 곡 */
  track: BgmTrackPublic | null;
  isPlaying: boolean;
  /** 브라우저가 자동 재생을 막았다 — 음악 버튼을 눌러 다시 틀 수 있다 */
  isBlocked: boolean;
  setOn: (isOn: boolean) => void;
  choose: (trackId: string) => void;
  /** 사용자 동작 처리기 안에서 부른다 — 켜져 있으면 바로 튼다 */
  kick: () => void;
  /** 말씀을 소리 내어 읽는 동안 멈춰 둔다. 풀면 틀고 있던 곡이 이어진다 */
  hold: (isHeld: boolean) => void;
  /** 훈독을 마치거나 나중에 이어하기로 닫을 때 — 소리를 잦아들게 하고 다시 틀 때까지 멈춘다 */
  end: () => void;
};

export function useBgm(): Bgm {
  const query = useQuery({ queryKey: BGM_TRACKS_KEY, queryFn: bgmAPI.tracks, staleTime: 5 * 60_000, retry: 1 });
  const tracks = useMemo(() => query.data ?? [], [query.data]);
  const raw = useSyncExternalStore(subscribeBgmPrefs, readBgmRaw, () => null);
  const prefs = useMemo(() => parseBgmPrefs(raw), [raw]);
  const track = tracks.find((t) => t.id === prefs.trackId) ?? tracks[0] ?? null;
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const fadeRef = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBlocked, setIsBlocked] = useState(false);
  // 이번 화면에서 사용자가 소리를 틀었는가 — 켬 설정(prefs.isOn)과 별개로, 틀기 전에는 소리를 내지 않는다
  const [isWanted, setIsWanted] = useState(false);
  const [isHeld, setIsHeld] = useState(false);
  const canFadeRef = useRef(true);

  const audio = useCallback((): HTMLAudioElement | null => {
    if (typeof Audio === "undefined") return null;
    if (!audioRef.current) {
      const el = new Audio();
      el.loop = true;
      el.preload = "none";
      el.volume = 0;
      // 바꾼 값이 남지 않으면(iOS) 페이드를 쓰지 않는다
      canFadeRef.current = el.volume === 0;
      el.addEventListener("playing", () => setIsPlaying(true));
      el.addEventListener("pause", () => setIsPlaying(false));
      audioRef.current = el;
    }
    return audioRef.current;
  }, []);

  const fadeTo = useCallback((el: HTMLAudioElement, target: number, ms: number, then?: () => void) => {
    clearInterval(fadeRef.current);
    if (!canFadeRef.current) {
      then?.();
      return;
    }
    const step = (target - el.volume) / (ms / 50);
    if (step === 0) {
      then?.();
      return;
    }
    fadeRef.current = setInterval(() => {
      const next = el.volume + step;
      if ((step > 0 && next >= target) || (step < 0 && next <= target)) {
        el.volume = target;
        clearInterval(fadeRef.current);
        then?.();
      } else el.volume = Math.min(1, Math.max(0, next));
    }, 50);
  }, []);

  const play = useCallback(
    (src: string) => {
      const el = audio();
      if (!el) return;
      // 상대 주소를 절대 주소로 맞춰 같은 곡이면 처음부터 다시 받지 않는다
      const absolute = new URL(src, window.location.href).href;
      if (el.src !== absolute) el.src = absolute;
      const started = el.play();
      setIsBlocked(false);
      fadeTo(el, VOLUME, FADE_IN_MS);
      started?.catch((error: unknown) => {
        // NotAllowedError(자동 재생 막힘)만 따로 알린다. 곡을 바꾸느라 끊긴 AbortError 는 무시한다
        if (error instanceof DOMException && error.name === "NotAllowedError") setIsBlocked(true);
      });
    },
    [audio, fadeTo],
  );

  const pause = useCallback(() => {
    const el = audioRef.current;
    if (!el) return;
    fadeTo(el, 0, FADE_OUT_MS, () => el.pause());
  }, [fadeTo]);

  const shouldPlay = isWanted && prefs.isOn && !isHeld && track !== null;
  useEffect(() => {
    // biome-ignore lint/nursery/useReactCompiler: Audio 요소 재생 상태를 맞추는 외부 시스템 동기화
    if (shouldPlay && track) play(track.audio_url);
    else pause();
  }, [shouldPlay, track, play, pause]);

  // 화면을 떠나면 바로 멈추고 놓아 준다
  useEffect(
    () => () => {
      clearInterval(fadeRef.current);
      const el = audioRef.current;
      if (el) {
        el.pause();
        el.removeAttribute("src");
        el.load();
      }
      audioRef.current = null;
    },
    [],
  );

  return {
    tracks,
    prefs,
    track,
    isPlaying,
    isBlocked,
    setOn: (isOn) => {
      writeBgmPrefs({ ...prefs, isOn });
      setIsWanted(isOn);
      if (isOn && !isHeld && track) play(track.audio_url);
    },
    choose: (trackId) => {
      writeBgmPrefs({ isOn: true, trackId });
      setIsWanted(true);
      const next = tracks.find((t) => t.id === trackId);
      if (next && !isHeld) play(next.audio_url);
    },
    kick: () => {
      setIsWanted(true);
      if (prefs.isOn && track) play(track.audio_url);
    },
    hold: setIsHeld,
    end: () => setIsWanted(false),
  };
}
