import type { SectionItem } from "@truewords/api-client-ts/types";
import { afterEach, describe, expect, it } from "vitest";
import { parseLastReading } from "@/features/hoondok/library/last-reading";
import {
  addRange,
  chapterProgress,
  coveredCount,
  isLeafSection,
  markRead,
  parseStore,
  sectionStatus,
} from "@/features/hoondok/library/read-ranges";
import { chunksMinutes } from "@/features/hoondok/library/reading-time";

const section = (position: number, level: number, start: number, end: number): SectionItem => ({
  position,
  level,
  title: `칸 ${position}`,
  start_chunk_index: start,
  end_chunk_index: end,
  spoken_on: null,
  place: null,
});
// 편(0~29) 안에 장 셋 — 0~9, 10~19, 20~29
const SECTIONS = [section(1, 1, 0, 29), section(2, 2, 0, 9), section(3, 2, 10, 19), section(4, 2, 20, 29)];

afterEach(() => localStorage.clear());

describe("목차 칸 진행(기기)", () => {
  it("범위를 합치고 칸 안에서 읽은 청크를 센다", () => {
    const ranges = addRange(addRange(addRange([], 0, 4), 10, 14), 5, 9);
    expect(ranges).toEqual([[0, 14]]);
    expect(coveredCount(ranges, 10, 19)).toBe(5);
  });
  it("칸 상태는 읽음·읽는 중·안 읽음이다", () => {
    const ranges = addRange([], 0, 14);
    expect(SECTIONS.slice(1).map((item) => sectionStatus(ranges, item))).toEqual(["read", "part", "none"]);
  });
  it("장을 품은 편은 칸이 아니고, 편 진행은 칸 수로 센다", () => {
    expect(SECTIONS.map((item) => isLeafSection(SECTIONS, item))).toEqual([false, true, true, true]);
    expect(chapterProgress(SECTIONS, addRange([], 0, 19), SECTIONS[2])).toEqual({ title: "칸 1", read: 2, total: 3 });
    // 편이 없으면(맨 위 칸) 편 진행을 말하지 않는다
    expect(chapterProgress(SECTIONS, [], SECTIONS[0])).toBeNull();
  });
  it("기기에는 권별 청크 범위만 남고, 깨진 값은 버린다", () => {
    markRead("천성경", 0, 4);
    markRead("천성경", 5, 9);
    expect(JSON.parse(localStorage.getItem("hoondok:read:ranges") ?? "null")).toEqual({
      order: ["천성경"],
      ranges: { 천성경: [[0, 9]] },
    });
    expect(parseStore("{")).toEqual({ order: [], ranges: {} });
    expect(parseStore(JSON.stringify({ order: ["v"], ranges: { v: [[3, 1], [0, 2], "x"] } }))).toEqual({
      order: ["v"],
      ranges: { v: [[0, 2]] },
    });
  });
  it("어림 분량은 1분 아래로 내려가지 않는다", () => {
    expect([1, 5, 12].map((n) => chunksMinutes(n))).toEqual([1, 7, 17]);
  });
});

describe("이어 읽기 기기 기록", () => {
  it("청크 번호로 남기고, 예전 구간 번호 기록은 20단락 구간 첫 단락으로 읽는다", () => {
    expect(parseLastReading(JSON.stringify({ volume: "v", chunk_index: 42 }))).toEqual({ volume: "v", chunkIndex: 42 });
    expect(parseLastReading(JSON.stringify({ volume: "v", page: 3 }))).toEqual({ volume: "v", chunkIndex: 40 });
    expect(parseLastReading(JSON.stringify({ volume: "v", chunk_index: -1 }))).toBeNull();
  });
});
