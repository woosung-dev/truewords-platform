"use client";

// 원문을 어디까지 끝까지 읽었는지 — 목차 칸마다 읽음·읽는 중을 보이는 데만 쓴다.
// 구간 끝까지 내려온 구간의 청크 범위만 기기에 남긴다. 본문·검색어·계정 정보는 저장하지 않는다.
// 계정 저장은 아직 없다 — 다른 기기에서는 처음부터 보인다.
import type { SectionItem } from "@truewords/api-client-ts/types";
import { useMemo, useSyncExternalStore } from "react";

const KEY = "hoondok:read:ranges";
const CHANGE_EVENT = "hoondok:read-ranges-change";
/** 권 수·권마다 범위 수 상한 — 오래 쓰도 저장소가 커지지 않게 오래된 권부터 버린다 */
const MAX_VOLUMES = 40;
const MAX_RANGES = 400;

/** [처음, 끝] 청크 번호(둘 다 포함), 겹치거나 맞닿으면 합친다 */
export type ReadRange = readonly [number, number];
type Store = { order: string[]; ranges: Record<string, ReadRange[]> };

const EMPTY: readonly ReadRange[] = [];

function isRange(value: unknown): value is ReadRange {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    value.every((n) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0) &&
    value[0] <= value[1]
  );
}

export function parseStore(raw: string | null): Store {
  const empty: Store = { order: [], ranges: {} };
  if (!raw) return empty;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null || !("order" in value) || !("ranges" in value)) return empty;
    const { order, ranges } = value;
    if (!Array.isArray(order) || typeof ranges !== "object" || ranges === null) return empty;
    const out: Store = { order: [], ranges: {} };
    for (const volume of order) {
      if (typeof volume !== "string") continue;
      const list: unknown = (ranges as Record<string, unknown>)[volume];
      if (!Array.isArray(list)) continue;
      out.order.push(volume);
      out.ranges[volume] = list.filter(isRange);
    }
    return out;
  } catch {
    return empty;
  }
}

/** 범위를 더하고 합친다 */
export function addRange(ranges: readonly ReadRange[], start: number, end: number): ReadRange[] {
  const sorted = [...ranges, [start, end] as const].sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [s, e] of sorted) {
    const last = merged.at(-1);
    if (last && s <= last[1] + 1) last[1] = Math.max(last[1], e);
    else merged.push([s, e]);
  }
  return merged.slice(-MAX_RANGES);
}

/** [start, end] 안에서 읽은 청크 수 */
export function coveredCount(ranges: readonly ReadRange[], start: number, end: number): number {
  let count = 0;
  for (const [s, e] of ranges) {
    const lo = Math.max(s, start);
    const hi = Math.min(e, end);
    if (lo <= hi) count += hi - lo + 1;
  }
  return count;
}

export type ReadStatus = "read" | "part" | "none";
export function sectionStatus(ranges: readonly ReadRange[], section: SectionItem): ReadStatus {
  const size = section.end_chunk_index - section.start_chunk_index + 1;
  const covered = coveredCount(ranges, section.start_chunk_index, section.end_chunk_index);
  if (size > 0 && covered >= size) return "read";
  return covered > 0 ? "part" : "none";
}

/** 위 목차들(편 → 장 순). 칸이 시작하는 청크를 품는 더 얕은 단계 중 단계마다 가장 가까운 것 */
export function ancestorsOf(sections: readonly SectionItem[], current: SectionItem): SectionItem[] {
  const byLevel = new Map<number, SectionItem>();
  for (const item of sections) {
    if (item.level >= current.level || item.position > current.position) continue;
    if (item.start_chunk_index > current.start_chunk_index || item.end_chunk_index < current.start_chunk_index)
      continue;
    byLevel.set(item.level, item);
  }
  return [...byLevel.entries()].sort(([a], [b]) => a - b).map(([, item]) => item);
}

/** 목차 칸 — 가장 깊은 목차. 아래 목차를 품은 편·장은 제목 줄이라 칸이 아니다 */
export function isLeafSection(sections: readonly SectionItem[], section: SectionItem): boolean {
  return !sections.some(
    (other) =>
      other.position !== section.position &&
      other.level > section.level &&
      other.start_chunk_index >= section.start_chunk_index &&
      other.end_chunk_index <= section.end_chunk_index,
  );
}

/** 바로 위 칸(가장 가까운 상위 목차) 안 칸 중 다 읽은 칸 — "제1편 8칸 중 5칸 읽음".
 *  3단계 목차면 절·소제목의 바로 위 장·말씀을 기준으로 센다. */
export function chapterProgress(
  sections: readonly SectionItem[],
  ranges: readonly ReadRange[],
  current: SectionItem,
): { title: string; read: number; total: number } | null {
  const parent = ancestorsOf(sections, current).at(-1);
  if (!parent) return null;
  const leaves = sections.filter(
    (item) =>
      item.level > parent.level &&
      item.start_chunk_index >= parent.start_chunk_index &&
      item.end_chunk_index <= parent.end_chunk_index &&
      isLeafSection(sections, item),
  );
  if (leaves.length < 2) return null;
  return {
    title: parent.title,
    read: leaves.filter((item) => sectionStatus(ranges, item) === "read").length,
    total: leaves.length,
  };
}

function readRaw(): string | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function markRead(volume: string, start: number, end: number): void {
  try {
    const store = parseStore(readRaw());
    const next = addRange(store.ranges[volume] ?? [], start, end);
    const order = [volume, ...store.order.filter((item) => item !== volume)].slice(0, MAX_VOLUMES);
    const ranges: Record<string, ReadRange[]> = {};
    for (const item of order) ranges[item] = item === volume ? next : (store.ranges[item] ?? []);
    window.localStorage.setItem(KEY, JSON.stringify({ order, ranges }));
    window.dispatchEvent(new Event(CHANGE_EVENT));
  } catch {
    /* 저장소가 막혀도 읽기는 계속한다 */
  }
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** 이 권에서 끝까지 읽은 범위. 서버 렌더에서는 빈 값이다 */
export function useReadRanges(volume: string): readonly ReadRange[] {
  // 저장 문자열을 구독한다(원시값 비교) — 같은 문자열이면 같은 배열을 돌려준다
  const raw = useSyncExternalStore(subscribe, readRaw, () => null);
  return useMemo(() => parseStore(raw).ranges[volume] ?? EMPTY, [raw, volume]);
}
