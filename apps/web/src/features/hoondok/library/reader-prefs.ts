// 원문 읽기 설정(글꼴·정렬·글자 크기·줄 간격·문단 간격). 기록이 아니라 화면 환경이라 계정이 아닌 이 기기에 둔다
// (2026-12-20 결정 — 로그인과 무관하게 같은 동작). 저장 값은 unknown 으로 읽고, 모르는 값·범위 밖 값은 그 칸만 기본값으로 돌린다.
// 로그아웃·계정 바뀜 정리(clearHoondokStorage)도 이 키는 지우지 않는다.
import type { CSSProperties } from "react";
import { safeLocalStorage } from "@/lib/safe-storage";

export const READER_PREFS_KEY = "hoondok:reader";

export type ReaderFont = "serif" | "sans";
export type ReaderAlign = "left" | "justify" | "center";
export type ReaderPrefs = { font: ReaderFont; align: ReaderAlign; size: number; lh: number; pg: number };
export type ReaderStep = "size" | "lh" | "pg";

export const READER_FONTS: readonly ReaderFont[] = ["serif", "sans"];
export const READER_ALIGNS: readonly ReaderAlign[] = ["justify", "left", "center"];

// [가정] 0 단계 = 지금 본문 모양(16.5px · 1.75 · 단락 16px). 글자 크기는 가장 작아도 12px 이 되게 -3 부터다.
export const READER_RANGES: Record<ReaderStep, { min: number; max: number }> = {
  size: { min: -3, max: 6 },
  lh: { min: -3, max: 3 },
  pg: { min: -3, max: 3 },
};

// 기본은 시안대로 명조 18px(2026-12-20 결정, 크기 1 단계 = 16.5 + 1.5). 이미 저장한 사람은 저장 값을 그대로 쓴다.
// 서버 렌더·hydration 도 이 값이라(use-reader-settings) 저장 값이 없는 첫 화면이 깜빡이지 않는다.
export const DEFAULT_READER_PREFS: ReaderPrefs = { font: "serif", align: "left", size: 1, lh: 0, pg: 0 };

function isStep(value: unknown, step: ReaderStep): value is number {
  const { min, max } = READER_RANGES[step];
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

/** 저장된 값(unknown)을 설정으로. 칸마다 따로 검사해 깨진 칸만 기본값이 된다. */
export function toReaderPrefs(value: unknown, base: ReaderPrefs = DEFAULT_READER_PREFS): ReaderPrefs {
  const raw = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  return {
    font: READER_FONTS.find((font) => font === raw.font) ?? base.font,
    align: READER_ALIGNS.find((align) => align === raw.align) ?? base.align,
    size: isStep(raw.size, "size") ? raw.size : base.size,
    lh: isStep(raw.lh, "lh") ? raw.lh : base.lh,
    pg: isStep(raw.pg, "pg") ? raw.pg : base.pg,
  };
}

export function readReaderPrefs(): ReaderPrefs {
  try {
    const raw = safeLocalStorage()?.getItem(READER_PREFS_KEY);
    return toReaderPrefs(raw ? JSON.parse(raw) : null);
  } catch {
    return DEFAULT_READER_PREFS;
  }
}

/** 저장에 성공하면 true. 사생활 창·저장 차단이면 false 이고 이번 화면에는 그대로 적용된 채로 남는다. */
export function writeReaderPrefs(prefs: ReaderPrefs): boolean {
  try {
    const store = safeLocalStorage();
    if (!store) return false;
    store.setItem(READER_PREFS_KEY, JSON.stringify(prefs));
    return true;
  } catch {
    return false;
  }
}

export function isSameReaderPrefs(a: ReaderPrefs, b: ReaderPrefs): boolean {
  return a.font === b.font && a.align === b.align && a.size === b.size && a.lh === b.lh && a.pg === b.pg;
}

/** 단계 → 화면 값. 글자 크기는 rem 이라 브라우저 글자 크기 설정을 따른다(1.5px = 0.09375rem). */
export function readerSizePx(size: number): number {
  return 16.5 + size * 1.5;
}

/** 원문 뷰 뿌리(.words)에 거는 값. 글꼴·정렬은 data-* 로 CSS 가 토큰에 잇는다(library.css). */
export function readerStyle(prefs: ReaderPrefs): CSSProperties {
  return {
    "--rd-size": `${readerSizePx(prefs.size) / 16}rem`,
    "--rd-lh": String(Math.round((1.75 + prefs.lh * 0.1) * 100) / 100),
    "--rd-pg": `${prefs.pg * 4}px`,
  } as CSSProperties;
}
