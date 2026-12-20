import type { LibraryItem, LibraryWork, ReadingPositionItem } from "@truewords/api-client-ts/types";
import { describe, expect, it } from "vitest";
import { pickShelfBooks } from "@/features/hoondok/meditate/components/home-pc-shelf";

// 넓은 화면 홈 "말씀 서고" 표지 3권 — 최근 읽은 책 → 핀 → 서고 목록 앞, 같은 책은 한 번만(3차 b, 기준은 [확인 필요])
const work = (series: string, title: string) => ({ series, title }) as LibraryWork;
const WORKS = [
  work("cheonseong", "천성경"),
  work("pyeonghwa", "평화신경"),
  work("chambumo", "참부모경"),
  work("malsseum", "문선명선생 말씀선집"),
  work("gajeong", "가정맹세"),
];
const item = (volume: string, series: string | null) => ({ volume, book_series: series }) as LibraryItem;
const ITEMS = [item("vol-200", "malsseum"), item("vol-201", "malsseum"), item("vol-cs", "cheonseong")];
const position = (volume: string, series: string | null) => ({ volume, series }) as ReadingPositionItem;

const pick = (over: Partial<Parameters<typeof pickShelfBooks>[0]> = {}) =>
  pickShelfBooks({ works: WORKS, items: ITEMS, positions: [], pinnedSeries: [], isLoggedIn: true, ...over });
const seriesOf = (books: ReturnType<typeof pickShelfBooks>) => books.map((book) => book.series);

describe("말씀 서고 표지 3권 고르기", () => {
  it("최근 읽은 책 → 핀 → 서고 목록 앞 순서로 3권, 가장 최근 책에만 '읽는 중'", () => {
    const books = pick({ positions: [position("vol-g", "gajeong")], pinnedSeries: ["chambumo"] });
    expect(books).toEqual([
      { series: "gajeong", title: "가정맹세", isReading: true },
      { series: "chambumo", title: "참부모경", isReading: false },
      { series: "cheonseong", title: "천성경", isReading: false },
    ]);
  });

  it("읽던 기록에 책(series)이 비어 오면 권(volume)으로 서고 권 목록에서 책을 찾는다", () => {
    const books = pick({ positions: [position("vol-200", null)] });
    expect(seriesOf(books)).toEqual(["malsseum", "cheonseong", "pyeonghwa"]);
    expect(books[0]?.isReading).toBe(true);
  });

  it("한 책의 여러 권을 읽었어도 표지는 한 번만, 핀과 겹쳐도 한 번만", () => {
    const books = pick({
      positions: [position("vol-200", "malsseum"), position("vol-201", "malsseum")],
      pinnedSeries: ["malsseum", "pyeonghwa"],
    });
    expect(seriesOf(books)).toEqual(["malsseum", "pyeonghwa", "cheonseong"]);
  });

  it("서고 목록에 없는 책(최근·핀)은 건너뛰고, 그런 최근 책에는 '읽는 중'을 달지 않는다", () => {
    const books = pick({
      positions: [position("vol-x", "gone"), position("vol-unknown", null), position("vol-cs", null)],
      pinnedSeries: ["also-gone"],
    });
    expect(seriesOf(books)).toEqual(["cheonseong", "pyeonghwa", "chambumo"]);
    expect(books.map((book) => book.isReading)).toEqual([true, false, false]);
  });

  it("서고에 책이 3권보다 적으면 있는 만큼만", () => {
    expect(seriesOf(pick({ works: WORKS.slice(0, 2) }))).toEqual(["cheonseong", "pyeonghwa"]);
    expect(pick({ works: [] })).toEqual([]);
  });

  it("비로그인은 읽던 기록·핀을 보지 않고 서고 목록 앞 3권, '읽는 중' 없음", () => {
    const books = pick({
      isLoggedIn: false,
      positions: [position("vol-g", "gajeong")],
      pinnedSeries: ["chambumo"],
    });
    expect(seriesOf(books)).toEqual(["cheonseong", "pyeonghwa", "chambumo"]);
    expect(books.every((book) => !book.isReading)).toBe(true);
  });
});
