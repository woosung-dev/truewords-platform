import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ApiError } from "@truewords/api-client-ts";
import type { BookmarkItem, HighlightItem, SectionItem } from "@truewords/api-client-ts/types";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

let searchParams = new URLSearchParams();
const replace = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace, prefetch: vi.fn() }),
  usePathname: () => "/records",
  useSearchParams: () => searchParams,
}));
vi.mock("@/features/identity/api", () => ({
  identityAPI: { signup: vi.fn(), login: vi.fn(), logout: vi.fn(), me: vi.fn() },
}));
vi.mock("@/features/hoondok/library/api", async (original) => ({
  ...(await original<object>()),
  libraryAPI: { bookmarks: vi.fn(), removeBookmark: vi.fn(), highlights: vi.fn(), sections: vi.fn() },
}));
vi.mock("@/features/hoondok/missions-api", () => ({ missionsAPI: { complete: vi.fn(), summary: vi.fn() } }));
vi.mock("@/features/hoondok/note/notes-api", () => ({
  notesAPI: {
    list: vi.fn(),
    saveDaily: vi.fn(),
    addPray: vi.fn(),
    remove: vi.fn(),
    listMeditatePage: vi.fn(async () => ({ items: [], next_before: null })),
  },
}));
vi.mock("@/features/hoondok/summaries/api", () => ({ summariesAPI: { list: vi.fn(async () => []) } }));
vi.mock("@/features/hoondok/history-api", () => ({ historyAPI: { month: vi.fn() } }));
vi.mock("@/features/hoondok/weekly/api", () => ({
  weeklyAPI: { get: vi.fn(), put: vi.fn(), pin: vi.fn(), list: vi.fn() },
}));
vi.mock("@/features/hoondok/jeongseong-api", () => ({
  jeongseongAPI: { current: vi.fn(), create: vi.fn(), abandon: vi.fn() },
}));

import { GardenScreen } from "@/features/hoondok/garden/components/garden-screen";
import { jeongseongAPI } from "@/features/hoondok/jeongseong-api";
import { libraryAPI, wordsHref } from "@/features/hoondok/library/api";
import { notesAPI } from "@/features/hoondok/note/notes-api";
import { readAllNotes, writeNote } from "@/features/hoondok/note/storage";
import { DeviceRecordsScreen, notesAsText } from "@/features/hoondok/records/components/device-records";
import { NotesRecordsScreen } from "@/features/hoondok/records/components/notes-screen";
import { RecordsScreen } from "@/features/hoondok/records/components/records-screen";
import {
  applyFilter,
  countRecords,
  formatCount,
  parseRecordsFilter,
  recordsHref,
  sectionGroups,
  toRecords,
  volumeGroups,
  volumeTitle,
} from "@/features/hoondok/records/records";
import { HoondokScreenTitleContext } from "@/features/hoondok/screen-title";
import { screenFor } from "@/features/hoondok/screens";
import { summariesAPI } from "@/features/hoondok/summaries/api";
import { weeklyAPI } from "@/features/hoondok/weekly/api";
import { identityAPI } from "@/features/identity/api";

const USER = { id: "u1", email: "a@b.c", display_name: "효진" };
const VOLUME = "천성경.docx";

/** API-HD-053 구절 형광펜. 기본은 원문이 열린 권(`readable: true`)이고 quote 는 "단락 N 고른 구절". */
function highlight(
  overrides: Partial<HighlightItem> & Pick<HighlightItem, "id" | "chunk_id" | "start_chunk_index">,
): HighlightItem {
  return {
    volume: VOLUME,
    start_offset: 0,
    end_chunk_index: overrides.start_chunk_index,
    end_offset: 8,
    quote: `단락 ${overrides.start_chunk_index + 1} 고른 구절`,
    color: 1,
    note: null,
    created_at: "2026-09-28T01:00:00Z",
    updated_at: "2026-09-28T01:00:00Z",
    work_title: "천성경",
    label: "천성경",
    readable: true,
    ...overrides,
  };
}

function bookmark(overrides: Partial<BookmarkItem> & Pick<BookmarkItem, "id" | "chunk_index">): BookmarkItem {
  return {
    volume: VOLUME,
    chunk_id: `c${overrides.chunk_index}`,
    excerpt: "북마크한 구간의 앞부분",
    section_title: "1장 참사랑의 근본",
    created_at: "2026-09-28T01:00:00Z",
    work_title: "천성경",
    label: "천성경",
    readable: true,
    ...overrides,
  };
}

// 최신순(서버 순서): 분홍 노트 → 노랑 → 초록(평화경).
const HIGHLIGHTS: HighlightItem[] = [
  highlight({
    id: "h12",
    chunk_id: "c12",
    start_chunk_index: 11,
    color: 3,
    note: "아이와 함께 읽음",
    updated_at: "2026-09-28T01:00:00Z",
  }),
  highlight({ id: "h11", chunk_id: "c11", start_chunk_index: 10, color: 1, updated_at: "2026-09-27T01:00:00Z" }),
  highlight({
    id: "p1",
    chunk_id: "p1",
    start_chunk_index: 0,
    color: 2,
    volume: "평화경.docx",
    work_title: "평화경",
    label: "평화경",
    updated_at: "2026-09-25T01:00:00Z",
  }),
];
const RECORDS = toRecords(HIGHLIGHTS).items;

const SECTIONS: SectionItem[] = [
  {
    position: 1,
    level: 1,
    title: "제1편 참사랑",
    start_chunk_index: 0,
    end_chunk_index: 19,
    spoken_on: null,
    place: null,
  },
  {
    position: 2,
    level: 2,
    title: "1장 참사랑의 근본",
    start_chunk_index: 0,
    end_chunk_index: 9,
    spoken_on: null,
    place: null,
  },
  {
    position: 3,
    level: 2,
    title: "2장 참사랑의 속성",
    start_chunk_index: 10,
    end_chunk_index: 19,
    spoken_on: null,
    place: null,
  },
];

function wrap(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function loggedIn(highlights: HighlightItem[] = HIGHLIGHTS, bookmarks: BookmarkItem[] = []) {
  vi.mocked(libraryAPI.bookmarks).mockResolvedValue({ items: bookmarks });
  vi.mocked(identityAPI.me).mockResolvedValue({ user: USER });
  vi.mocked(libraryAPI.highlights).mockResolvedValue({ items: highlights });
  vi.mocked(libraryAPI.sections).mockResolvedValue({ volume: VOLUME, sections: SECTIONS });
}

function loggedOut() {
  vi.mocked(identityAPI.me).mockRejectedValue(new ApiError(401, { message: "x" }));
}

function manyHighlights(count: number): HighlightItem[] {
  return Array.from({ length: count }, (_, index) =>
    highlight({ id: `h${index}`, chunk_id: `c${index}`, start_chunk_index: index }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  searchParams = new URLSearchParams();
});

describe("형광펜·노트·북마크 순수 함수", () => {
  it("화면 레지스트리: 두 화면 모두 정원 탭이고 뒤로는 정원이다", () => {
    for (const [path, title] of [
      ["/records", "형광펜·노트"],
      ["/records/device", "이 기기의 기록"],
      ["/records/notes", "나의 한 줄"],
    ]) {
      const screen = screenFor(path);
      expect([screen.title, screen.backHref, screen.tabId]).toEqual([title, "/garden", "garden"]);
    }
  });

  it("URL 필터: 모르는 값은 기본값이고 기본값은 URL 에 쓰지 않는다", () => {
    expect(parseRecordsFilter(new URLSearchParams("tab=x&color=9"))).toEqual({
      tab: "highlight",
      color: null,
      volume: null,
    });
    expect(parseRecordsFilter(new URLSearchParams("tab=note&color=3&volume=천성경.docx"))).toEqual({
      tab: "note",
      color: 3,
      volume: VOLUME,
    });
    expect(recordsHref()).toBe("/records");
    expect(recordsHref({ tab: "note", color: 3 })).toBe("/records?tab=note&color=3");
    expect(recordsHref({ color: 2, volume: VOLUME })).toBe(
      `/records?color=2&volume=${encodeURIComponent(VOLUME).replace(/%20/g, "+")}`,
    );
    // 북마크에는 색이 없다
    expect(parseRecordsFilter(new URLSearchParams("tab=bookmark&color=2"))).toMatchObject({
      tab: "bookmark",
      color: null,
    });
    expect(recordsHref({ tab: "bookmark", color: 2 })).toBe("/records?tab=bookmark");
  });

  it("형광펜 글은 quote 이고 원문이 막히면 글이 없다", () => {
    const { items } = toRecords([
      highlight({ id: "h1", chunk_id: "c1", start_chunk_index: 0, start_offset: 4, quote: "고른 그대로" }),
      highlight({ id: "h2", chunk_id: "c2", start_chunk_index: 1, readable: false }),
      // 필드가 없는 예전 응답은 닫힌 쪽으로 둔다
      highlight({ id: "h3", chunk_id: "c3", start_chunk_index: 2, readable: undefined }),
    ]);
    expect(items.map((entry) => [entry.key, entry.chunk_index, entry.offset, entry.text])).toEqual([
      ["h1", 0, 4, "고른 그대로"],
      ["h2", 1, 0, null],
      ["h3", 2, 0, null],
    ]);
  });

  it("북마크 글은 앞부분이고, 없으면 장 제목·단락 번호로 대신하며, 원문이 막히면 글이 없다", () => {
    const { items } = toRecords(
      [],
      [
        bookmark({ id: "b1", chunk_index: 0 }),
        bookmark({ id: "b2", chunk_index: 1, excerpt: null }),
        bookmark({ id: "b3", chunk_index: 2, excerpt: null, section_title: null }),
        bookmark({ id: "b4", chunk_index: 3, excerpt: null, section_title: null, readable: false }),
      ],
    );
    expect(items.map((entry) => entry.text)).toEqual(["북마크한 구간의 앞부분", "1장 참사랑의 근본", "단락 3", null]);
    expect(countRecords(items)).toEqual({ highlight: 0, note: 0, bookmark: 4 });
  });

  it("노트는 형광펜에 포함해 세고, 형광펜 목록이 상한이면 둘 다 '+' 를 붙인다", () => {
    expect(countRecords(RECORDS)).toEqual({ highlight: 3, note: 1, bookmark: 0 });
    expect(formatCount(23, false)).toBe("23");
    expect(formatCount(500, true)).toBe("500+");
    expect(formatCount(0, true)).toBe("0");
    // 공백만 있는 노트는 노트가 아니다
    const blank = toRecords([highlight({ id: "x", chunk_id: "x", start_chunk_index: 1, note: "  " })]);
    expect(countRecords(blank.items).note).toBe(0);

    expect(toRecords(manyHighlights(499)).capped).toEqual({ highlight: false, note: false, bookmark: false });
    expect(toRecords(manyHighlights(500)).capped).toEqual({ highlight: true, note: true, bookmark: false });
  });

  it("색·권으로 거르고 권은 최근에 남긴 순서로 묶는다", () => {
    expect(applyFilter(RECORDS, { tab: "highlight", color: 3, volume: null }).map((m) => m.chunk_id)).toEqual(["c12"]);
    expect(
      applyFilter(RECORDS, { tab: "highlight", color: null, volume: "평화경.docx" }).map((m) => m.chunk_id),
    ).toEqual(["p1"]);
    expect(volumeGroups(RECORDS)).toEqual([
      { volume: VOLUME, title: "천성경", count: 2 },
      { volume: "평화경.docx", title: "평화경", count: 1 },
    ]);
    expect(volumeTitle({ work_title: "문선명선생 말씀선집", label: "355권" })).toBe("문선명선생 말씀선집 355권");
    expect(volumeTitle({ work_title: "말씀선집 355권", label: "355권" })).toBe("말씀선집 355권");
  });

  it("한 권은 원문 순서(단락, 글자 위치)로 놓고 더 좁은 장 머리 아래에 묶는다", () => {
    const { items } = toRecords([
      highlight({ id: "a", chunk_id: "c13", start_chunk_index: 12 }),
      highlight({ id: "b", chunk_id: "c4", start_chunk_index: 3 }),
      highlight({ id: "c", chunk_id: "c26", start_chunk_index: 25 }),
      highlight({ id: "d", chunk_id: "c11", start_chunk_index: 10, start_offset: 30 }),
      highlight({ id: "e", chunk_id: "c11", start_chunk_index: 10, start_offset: 5 }),
    ]);
    const groups = sectionGroups(items, SECTIONS);
    expect(groups.map((g) => [g.section?.title ?? null, g.items.map((entry) => entry.key)])).toEqual([
      ["1장 참사랑의 근본", ["b"]],
      ["2장 참사랑의 속성", ["e", "d", "a"]],
      [null, ["c"]],
    ]);
    // 목차가 없으면 머리 없는 한 묶음
    expect(sectionGroups(items, [])).toHaveLength(1);
  });
});

describe("정원 '모아 보기' 묶음", () => {
  function renderGarden() {
    vi.mocked(weeklyAPI.list).mockResolvedValue({ items: [], next_before: null });
    vi.mocked(jeongseongAPI.current).mockResolvedValue({ period: null });
    return render(wrap(<GardenScreen />));
  }

  it("형광펜·노트·지난 훈독은 수 없이 입구 줄만 두고, 형광펜 목록을 부르지 않는다", async () => {
    loggedIn();
    renderGarden();
    expect(await screen.findByRole("heading", { name: "모아 보기" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "형광펜·노트" })).toHaveAttribute("href", "/records");
    expect(screen.getByRole("link", { name: /지난 훈독/ })).toHaveAttribute("href", "/garden/past");
    expect(screen.queryByRole("navigation", { name: "나의 기록 종류" })).toBeNull();
    expect(libraryAPI.highlights).not.toHaveBeenCalled();
  });

  it("비로그인은 모아 보기를 두지 않는다", async () => {
    loggedOut();
    renderGarden();
    expect(await screen.findByRole("link", { name: "로그인하고 기록 보기" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "모아 보기" })).toBeNull();
    expect(libraryAPI.highlights).not.toHaveBeenCalled();
  });
});

describe("형광펜·노트·북마크 화면", () => {
  function renderRecords() {
    return render(wrap(<RecordsScreen />));
  }

  it("기본은 형광펜 탭 최신순이고 탭·색 칩은 URL 을 바꾼다", async () => {
    loggedIn();
    renderRecords();
    const tabs = await screen.findByRole("tablist", { name: "기록 종류" });
    expect(within(tabs).getByRole("tab", { name: "형광펜 3" })).toHaveAttribute("aria-selected", "true");
    const list = screen.getByRole("tabpanel");
    const links = within(list).getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      wordsHref(VOLUME, "c12"),
      wordsHref(VOLUME, "c11"),
      wordsHref("평화경.docx", "p1"),
    ]);
    // 노트는 quote 와 메모를 함께 보인다
    expect(links[0]).toHaveTextContent("단락 12 고른 구절");
    expect(links[0]).toHaveTextContent("아이와 함께 읽음");
    expect(links[0]).toHaveTextContent("분홍");

    fireEvent.click(within(tabs).getByRole("tab", { name: "노트 1" }));
    expect(replace).toHaveBeenLastCalledWith("/records?tab=note", { scroll: false });
    const colors = screen.getByRole("group", { name: "형광펜 색" });
    expect(within(colors).getByRole("button", { name: "전체" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(within(colors).getByRole("button", { name: "분홍 1" }));
    expect(replace).toHaveBeenLastCalledWith("/records?color=3", { scroll: false });
  });

  it("URL 의 탭·색을 그대로 보인다 — 뒤로 돌아오면 같은 칩이 골라져 있다", async () => {
    searchParams = new URLSearchParams("color=3");
    loggedIn();
    renderRecords();
    const colors = await screen.findByRole("group", { name: "형광펜 색" });
    expect(within(colors).getByRole("button", { name: "분홍 1" })).toHaveAttribute("aria-pressed", "true");
    expect(within(screen.getByRole("tabpanel")).getAllByRole("link")).toHaveLength(1);
  });

  it("북마크 탭은 색 칩 없이 모으고, 누르면 원문으로 가며, 목록에서 바로 뺀다", async () => {
    searchParams = new URLSearchParams("tab=bookmark");
    loggedIn(HIGHLIGHTS, [bookmark({ id: "b1", chunk_index: 4 })]);
    renderRecords();
    const tabs = await screen.findByRole("tablist", { name: "기록 종류" });
    expect(
      within(tabs)
        .getAllByRole("tab")
        .map((tab) => tab.textContent),
    ).toEqual(["형광펜 3", "노트 1", "북마크 1"]);
    expect(within(tabs).getByRole("tab", { name: "북마크 1" })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByRole("group", { name: "형광펜 색" })).toBeNull();
    expect(screen.getByRole("link", { name: /북마크한 구간의 앞부분/ })).toHaveAttribute(
      "href",
      wordsHref(VOLUME, "c4"),
    );

    vi.mocked(libraryAPI.removeBookmark).mockResolvedValue(undefined);
    vi.mocked(libraryAPI.bookmarks).mockResolvedValue({ items: [] });
    fireEvent.click(screen.getByRole("button", { name: /^북마크 빼기/ }));
    expect(await screen.findByRole("heading", { name: "아직 남긴 북마크가 없어요" })).toBeInTheDocument();
    expect(libraryAPI.removeBookmark).toHaveBeenCalledWith("b1");
  });

  it("북마크만 못 읽으면 형광펜은 그대로 보이고 북마크 탭에서만 알린다", async () => {
    loggedIn();
    vi.mocked(libraryAPI.bookmarks).mockRejectedValue(new Error("down"));
    const { unmount } = renderRecords();
    expect(await screen.findByRole("tab", { name: "형광펜 3" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "기록을 불러오지 못했어요" })).toBeNull();
    unmount();
    searchParams = new URLSearchParams("tab=bookmark");
    renderRecords();
    expect(await screen.findByRole("heading", { name: "기록을 불러오지 못했어요" })).toBeInTheDocument();
  });

  it("권을 고르면 목차 장 머리 아래 원문 순서(단락, 글자 위치)로 놓는다", async () => {
    searchParams = new URLSearchParams(`volume=${encodeURIComponent(VOLUME)}`);
    loggedIn([
      highlight({ id: "a", chunk_id: "c12", start_chunk_index: 11 }),
      highlight({ id: "b", chunk_id: "c2", start_chunk_index: 1 }),
      highlight({ id: "c", chunk_id: "c11", start_chunk_index: 10, start_offset: 20, quote: "뒤 구절" }),
      highlight({ id: "d", chunk_id: "c11", start_chunk_index: 10, start_offset: 3, quote: "앞 구절" }),
    ]);
    renderRecords();
    const volumes = await screen.findByRole("group", { name: "권" });
    expect(within(volumes).getByRole("button", { name: "천성경 4" })).toHaveAttribute("aria-pressed", "true");
    await screen.findByRole("heading", { name: "2장 참사랑의 속성" });
    expect(libraryAPI.sections).toHaveBeenCalledWith(VOLUME, expect.anything());
    const headings = screen.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent);
    expect(headings).toEqual(["1장 참사랑의 근본", "2장 참사랑의 속성"]);
    const quotes = [...screen.getByRole("tabpanel").querySelectorAll(".rc-q")].map((node) => node.textContent);
    expect(quotes).toEqual(["단락 2 고른 구절", "앞 구절", "뒤 구절", "단락 12 고른 구절"]);

    fireEvent.click(within(volumes).getByRole("button", { name: "모든 권" }));
    expect(replace).toHaveBeenLastCalledWith("/records", { scroll: false });
  });

  it("원문이 막힌 권의 형광펜은 quote·링크 대신 '원문 공개 확인 중' 이고 내 노트는 남는다", async () => {
    loggedIn([
      highlight({
        id: "h1",
        chunk_id: "c1",
        start_chunk_index: 0,
        quote: "숨길 구절",
        note: "내 노트",
        readable: false,
      }),
    ]);
    renderRecords();
    const panel = await screen.findByRole("tabpanel");
    expect(within(panel).getByText("원문 공개 확인 중")).toBeInTheDocument();
    expect(within(panel).queryByText("숨길 구절")).toBeNull();
    expect(within(panel).getByText("내 노트")).toBeInTheDocument();
    expect(within(panel).queryAllByRole("link")).toHaveLength(0);
  });

  it("형광펜이 상한이면 그 탭에 상한 안내를 둔다", async () => {
    loggedIn(manyHighlights(500));
    renderRecords();
    expect(await screen.findByRole("tab", { name: "형광펜 500+" })).toBeInTheDocument();
    expect(screen.getByText("최근 형광펜 500개까지 모아 보여요.")).toBeInTheDocument();
    // 칩 수도 상한 안의 수라 "+" 를 붙인다 — 탭만 500+ 이고 칩이 500 이면 전부인 것처럼 읽힌다
    expect(screen.getByRole("button", { name: "노랑 500+" })).toBeInTheDocument();
  });

  it("북마크로 들어오면 기록이 없거나 비로그인이어도 제목이 북마크다", async () => {
    searchParams = new URLSearchParams("tab=bookmark");
    const setTitle = vi.fn();
    const records = (
      <HoondokScreenTitleContext value={setTitle}>
        <RecordsScreen />
      </HoondokScreenTitleContext>
    );
    loggedIn([]);
    const { unmount } = render(wrap(records));
    expect(setTitle).toHaveBeenLastCalledWith("북마크");
    expect(await screen.findByRole("heading", { name: "아직 남긴 기록이 없어요" })).toBeInTheDocument();
    expect(setTitle).toHaveBeenLastCalledWith("북마크");
    unmount();

    loggedOut();
    render(wrap(records));
    await screen.findByRole("link", { name: "시작하기" });
    expect(setTitle).toHaveBeenLastCalledWith("북마크");
  });

  it("빈 기록 · 빈 탭 · 오류 · 비로그인", async () => {
    loggedIn([]);
    const { unmount } = renderRecords();
    expect(await screen.findByRole("heading", { name: "아직 남긴 기록이 없어요" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "말씀 서고로 가기" })).toHaveAttribute("href", "/library");
    unmount();

    searchParams = new URLSearchParams("tab=note");
    loggedIn([highlight({ id: "h1", chunk_id: "c1", start_chunk_index: 0 })]);
    const second = renderRecords();
    expect(await screen.findByRole("heading", { name: "아직 남긴 노트가 없어요" })).toBeInTheDocument();
    second.unmount();

    loggedIn();
    vi.mocked(libraryAPI.highlights).mockRejectedValue(new Error("down"));
    const third = renderRecords();
    expect(await screen.findByRole("heading", { name: "기록을 불러오지 못했어요" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "다시 시도" })).toBeInTheDocument();
    third.unmount();

    vi.mocked(libraryAPI.highlights).mockClear();
    loggedOut();
    renderRecords();
    expect(await screen.findByRole("link", { name: "시작하기" })).toHaveAttribute(
      "href",
      expect.stringContaining(encodeURIComponent("/records")),
    );
    expect(libraryAPI.highlights).not.toHaveBeenCalled();
  });
});

describe("이 기기의 기록", () => {
  it("한 줄은 날짜 최신순이고 날짜가 아닌 키·빈 값은 건너뛴다", () => {
    writeNote("2026-09-21", "새벽에 기도하기");
    writeNote("2026-09-28", "아이에게 먼저 인사하기");
    writeNote("2026-09-24", "끝까지 듣기");
    localStorage.setItem("hoondok:note:not-a-date", "x");
    localStorage.setItem("hoondok:note:2026-09-25", "   ");
    expect(readAllNotes().map((note) => note.date)).toEqual(["2026-09-28", "2026-09-24", "2026-09-21"]);
    // 저장값이 그대로면 같은 참조 — useSyncExternalStore 무한 렌더 방지
    expect(readAllNotes()).toBe(readAllNotes());
    expect(notesAsText(readAllNotes().slice(0, 2))).toBe(
      "2026년 9월 28일\n아이에게 먼저 인사하기\n\n2026년 9월 24일\n끝까지 듣기",
    );
  });

  it("한 줄 전부를 날짜와 함께 복사한다 — AI 답은 계정에 보관하므로 여기 없다, 서버 요청 0", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    writeNote("2026-09-26", "안부 전화 드리기");
    writeNote("2026-09-28", "먼저 인사하기");

    render(<DeviceRecordsScreen />);
    const items = await screen.findAllByRole("listitem");
    expect(items.map((item) => item.querySelector("time")?.getAttribute("datetime"))).toEqual([
      "2026-09-28",
      "2026-09-26",
    ]);
    fireEvent.click(screen.getByRole("button", { name: "한 줄 모두 글로 복사" }));
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith("2026년 9월 28일\n먼저 인사하기\n\n2026년 9월 26일\n안부 전화 드리기"),
    );
    expect(await screen.findByText("복사했어요")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "저장한 AI 답" })).not.toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it("정원 입구는 기기 기록이 있을 때만 — 비로그인 정원에만 둔다", async () => {
    loggedOut();
    const { unmount } = render(wrap(<GardenScreen />));
    await screen.findByRole("link", { name: "로그인하고 기록 보기" });
    expect(screen.queryByRole("link", { name: /오늘의 한 줄/ })).toBeNull();
    unmount();

    writeNote("2026-09-28", "먼저 인사하기");
    render(wrap(<GardenScreen />));
    await screen.findByRole("link", { name: "로그인하고 기록 보기" });
    expect(screen.getByRole("link", { name: /오늘의 한 줄 1개/ })).toHaveAttribute("href", "/records/device");
    expect(libraryAPI.highlights).not.toHaveBeenCalled();
  });
});

describe("나의 한 줄 (SCR-PWA-035)", () => {
  function note(kind: "daily" | "pray", date: string, text: string) {
    return { id: `${kind}-${date}`, kind, note_date: date, text, card_id: null, created_at: "", updated_at: "" };
  }

  it("계정의 두 한 줄을 날짜 최신순으로 보이고, 더 있으면 그 날짜 이전을 더 읽는다", async () => {
    loggedIn();
    vi.mocked(notesAPI.list).mockImplementation(async (kind, before) => {
      if (kind === "pray") return { items: [note("pray", "2026-09-27", "먼저 듣기")], next_before: null };
      return before
        ? { items: [note("daily", "2026-09-20", "지난 한 줄")], next_before: null }
        : { items: [note("daily", "2026-09-28", "새 한 줄")], next_before: "2026-09-28" };
    });
    render(wrap(<NotesRecordsScreen />));

    expect(await screen.findByText("새 한 줄")).toBeInTheDocument();
    expect(await screen.findByText("먼저 듣기")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "더 보기" }));
    expect(await screen.findByText("지난 한 줄")).toBeInTheDocument();
    expect(notesAPI.list).toHaveBeenCalledWith("daily", "2026-09-28");
    const times = screen.getAllByRole("listitem").map((item) => item.querySelector("time")?.getAttribute("datetime"));
    expect(times).toEqual(["2026-09-28", "2026-09-20", "2026-09-27"]);
  });

  it("줄마다 확인 한 번 뒤 계정에서 지우고 목록에서 뺀다", async () => {
    loggedIn();
    let daily = [note("daily", "2026-09-28", "새 한 줄"), note("daily", "2026-09-27", "남는 한 줄")];
    vi.mocked(notesAPI.list).mockImplementation(async (kind) =>
      kind === "daily" ? { items: daily, next_before: null } : { items: [], next_before: null },
    );
    vi.mocked(notesAPI.remove).mockImplementation(async (id) => {
      daily = daily.filter((item) => item.id !== id);
    });
    render(wrap(<NotesRecordsScreen />));

    fireEvent.click(await screen.findByRole("button", { name: "9월 28일 월요일 한 줄 지우기" }));
    const dialog = await screen.findByRole("dialog", { name: "이 한 줄을 지울까요?" });
    expect(notesAPI.remove).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "지우기" }));

    await waitFor(() => expect(screen.queryByText("새 한 줄")).toBeNull());
    expect(notesAPI.remove).toHaveBeenCalledWith("daily-2026-09-28");
    expect(screen.getByText("남는 한 줄")).toBeInTheDocument();
  });

  it("지우기가 실패하면 그 줄을 되돌리고 알린다, 그만두기는 아무것도 지우지 않는다", async () => {
    loggedIn();
    vi.mocked(notesAPI.list).mockImplementation(async (kind) =>
      kind === "pray"
        ? { items: [note("pray", "2026-09-27", "먼저 듣기")], next_before: null }
        : { items: [], next_before: null },
    );
    vi.mocked(notesAPI.remove).mockRejectedValue(new Error("down"));
    render(wrap(<NotesRecordsScreen />));

    const button = await screen.findByRole("button", { name: "9월 27일 일요일 한 줄 지우기" });
    fireEvent.click(button);
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "그만두기" }));
    expect(notesAPI.remove).not.toHaveBeenCalled();

    fireEvent.click(button);
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "지우기" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("지우지 못했어요");
    expect(screen.getByText("먼저 듣기")).toBeInTheDocument();
  });

  it("AI 요약 묵상 답은 질문·답·요약 제목과 함께 묵상 칸에 모인다", async () => {
    loggedIn();
    vi.mocked(notesAPI.list).mockResolvedValue({ items: [], next_before: null });
    vi.mocked(notesAPI.listMeditatePage).mockResolvedValue({
      items: [
        {
          id: "m1",
          summary_id: "s1",
          question_index: 0,
          question: "오늘 누구에게 먼저 다가갈까요?",
          text: "어머니께 전화 드리기",
          note_date: "2026-09-28",
          volume: VOLUME,
          section_position: 2,
          created_at: "",
          updated_at: "",
        },
      ],
      next_before: null,
    });
    vi.mocked(summariesAPI.list).mockResolvedValue([
      {
        id: "s1",
        title: "참사랑의 근본",
        content_right_id: "r",
        group_title: "",
        lead: "",
        position: 1,
        slug: "s1",
        work_title: "천성경",
      },
    ]);
    render(wrap(<NotesRecordsScreen />));

    const section = (await screen.findByRole("heading", { name: "AI 요약 묵상" })).closest(".sect");
    expect(section).not.toBeNull();
    const scoped = within(section as HTMLElement);
    expect(await scoped.findByText("어머니께 전화 드리기")).toBeInTheDocument();
    expect(scoped.getByText("오늘 누구에게 먼저 다가갈까요?")).toBeInTheDocument();
    expect(await scoped.findByText(/참사랑의 근본 묵상/)).toBeInTheDocument();
    expect(notesAPI.listMeditatePage).toHaveBeenCalledWith({ before: null });
  });

  it("비로그인은 시작하기로 보내고 서버 한 줄을 읽지 않는다", async () => {
    loggedOut();
    render(wrap(<NotesRecordsScreen />));
    expect(await screen.findByRole("link", { name: "시작하기" })).toHaveAttribute(
      "href",
      expect.stringContaining(encodeURIComponent("/records/notes")),
    );
    expect(notesAPI.list).not.toHaveBeenCalled();
  });
});
