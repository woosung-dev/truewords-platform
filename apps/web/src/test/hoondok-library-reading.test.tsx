// PLAN-HD-007 말씀 서고 3계층·읽기 기록. 기존 hoondok-library.test.tsx 가 검증한 평면 목록·검색은 그대로 두고
// 여기서는 저작물 → 권 → 장, 단락 표시, AI 요약 전체 화면, 이어 읽기 병합과 구절 형광펜·메모(API-HD-053)를 본다.
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ApiError } from "@truewords/api-client-ts";
import type { BookmarkItem, HighlightInput, HighlightItem } from "@truewords/api-client-ts/types";
import { type ReactNode, useInsertionEffect } from "react";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

let pathname = "/library";
const { push, replace, router } = vi.hoisted(() => {
  const push = vi.fn();
  const replace = vi.fn();
  // 실제 앱처럼 렌더마다 같은 객체를 준다
  return { push, replace, router: { push, replace } };
});
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  usePathname: () => pathname,
  useRouter: () => router,
}));
vi.mock("@/features/hoondok/library/api", async (original) => ({
  ...(await original<object>()),
  libraryAPI: {
    list: vi.fn(),
    search: vi.fn(),
    words: vi.fn(),
    series: vi.fn(),
    sections: vi.fn(),
    readingPositions: vi.fn(),
    saveReadingPosition: vi.fn(),
    readRanges: vi.fn(),
    addReadRanges: vi.fn(),
    bookmarks: vi.fn(),
    addBookmark: vi.fn(),
    removeBookmark: vi.fn(),
    highlights: vi.fn(),
    createHighlight: vi.fn(),
    updateHighlight: vi.fn(),
    deleteHighlight: vi.fn(),
  },
}));
vi.mock("@/features/identity/api", () => ({ identityAPI: { me: vi.fn() } }));
vi.mock("@/features/hoondok/prefs/prefs-api", () => ({ prefsAPI: { get: vi.fn(), patch: vi.fn(async () => ({})) } }));
vi.mock("@/features/hoondok/summaries/api", () => ({
  summariesAPI: { list: vi.fn(async () => []), detail: vi.fn(), evidence: vi.fn() },
}));
vi.mock("@/features/hoondok/missions-api", () => ({ missionsAPI: { summary: vi.fn(), complete: vi.fn() } }));
vi.mock("@/features/hoondok/note/notes-api", async (original) => {
  const actual = await original<typeof import("@/features/hoondok/note/notes-api")>();
  return {
    notesAPI: {
      ...actual.notesAPI,
      listMeditate: vi.fn(async () => ({ items: [], next_before: null })),
      saveMeditate: vi.fn(),
    },
  };
});

import SeriesPage from "@/app/(hoondok)/library/[series]/page";
import LibraryPage from "@/app/(hoondok)/library/page";
import WordsPage from "@/app/(hoondok)/words/[id]/page";
import { cardsAPI } from "@/features/hoondok/cards/api";
import { cardPath } from "@/features/hoondok/cards/share";
import { libraryAPI, seriesHref, wordsHref } from "@/features/hoondok/library/api";
import { writeLastReading } from "@/features/hoondok/library/last-reading";
import { shelfCategories } from "@/features/hoondok/library/library-query";
import { stashMeditateDrafts } from "@/features/hoondok/library/meditate-drafts";
import { ANSWER_DRAFTS_KEY, clearGuestStorage } from "@/features/hoondok/meditate/guest-draft";
import { missionsAPI } from "@/features/hoondok/missions-api";
import { notesAPI } from "@/features/hoondok/note/notes-api";
import { clearPrefsCache, readAccountPrefs, setPrefsUser } from "@/features/hoondok/prefs/account-prefs";
import { aiSummaryListKey, LIBRARY_KEY } from "@/features/hoondok/query-keys";
import { summariesAPI } from "@/features/hoondok/summaries/api";
import { identityAPI } from "@/features/identity/api";

const USER = { id: "u1", email: "a@b.c", display_name: "효진" };
const VOLUME = "말씀선집   001권.pdf";
const SERIES = "father_anthology";
const ITEM = {
  volume: VOLUME,
  work_title: "말씀선집 001권",
  scope_search: true,
  scope_full_text: true,
  source_keys: ["A"],
  book_series: SERIES,
  authority_grade: "O1" as const,
};
const OTHER = { ...ITEM, volume: "말씀선집   002권.pdf", work_title: "말씀선집 002권" };
const WORK = {
  series: SERIES,
  title: "문선명선생 말씀선집",
  volume_count: 615,
  allowed_count: 2,
  authority_grade: "O1" as const,
  scope_search: true,
  scope_full_text: true,
};
const SECTIONS = [
  {
    position: 1,
    level: 1,
    title: "제1편 감사의 길",
    start_chunk_index: 0,
    end_chunk_index: 19,
    spoken_on: null,
    place: null,
  },
  {
    position: 2,
    level: 2,
    title: "1장 이웃을 듣는 마음",
    start_chunk_index: 0,
    end_chunk_index: 19,
    spoken_on: "1956년 4월 8일",
    place: "전 본부교회",
  },
];
const WORDS = {
  volume: VOLUME,
  work_title: "말씀선집 001권",
  scope_search: true,
  scope_full_text: true,
  source_keys: ["A"],
  book_series: SERIES,
  authority_grade: "O1" as const,
  page: 1,
  page_size: 5,
  total_chunks: 25,
  total_pages: 2,
  section: { position: 2, level: 2, title: "1장 이웃을 듣는 마음" },
  section_part: 1,
  section_parts: 2,
  next_page_size: 3,
  chunks: [
    { chunk_id: "c0", chunk_index: 0, text: "첫째 단락의 본문", display_text: "첫째 단락의 본문" },
    { chunk_id: "c1", chunk_index: 1, text: "둘째 단락의 본문", display_text: "둘째 단락의 본문" },
  ],
  body: "첫째 단락의 본문",
};

/** 형광펜 서버 흉내 — 쓰기가 끝난 뒤 다시 읽어도 같은 값을 돌려주게 메모리에 둔다. */
let serverHighlights: HighlightItem[] = [];
let clock = 0;
function tick(): string {
  clock += 1;
  return new Date(Date.UTC(2026, 8, 29, 0, 0, clock)).toISOString();
}
function highlight(overrides: Partial<HighlightItem> = {}): HighlightItem {
  const at = tick();
  return {
    id: "h1",
    volume: VOLUME,
    chunk_id: "c0",
    start_chunk_index: 0,
    start_offset: 3,
    end_chunk_index: 0,
    end_offset: 6,
    quote: "단락의",
    color: 2,
    note: null,
    created_at: at,
    updated_at: at,
    work_title: ITEM.work_title,
    label: "001권",
    ...overrides,
  };
}

function show(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{children}</QueryClientProvider>);
}
function loggedIn() {
  vi.mocked(identityAPI.me).mockResolvedValue({ user: USER });
}
let serverBookmarks: BookmarkItem[] = [];
function bookmark(index: number): BookmarkItem {
  return {
    id: `bm-c${index}`,
    volume: VOLUME,
    chunk_id: `c${index}`,
    chunk_index: index,
    excerpt: "북마크한 구간의 앞부분",
    section_title: null,
    created_at: "2026-12-22T01:00:00Z",
    work_title: ITEM.work_title,
    label: ITEM.work_title,
    readable: true,
  };
}
/** 읽기 도구의 "노트" 로 시트를 연다 */
async function openNotes() {
  await screen.findByText("첫째 단락의 본문");
  fireEvent.click(screen.getAllByRole("button", { name: "노트" })[0]);
  return screen.findByRole("dialog", { name: "노트" });
}

async function showWords(searchParams: Record<string, string> = {}) {
  return show(
    await WordsPage({
      params: Promise.resolve({ id: encodeURIComponent(VOLUME) }),
      searchParams: Promise.resolve(searchParams),
    }),
  );
}

beforeEach(() => {
  pathname = "/library";
  vi.clearAllMocks();
  localStorage.clear();
  clearPrefsCache();
  window.getSelection()?.removeAllRanges();
  serverHighlights = [];
  serverBookmarks = [];
  vi.mocked(libraryAPI.bookmarks).mockImplementation(async () => ({ items: [...serverBookmarks] }));
  vi.mocked(libraryAPI.addBookmark).mockImplementation(async (input) => {
    const item = { ...bookmark(input.chunk_index), excerpt: input.excerpt };
    serverBookmarks = [item, ...serverBookmarks];
    return item;
  });
  vi.mocked(libraryAPI.removeBookmark).mockImplementation(async (id) => {
    serverBookmarks = serverBookmarks.filter((item) => item.id !== id);
  });
  let created = 0;
  vi.mocked(libraryAPI.highlights).mockImplementation(async () => ({ items: [...serverHighlights] }));
  vi.mocked(libraryAPI.createHighlight).mockImplementation(async (input: HighlightInput) => {
    created += 1;
    const item = highlight({ ...input, id: `new-${created}`, note: input.note ?? null });
    serverHighlights = [item, ...serverHighlights];
    return item;
  });
  vi.mocked(libraryAPI.updateHighlight).mockImplementation(async (id, patch) => {
    const current = serverHighlights.find((item) => item.id === id);
    if (!current) throw new ApiError(404, { message: "not found" });
    const next = {
      ...current,
      color: patch.color ?? current.color,
      note: patch.note === undefined ? current.note : patch.note || null,
      updated_at: tick(),
    };
    serverHighlights = serverHighlights.map((item) => (item.id === id ? next : item));
    return next;
  });
  vi.mocked(libraryAPI.deleteHighlight).mockImplementation(async (id) => {
    serverHighlights = serverHighlights.filter((item) => item.id !== id);
  });
  vi.mocked(identityAPI.me).mockRejectedValue(new ApiError(401, { message: "unauthorized" }));
  vi.mocked(libraryAPI.list).mockResolvedValue({ items: [ITEM, OTHER], works: [WORK] });
  vi.mocked(libraryAPI.words).mockResolvedValue(WORDS);
  vi.mocked(libraryAPI.sections).mockResolvedValue({ volume: VOLUME, sections: SECTIONS });
  vi.mocked(libraryAPI.readingPositions).mockResolvedValue({ items: [] });
  vi.mocked(libraryAPI.readRanges).mockResolvedValue({ volume: VOLUME, ranges: [] });
  vi.mocked(libraryAPI.addReadRanges).mockResolvedValue({ items: [] });
  vi.mocked(libraryAPI.saveReadingPosition).mockResolvedValue({
    volume: VOLUME,
    chunk_index: 0,
    updated_at: "2026-09-23T00:00:00Z",
    work_title: ITEM.work_title,
    series: SERIES,
    label: "001권",
  });
  vi.mocked(missionsAPI.summary).mockResolvedValue({
    streak_days: 0,
    today: { read: false, pray: false, study: false },
  } as never);
});

describe("서고 저작물 계층", () => {
  it("저작물 카드는 권 수·등급과 함께 권 목록으로 간다", async () => {
    show(LibraryPage());
    const card = await screen.findByRole("article", { name: "문선명선생 말씀선집" });
    expect(within(card).getByRole("link", { name: "문선명선생 말씀선집 원문 읽기" })).toHaveAttribute(
      "href",
      seriesHref(SERIES),
    );
    expect(within(card).getByText("2/615권 공개")).toBeInTheDocument();
  });
  it("허용된 권이 하나뿐이면 권 목록을 건너뛰고 원문으로 간다", async () => {
    vi.mocked(libraryAPI.list).mockResolvedValue({
      items: [ITEM],
      works: [{ ...WORK, volume_count: 1, allowed_count: 1 }],
    });
    show(LibraryPage());
    const card = await screen.findByRole("article", { name: "문선명선생 말씀선집" });
    expect(within(card).getByRole("link", { name: "문선명선생 말씀선집 원문 읽기" })).toHaveAttribute(
      "href",
      wordsHref(VOLUME),
    );
    expect(within(card).getByText("1권")).toBeInTheDocument();
  });
  // 결정 15 — 요약 수는 요약 목록을 책(book_series)으로 세고, 0개면 없다고 말한다
  it("AI 요약이 없는 책은 '아직 없어요'를, 있는 책은 요약 수를 보인다", async () => {
    show(LibraryPage());
    const card = await screen.findByRole("article", { name: "문선명선생 말씀선집" });
    expect(await within(card).findByText("AI 요약은 아직 없어요")).toBeInTheDocument();
    cleanup();

    vi.mocked(summariesAPI.list).mockResolvedValueOnce([
      { id: "s1", title: "감사의 길", book_series: SERIES },
      { id: "s2", title: "다른 책", book_series: "other" },
    ] as never);
    show(LibraryPage());
    const next = await screen.findByRole("article", { name: "문선명선생 말씀선집" });
    expect(await within(next).findByRole("link", { name: "문선명선생 말씀선집 AI 요약 1개" })).toBeInTheDocument();
    expect(within(next).queryByText("AI 요약은 아직 없어요")).not.toBeInTheDocument();
  });
  // 결정 16 — 핀은 전체 메뉴와 같은 즐겨찾기 저작물이고, 누르면 즐겨찾기 필터에 바로 모인다
  it("책 핀을 누르면 즐겨찾기 필터에 그 책이 모인다", async () => {
    loggedIn();
    // 관리자 분류가 0개여도 로그인하면 전체·즐겨찾기 칩이 보인다
    vi.mocked(libraryAPI.list).mockResolvedValue({ items: [ITEM, OTHER], works: [WORK], categories: [] });
    show(LibraryPage());
    await screen.findByRole("article", { name: "문선명선생 말씀선집" });
    fireEvent.click(screen.getByRole("button", { name: /^즐겨찾기\s*0$/ }));
    expect(screen.getByText("아직 즐겨찾기한 책이 없어요.")).toBeInTheDocument();
    expect(screen.queryByRole("article", { name: "문선명선생 말씀선집" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^전체 책/ }));
    const pin = screen.getByRole("button", { name: "문선명선생 말씀선집 즐겨찾기" });
    expect(pin).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(pin);
    expect(pin).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(screen.getByRole("button", { name: /^즐겨찾기\s*1$/ }));
    expect(screen.getByRole("article", { name: "문선명선생 말씀선집" })).toBeInTheDocument();
    expect(screen.queryByText("아직 즐겨찾기한 책이 없어요.")).not.toBeInTheDocument();
  });
  // 결정 11차 — 책 핀은 로그인해야 켠다. 비로그인은 로그인 시트만 띄우고, 즐겨찾기 칩도 숨긴다
  it("비로그인은 책 핀을 누르면 로그인 시트가 뜨고 저장하지 않으며, 즐겨찾기 칩이 없다", async () => {
    localStorage.setItem("hoondok:favorites", JSON.stringify({ menu: [], works: [{ series: SERIES, title: "옛" }] }));
    vi.mocked(libraryAPI.list).mockResolvedValue({
      items: [ITEM, OTHER],
      works: [WORK],
      categories: [{ id: "k1", name: "선집", series: [SERIES] }],
    });
    show(LibraryPage());
    await screen.findByRole("article", { name: "문선명선생 말씀선집" });
    expect(screen.queryByRole("button", { name: /^즐겨찾기\s*\d+$/ })).not.toBeInTheDocument();
    const pin = screen.getByRole("button", { name: "문선명선생 말씀선집 즐겨찾기" });
    // 기기에 남은 옛 핀은 비로그인에게 켜진 것으로 보이지 않는다
    expect(pin).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(pin);
    expect(await screen.findByRole("dialog", { name: "즐겨찾기에 담을까요?" })).toBeInTheDocument();
    expect(pin).toHaveAttribute("aria-pressed", "false");
    expect(JSON.parse(localStorage.getItem("hoondok:favorites") ?? "{}").works).toEqual([
      { series: SERIES, title: "옛" },
    ]);
  });
  it("저작물로 묶이지 않은 원장은 지금까지처럼 권 목록을 보인다", async () => {
    vi.mocked(libraryAPI.list).mockResolvedValue({ items: [{ ...ITEM, book_series: null }], works: [] });
    show(LibraryPage());
    expect(await screen.findByRole("link", { name: /말씀선집 001권/ })).toHaveAttribute("href", wordsHref(VOLUME));
  });
});

// 관리자 서고 분류 — 공개 분류만 서버 순서대로 칩이 되고, 어느 분류에도 없는 책은 맨 끝 "기타"로 묶인다
describe("서고 분류 칩", () => {
  const shelfWork = (series: string, title: string) => ({ ...WORK, series, title });
  const WORKS = [WORK, shelfWork("a", "참부모경"), shelfWork("b", "천성경"), shelfWork("c", "평화경")];
  const CATEGORIES = [
    { id: "k2", name: "경전", series: ["b", "a"] },
    { id: "k1", name: "선집", series: [SERIES] },
    { id: "k3", name: "빈 분류", series: ["gone"] },
  ];
  const shelfTitles = () =>
    within(document.querySelector(".lib-books") as HTMLElement)
      .getAllByRole("article")
      .map((card) => card.getAttribute("aria-label"));
  const chipNames = () =>
    within(screen.getByRole("group", { name: "책 필터" }))
      .getAllByRole("button")
      .map((chip) => chip.textContent?.replace(/\s+/g, " ").trim());

  it("분류 순서·분류 안 순서를 따르고, 책이 없는 분류는 빼며, 미지정은 기타로 맨 끝에 둔다", () => {
    const groups = shelfCategories(WORKS, CATEGORIES);
    expect(groups.map((group) => group.name)).toEqual(["경전", "선집", "기타"]);
    expect(groups[0].works.map((work) => work.title)).toEqual(["천성경", "참부모경"]);
    expect(groups[2]).toMatchObject({ key: "etc", works: [{ title: "평화경" }] });
    // 모든 책이 분류에 들면 기타를 만들지 않는다
    expect(shelfCategories(WORKS.slice(0, 3), CATEGORIES).map((group) => group.name)).toEqual(["경전", "선집"]);
  });

  it("분류가 없거나 책이 든 분류가 없으면 칩을 만들지 않는다", () => {
    expect(shelfCategories(WORKS, undefined)).toEqual([]);
    expect(shelfCategories(WORKS, [])).toEqual([]);
    expect(shelfCategories(WORKS, [{ id: "k3", name: "빈 분류", series: ["gone"] }])).toEqual([]);
  });

  it("비로그인은 분류가 0개면 탭 줄 없이 제목만 보인다", async () => {
    vi.mocked(libraryAPI.list).mockResolvedValue({ items: [ITEM], works: WORKS, categories: [] });
    show(LibraryPage());
    await screen.findByRole("article", { name: "평화경" });
    expect(screen.queryByRole("group", { name: "책 필터" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /책\s*4/ })).not.toHaveClass("sr-only");
    expect(shelfTitles()).toEqual(["문선명선생 말씀선집", "참부모경", "천성경", "평화경"]);
  });

  it("분류 칩을 누르면 그 분류의 책만 분류 순서대로 보이고, 기타에는 미지정 책이 모인다", async () => {
    loggedIn();
    vi.mocked(libraryAPI.list).mockResolvedValue({ items: [ITEM], works: WORKS, categories: CATEGORIES });
    show(LibraryPage());
    await screen.findByRole("article", { name: "평화경" });
    expect(chipNames()).toEqual(["전체 책 4", "즐겨찾기 0", "경전", "선집", "기타"]);
    expect(shelfTitles()).toEqual(["문선명선생 말씀선집", "참부모경", "천성경", "평화경"]);

    const chip = screen.getByRole("button", { name: "경전" });
    fireEvent.click(chip);
    expect(chip).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /^전체 책/ })).toHaveAttribute("aria-pressed", "false");
    expect(shelfTitles()).toEqual(["천성경", "참부모경"]);
    expect(screen.getByRole("heading", { name: /책\s*2/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "기타" }));
    expect(shelfTitles()).toEqual(["평화경"]);

    fireEvent.click(screen.getByRole("button", { name: /^전체 책/ }));
    expect(shelfTitles()).toHaveLength(4);
  });

  it("서고를 불러오는 중이거나 실패하면 분류 칩을 그리지 않는다", async () => {
    vi.mocked(libraryAPI.list).mockRejectedValue(new ApiError(500, { message: "x" }));
    show(LibraryPage());
    // 불러오는 중
    expect(screen.getByText("서고를 불러오고 있어요")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "책 필터" })).not.toBeInTheDocument();
    expect(await screen.findByText("서고를 불러오지 못했어요")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "책 필터" })).not.toBeInTheDocument();
  });

  it("불러온 서고가 있는 채 다시 읽기가 실패해도 오류 안내 위에 분류 칩을 남기지 않는다", async () => {
    vi.mocked(libraryAPI.list).mockResolvedValueOnce({ items: [ITEM], works: WORKS, categories: CATEGORIES });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}>{LibraryPage()}</QueryClientProvider>);
    await screen.findByRole("group", { name: "책 필터" });
    // React Query 는 다시 읽기가 실패해도 옛 data 를 남긴 채 오류 상태가 된다
    vi.mocked(libraryAPI.list).mockRejectedValue(new ApiError(500, { message: "x" }));
    await act(() => client.refetchQueries({ queryKey: LIBRARY_KEY }));
    expect(await screen.findByText("서고를 불러오지 못했어요")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "책 필터" })).not.toBeInTheDocument();
  });
});

describe("권 목록 화면", () => {
  it("권마다 단락 수·장 수를 보이고 원문으로 간다", async () => {
    vi.mocked(libraryAPI.series).mockResolvedValue({
      series: SERIES,
      title: "문선명선생 말씀선집",
      authority_grade: "O1",
      volumes: [
        { volume: VOLUME, label: "001권", total_chunks: 25, section_count: 2, scope_full_text: true },
        { volume: OTHER.volume, label: "002권", total_chunks: null, section_count: 0, scope_full_text: true },
      ],
    });
    show(await SeriesPage({ params: Promise.resolve({ series: SERIES }) }));
    const first = await screen.findByRole("link", { name: /001권/ });
    expect(first).toHaveAttribute("href", wordsHref(VOLUME));
    expect(within(first).getByText("단락 25개 · 장 2개")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /002권/ })).toHaveAttribute("href", wordsHref(OTHER.volume));
  });
  it("원문이 허용되지 않은 권은 링크가 아니라 검색 안내를 보인다", async () => {
    vi.mocked(libraryAPI.series).mockResolvedValue({
      series: SERIES,
      title: "문선명선생 말씀선집",
      authority_grade: "O1",
      volumes: [
        { volume: VOLUME, label: "001권", total_chunks: 25, section_count: 2, scope_full_text: true },
        { volume: OTHER.volume, label: "002권", total_chunks: 30, section_count: 0, scope_full_text: false },
      ],
    });
    show(await SeriesPage({ params: Promise.resolve({ series: SERIES }) }));
    await screen.findByRole("link", { name: /001권/ });
    expect(screen.queryByRole("link", { name: /002권/ })).toBeNull();
    expect(screen.getByText("검색 인용만 허용 · 원문 공개 확인 중")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "말씀 검색하기" })).toHaveAttribute("href", "/search");
  });
  it("공개되지 않은 저작물은 404 를 그대로 알리고 서고로 돌려보낸다", async () => {
    vi.mocked(libraryAPI.series).mockRejectedValue(new ApiError(404, { message: "not found" }));
    show(await SeriesPage({ params: Promise.resolve({ series: "없는시리즈" }) }));
    expect(await screen.findByText("이 저작물은 아직 공개되지 않았어요")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "서고로 돌아가기" })).toHaveAttribute("href", "/library");
  });
});

describe("검색으로 들어온 원문", () => {
  it("도착 단락의 검색어에 임시 밑줄을 긋고, 검색어는 원문 API 로 보내지 않는다", async () => {
    await showWords({ chunk_id: "c1", q: "단락의" });
    const hit = await screen.findByText("단락의", { selector: "mark.sq-hit" });
    expect(hit.closest("p")).toHaveClass("verse--arrive");
    // 다른 단락에는 긋지 않는다
    expect(document.querySelectorAll("mark.sq-hit")).toHaveLength(1);
    expect(libraryAPI.words).toHaveBeenCalledWith(
      VOLUME,
      1,
      { chunkId: "c1", section: undefined },
      expect.any(AbortSignal),
    );
    expect(screen.getByText(/검색어에 밑줄을 그었어요/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "밑줄 지우기" }));
    expect(document.querySelectorAll("mark.sq-hit")).toHaveLength(0);
    expect(screen.getByText("인용한 말씀이 포함된 원문 구간이에요.")).toBeInTheDocument();
  });
  it("검색어가 본문에 없으면 뜻이 가까운 구간이라고 알린다", async () => {
    await showWords({ chunk_id: "c1", q: "탕감복귀" });
    expect(await screen.findByText("검색어가 그대로 나오지는 않지만 뜻이 가까운 구간이에요.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "밑줄 지우기" })).not.toBeInTheDocument();
  });
  it("검색 결과 링크는 검색어를 q 로 싣는다", () => {
    expect(wordsHref(VOLUME, "c1", "참 사랑")).toBe(
      `${wordsHref(VOLUME)}?chunk_id=c1&q=%EC%B0%B8%20%EC%82%AC%EB%9E%91`,
    );
  });
});

describe("원문 목차·단락", () => {
  it("장 목차를 편·장 단계로 보이고 현재 장을 표시한다", async () => {
    await showWords();
    const toc = await screen.findByRole("complementary", { name: "목차" });
    expect(within(toc).getByRole("link", { name: "제1편 감사의 길" })).toHaveAttribute(
      "href",
      `${wordsHref(VOLUME)}?section=1`,
    );
    // 칸 이름은 제목으로 시작하고 뒤에 어림 분량이 붙는다
    expect(within(toc).getByRole("link", { name: /^1장 이웃을 듣는 마음\s*약 \d+분$/ })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });
  it("장이 0건인 권은 단락 묶음 목록으로 폴백한다", async () => {
    vi.mocked(libraryAPI.sections).mockResolvedValue({ volume: VOLUME, sections: [] });
    vi.mocked(libraryAPI.words).mockResolvedValue({ ...WORDS, section: null });
    await showWords();
    const toc = await screen.findByRole("complementary", { name: "원문 구간" });
    // 구간은 5단락이라 20단락씩 묶어 보인다 — 링크는 그 묶음 첫 단락을 품는 구간이다
    expect(within(toc).getByRole("link", { name: "단락 1~20" })).toHaveAttribute("aria-current", "page");
    expect(within(toc).getByRole("link", { name: "단락 21~25" })).toHaveAttribute("href", `${wordsHref(VOLUME)}?at=20`);
  });
  it("section 쿼리는 원문 요청으로 전달된다", async () => {
    await showWords({ section: "2" });
    await screen.findByText("첫째 단락의 본문");
    expect(libraryAPI.words).toHaveBeenCalledWith(
      VOLUME,
      1,
      { chunkId: undefined, section: 2 },
      expect.any(AbortSignal),
    );
  });
  it("section 으로 들어오면 고른 장이 머리말·목차에 그대로 뜬다", async () => {
    // 서버가 요청한 장을 그대로 돌려준다(API-HD-016) — 페이지 첫 청크가 속한 앞 장이 아니다
    vi.mocked(libraryAPI.words).mockResolvedValue({
      ...WORDS,
      section: { position: 1, level: 1, title: "제1편 감사의 길" },
    });
    await showWords({ section: "1" });
    expect(await screen.findByText("제1편 감사의 길", { selector: ".masthead__nm" })).toBeInTheDocument();
    const toc = screen.getByRole("complementary", { name: "목차" });
    expect(within(toc).getByRole("link", { name: "제1편 감사의 길" })).toHaveAttribute("aria-current", "page");
  });
  it("목차로 장에 들어오면 이 장의 AI 요약 표지를 장 시작 단락 바로 위에 두고 그리로 내려 준다", async () => {
    // 장 시작이 페이지 중간이면 머리의 표지는 스크롤로 지나친다 — 독자가 멈추는 자리에 둔다
    vi.mocked(libraryAPI.sections).mockResolvedValue({
      volume: VOLUME,
      sections: [SECTIONS[0], { ...SECTIONS[1], start_chunk_index: 1 }],
    });
    vi.mocked(summariesAPI.list).mockResolvedValueOnce([
      {
        id: "s1",
        content_right_id: "book",
        work_title: ITEM.work_title,
        slug: "cheon-01-01-01",
        group_title: "제1편",
        position: 1,
        title: "하나님의 실존",
        lead: "핵심",
        section_position: 2,
      },
    ]);
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    await showWords({ section: "2" });
    const marks = await screen.findByRole("navigation", { name: "이 장의 AI 요약" });
    expect(screen.getAllByRole("navigation", { name: "이 장의 AI 요약" })).toHaveLength(1);
    const start = document.getElementById("verse-1");
    expect(start && marks.compareDocumentPosition(start) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.getElementById("verse-0")?.compareDocumentPosition(marks)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    await waitFor(() => expect(scrollIntoView.mock.contexts.at(-1)).toBe(document.getElementById("wd-sum-marks")));
    delete (Element.prototype as Partial<Element>).scrollIntoView;
  });
  it("chunk_id 로 들어오면 인용된 단락까지 내려 준다", async () => {
    // 검색 결과·북마크 링크(API-HD-016 chunk_id). 페이지 첫 단락이 아니라 가리킨 단락이 목표다
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    await showWords({ chunk_id: "c1" });
    await screen.findByText("둘째 단락의 본문");
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalledTimes(1));
    expect(scrollIntoView.mock.contexts[0]).toBe(document.getElementById("verse-1"));
    delete (Element.prototype as Partial<Element>).scrollIntoView;
  });
  it("단락 번호(1부터)와 장 제목·구간 번호를 보인다", async () => {
    await showWords();
    expect(await screen.findByText("1장 이웃을 듣는 마음", { selector: ".masthead__nm" })).toBeInTheDocument();
    // 칸 안 위치와 어림 분량
    expect(screen.getByText(/^1 \/ 2 구간 · 약 \d+분$/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "단락 2 표시하기" })).toBeInTheDocument();
    // 장이 날짜·장소를 가지면 실제 값을 쓴다
    expect(screen.getByText("1956년 4월 8일")).toBeInTheDocument();
    expect(screen.getByText("전 본부교회")).toBeInTheDocument();
    expect(screen.queryByText("날짜 확인되지 않음")).toBeNull();
  });
  it("장 위에 그 장을 품는 편 제목을 작게 보인다", async () => {
    await showWords();
    expect(await screen.findByText("제1편 감사의 길", { selector: ".masthead__up" })).toBeInTheDocument();
  });
  it("3단계 칸(절)이면 머리글 위에 편 › 장 경로를 보이고 목차에서 절을 들여 쓴다", async () => {
    const sub = {
      position: 9,
      level: 3,
      title: "1절 듣는 자리",
      start_chunk_index: 0,
      end_chunk_index: 4,
      spoken_on: null,
      place: null,
    };
    vi.mocked(libraryAPI.sections).mockResolvedValue({
      volume: VOLUME,
      sections: [SECTIONS[0], SECTIONS[1], sub, ...SECTIONS.slice(2)].map((item, index) => ({
        ...item,
        position: index + 1,
      })),
    });
    vi.mocked(libraryAPI.words).mockResolvedValue({ ...WORDS, section: { position: 3, level: 3, title: sub.title } });
    await showWords();
    expect(
      await screen.findByText("제1편 감사의 길 › 1장 이웃을 듣는 마음", { selector: ".masthead__up" }),
    ).toBeInTheDocument();
    const toc = await screen.findByRole("complementary", { name: "목차" });
    expect(within(toc).getByRole("link", { name: /1절 듣는 자리/ })).toHaveAttribute("data-level", "3");
  });
  it("칸 경계 구간은 서버가 정한 범위만 보이고 다음 칸 꼬리는 번호 없이 잇는다", async () => {
    // view_start: 앞 칸 꼬리·"back" 을 감추고 제목 줄부터. view_end: 다음 칸 첫 청크의 제목 줄 앞까지만.
    vi.mocked(libraryAPI.words).mockResolvedValue({
      ...WORDS,
      chunks: [
        {
          chunk_id: "c0",
          chunk_index: 0,
          text: "",
          display_text: "앞 칸 꼬리 문장\n\nback\n\n제1장 감사의 길\n\n첫째 단락의 본문",
          view_start: "앞 칸 꼬리 문장\n\nback\n\n".length,
        },
        {
          chunk_id: "c1",
          chunk_index: 1,
          text: "",
          display_text: "이 칸 마지막 문장\n\n제2장 다음 칸\n\n다음 칸 본문",
          view_start: 0,
          view_end: "이 칸 마지막 문장\n\n".length,
        },
      ],
    });
    await showWords();
    const article = await screen.findByRole("article", { name: "원문 본문" });
    expect(within(article).getByText("제1장 감사의 길")).toHaveClass("verse__para--h");
    expect(within(article).getByText("이 칸 마지막 문장")).toBeInTheDocument();
    for (const hidden of ["앞 칸 꼬리 문장", "back", "제2장 다음 칸", "다음 칸 본문"]) {
      expect(within(article).queryByText(hidden)).toBeNull();
    }
    // 꼬리 조각은 번호 단추가 없다 — 단락 수(듣기)는 1이다
    expect(screen.getByRole("button", { name: "단락 1 표시하기" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "단락 2 표시하기" })).toBeNull();
  });
  it("서버가 고른 책 안 차례 문단(hidden_starts)은 감추고, 다 감춰진 청크는 그리지 않는다", async () => {
    const toc = "| 차 례 |\n\n제1장 만물 창조와 그 의미 599\n\n1절 만물에서 배운다 599";
    vi.mocked(libraryAPI.words).mockResolvedValue({
      ...WORDS,
      chunks: [
        {
          chunk_id: "c0",
          chunk_index: 0,
          text: "",
          display_text: `${toc}\n\n1절 만물에서 배운다\n\n첫째 단락의 본문`,
          hidden_starts: [0, "| 차 례 |\n\n".length, "| 차 례 |\n\n제1장 만물 창조와 그 의미 599\n\n".length],
        },
        { chunk_id: "c1", chunk_index: 1, text: "", display_text: "2절 차례 줄 604", hidden_starts: [0] },
        { chunk_id: "c2", chunk_index: 2, text: "", display_text: "둘째 단락의 본문" },
      ],
    });
    await showWords();
    const article = await screen.findByRole("article", { name: "원문 본문" });
    expect(within(article).getByText("1절 만물에서 배운다")).toBeInTheDocument();
    for (const hidden of ["| 차 례 |", "제1장 만물 창조와 그 의미 599", "1절 만물에서 배운다 599", "2절 차례 줄 604"]) {
      expect(within(article).queryByText(hidden)).toBeNull();
    }
    expect(document.getElementById("verse-1")).toBeNull();
    expect(within(article).getByText("둘째 단락의 본문")).toBeInTheDocument();
  });
  it("불러오는 동안 머리글·단락 자리를 보이고 문구는 상태 영역에 남긴다", async () => {
    vi.mocked(libraryAPI.words).mockReturnValue(new Promise(() => {}));
    const view = await showWords();
    const status = await screen.findByRole("status");
    expect(status).toHaveAttribute("aria-busy", "true");
    expect(status).toHaveTextContent("원문을 불러오고 있어요");
    expect(view.container.querySelectorAll(".wd-skel--verse")).toHaveLength(4);
    expect(view.container.querySelector(".wd-skel--head")).not.toBeNull();
  });
  it("머리글에 파일 이름·결측 문구를 보이지 않는다", async () => {
    vi.mocked(libraryAPI.sections).mockResolvedValue({ volume: VOLUME, sections: [] });
    vi.mocked(libraryAPI.words).mockResolvedValue({ ...WORDS, section: null });
    const view = await showWords();
    await screen.findByText("첫째 단락의 본문");
    const source = view.container.querySelector(".lede-src");
    expect(source).not.toBeNull();
    expect(source).not.toHaveTextContent(VOLUME);
    expect(source).not.toHaveTextContent("확인되지 않음");
    // 권위 배지는 그대로 남는다
    expect(source?.children.length).toBe(1);
  });
  it("구절 형광펜은 고른 글자만 칠한다", async () => {
    loggedIn();
    serverHighlights = [highlight({ note: "기억할 문장" })];
    const view = await showWords();
    await waitFor(() => expect(view.container.querySelector("mark.hl-2")).toHaveTextContent(/^단락의$/));
    expect(view.container.querySelectorAll("mark")).toHaveLength(1);
    expect(view.container.querySelector("#verse-0 .verse__para")).toHaveTextContent("첫째 단락의 본문");
    // 노트가 있는 형광펜 끝에 노트 표지 — 글자가 아니라 선택에서 빠진다
    expect(screen.getByRole("button", { name: "노트 보기" })).toHaveAttribute("data-hl-ui");
    expect(libraryAPI.highlights).toHaveBeenCalledWith({ volume: VOLUME });
  });
});

/** 번호 버튼으로 단락 시트를 연다. 리더 바에도 같은 이름의 버튼이 있어 조회는 시트 안으로 좁힌다. */
async function openSheet(verseNo: number) {
  fireEvent.click(await screen.findByRole("button", { name: `단락 ${verseNo} 표시하기` }));
  return within(await screen.findByRole("dialog"));
}

describe("단락 시트", () => {
  it("단락 전체 칠하기: 색을 고르면 단락 전체를 만들고, 다른 색은 바꾸고, 지금 색은 지운 뒤 되돌릴 수 있다", async () => {
    loggedIn();
    await showWords();
    const sheet = await openSheet(1);
    fireEvent.click(sheet.getByRole("button", { name: "초록 형광펜" }));
    await waitFor(() =>
      expect(libraryAPI.createHighlight).toHaveBeenCalledWith({
        volume: VOLUME,
        chunk_id: "c0",
        start_chunk_index: 0,
        start_offset: 0,
        end_chunk_index: 0,
        end_offset: 9,
        quote: "첫째 단락의 본문",
        color: 2,
      }),
    );
    await waitFor(() =>
      expect(sheet.getByRole("button", { name: "초록 형광펜" })).toHaveAttribute("aria-pressed", "true"),
    );
    await waitFor(() => expect(document.querySelector("#verse-0 mark.hl-2")).toHaveTextContent("첫째 단락의 본문"));

    fireEvent.click(sheet.getByRole("button", { name: "분홍 형광펜" }));
    await waitFor(() => expect(libraryAPI.updateHighlight).toHaveBeenCalledWith("new-1", { color: 3 }));
    await waitFor(() =>
      expect(sheet.getByRole("button", { name: "분홍 형광펜" })).toHaveAttribute("aria-pressed", "true"),
    );

    // 지금 색을 다시 누르면 지운다 — 조용히 지우지 않고 시트 안 알림으로 되돌릴 기회를 준다
    fireEvent.click(sheet.getByRole("button", { name: "분홍 형광펜" }));
    await waitFor(() => expect(libraryAPI.deleteHighlight).toHaveBeenCalledWith("new-1"));
    expect(await sheet.findByText("형광펜을 지웠어요")).toBeInTheDocument();
    fireEvent.click(sheet.getByRole("button", { name: "되돌리기" }));
    await waitFor(() => expect(libraryAPI.createHighlight).toHaveBeenCalledTimes(2));
    expect(vi.mocked(libraryAPI.createHighlight).mock.calls[1][0]).toMatchObject({ color: 3, end_offset: 9 });
  });
  it("부분 구절 형광펜은 단락 전체 칠하기에 눌린 색으로 보이지 않는다", async () => {
    loggedIn();
    serverHighlights = [highlight()];
    await showWords();
    await waitFor(() => expect(document.querySelector("mark.hl-2")).not.toBeNull());
    const sheet = await openSheet(1);
    for (const name of ["노랑 형광펜", "초록 형광펜", "분홍 형광펜"])
      expect(sheet.getByRole("button", { name })).toHaveAttribute("aria-pressed", "false");
  });
  it("시트에는 북마크도 노트 입력도 없다 — 모아 두기는 형광펜·메모가 맡는다", async () => {
    loggedIn();
    await showWords();
    const sheet = await openSheet(1);
    expect(sheet.queryByRole("button", { name: /북마크/ })).toBeNull();
    expect(sheet.queryByRole("textbox")).toBeNull();
    expect(sheet.getByText(/원하는 구절만 칠하려면 본문 글자를 길게 누르세요/)).toBeInTheDocument();
  });
  it("본문 글자를 눌러도 단락 시트가 열리지 않는다 — 글자 선택과 다투지 않게 번호로만 연다", async () => {
    await showWords();
    fireEvent.click(await screen.findByText("둘째 단락의 본문"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("본문은 서버 표시 텍스트를 문단으로 나눠 그리고 문단을 넘는 형광펜은 문단마다 감싼다", async () => {
    loggedIn();
    vi.mocked(libraryAPI.words).mockResolvedValue({
      ...WORDS,
      chunks: [{ chunk_id: "c0", chunk_index: 0, text: "원본\n줄바꿈", display_text: "첫 문단\n\n둘째 문단" }],
    });
    serverHighlights = [highlight({ start_offset: 2, end_offset: 8, quote: "문단\n\n둘째" })];
    const view = await showWords();
    await waitFor(() => expect(view.container.querySelectorAll("mark.hl-2")).toHaveLength(2));
    expect([...view.container.querySelectorAll("mark.hl-2")].map((node) => node.textContent)).toEqual(["문단", "둘째"]);
    const paragraphs = [...view.container.querySelectorAll(".verse__para")];
    expect(paragraphs.map((node) => node.textContent)).toEqual(["첫 문단", "둘째 문단"]);
    expect(paragraphs.map((node) => node.getAttribute("data-start"))).toEqual(["0", "6"]);
    expect(screen.queryByText(/원본/)).toBeNull();
  });
  it("비로그인은 안내만 보이고 어떤 기록도 보내지 않는다", async () => {
    await showWords();
    const sheet = await openSheet(1);
    expect(sheet.getByText("로그인하면 기록이 남아요")).toBeInTheDocument();
    expect(sheet.queryByRole("button", { name: "노랑 형광펜" })).toBeNull();
    expect(libraryAPI.highlights).not.toHaveBeenCalled();
  });
});

/** 본문 글자를 고른 것처럼 선택을 만들고 손을 뗀다. 고른 구절 도구가 뜰 때까지 기다린다. */
async function selectText(paragraphText: string, from: number, to: number) {
  const paragraph = await screen.findByText(paragraphText, { selector: ".verse__para" });
  const node = paragraph.firstChild as Text;
  const range = document.createRange();
  range.setStart(node, from);
  range.setEnd(node, to);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  fireEvent.mouseUp(document);
  return within(await screen.findByRole("toolbar", { name: "고른 구절" }));
}

describe("구절 형광펜", () => {
  it("글자를 고르고 색을 누르면 그 구절만 칠한다(청크 오프셋·인용)", async () => {
    loggedIn();
    setPrefsUser(USER.id);
    const view = await showWords();
    await waitFor(() => expect(libraryAPI.highlights).toHaveBeenCalled());
    const toolbar = await selectText("첫째 단락의 본문", 3, 6);
    fireEvent.click(toolbar.getByRole("button", { name: "초록 형광펜" }));
    await waitFor(() =>
      expect(libraryAPI.createHighlight).toHaveBeenCalledWith({
        volume: VOLUME,
        chunk_id: "c0",
        start_chunk_index: 0,
        start_offset: 3,
        end_chunk_index: 0,
        end_offset: 6,
        quote: "단락의",
        color: 2,
      }),
    );
    await waitFor(() => expect(view.container.querySelector("mark.hl-2")).toHaveTextContent(/^단락의$/));
    // 칠하고 나면 선택과 도구가 사라진다
    expect(screen.queryByRole("toolbar", { name: "고른 구절" })).toBeNull();
    expect(window.getSelection()?.isCollapsed).toBe(true);
    // 다음 새 구절의 기본색이 된다 — 로그인이면 계정 설정이고 기기 원본 키에는 쓰지 않는다
    expect(readAccountPrefs()?.highlightColor).toBe(2);
    expect(localStorage.getItem("hoondok:hl-color")).toBeNull();
  });
  it("낭독이 읽지 않는 흐린 글자를 걸쳐 골라도 위치와 인용이 그대로다", async () => {
    loggedIn();
    const text = "참사랑의 근원입니다.(12-34, 1959.1.2) 다음 말씀";
    const start = text.indexOf("(");
    const end = text.indexOf(")") + 1;
    vi.mocked(libraryAPI.words).mockResolvedValue({
      ...WORDS,
      chunks: [
        { chunk_id: "c0", chunk_index: 0, text: "", display_text: text, skip_ranges: [{ start, end }] },
        ...WORDS.chunks.slice(1),
      ],
    });
    const view = await showWords();
    await waitFor(() => expect(libraryAPI.highlights).toHaveBeenCalled());
    const paragraph = await screen.findByText(
      (_, element) => element?.className === "verse__para" && element.textContent === text,
    );
    const range = document.createRange();
    range.setStart(paragraph.firstChild as Text, 5);
    range.setEnd(paragraph.lastChild as Text, 3);
    window.getSelection()?.addRange(range);
    fireEvent.mouseUp(document);
    const toolbar = within(await screen.findByRole("toolbar", { name: "고른 구절" }));
    fireEvent.click(toolbar.getByRole("button", { name: "초록 형광펜" }));
    await waitFor(() =>
      expect(libraryAPI.createHighlight).toHaveBeenCalledWith(
        expect.objectContaining({ start_offset: 5, end_offset: end + 3, quote: text.slice(5, end + 3) }),
      ),
    );
    await waitFor(() => expect(view.container.querySelector("mark.hl-2 .verse__skip")).toHaveTextContent("(12-34"));
    expect(paragraph.textContent).toBe(text);
  });
  it("손가락으로 메뉴 밖을 누르는 동안 메뉴를 지웠다 다시 그리지 않고, 브라우저가 선택을 풀면 닫는다", async () => {
    await showWords();
    await selectText("첫째 단락의 본문", 3, 6);
    const menu = screen.getByRole("toolbar", { name: "고른 구절" });
    // 중간에 다시 그리면 iPhone 이 누르기를 취소해 선택이 풀리지 않는다
    fireEvent.pointerDown(document.body, { pointerType: "touch" });
    expect(screen.getByRole("toolbar", { name: "고른 구절" })).toBe(menu);
    fireEvent.touchEnd(document.body);
    window.getSelection()?.removeAllRanges();
    fireEvent(document, new Event("selectionchange"));
    await waitFor(() => expect(screen.queryByRole("toolbar", { name: "고른 구절" })).toBeNull());
  });
  it("저장에 실패하면 칠을 되돌리고 알린다", async () => {
    loggedIn();
    vi.mocked(libraryAPI.createHighlight).mockRejectedValue(new ApiError(422, { message: "invalid" }));
    const view = await showWords();
    await waitFor(() => expect(libraryAPI.highlights).toHaveBeenCalled());
    const toolbar = await selectText("첫째 단락의 본문", 3, 6);
    fireEvent.click(toolbar.getByRole("button", { name: "노랑 형광펜" }));
    expect(await screen.findByText(/기록을 저장하지 못했어요/)).toBeInTheDocument();
    expect(view.container.querySelector("mark.hl")).toBeNull();
  });
  it("칠한 구절 메뉴는 지금 색을 보이고, 노트가 있으면 함께 지울지 묻고 되돌리기는 노트까지 되살린다", async () => {
    loggedIn();
    serverHighlights = [highlight({ note: "기억할 문장" })];
    const view = await showWords();
    await waitFor(() => expect(view.container.querySelector("mark.hl-2")).not.toBeNull());
    fireEvent.click(view.container.querySelector("mark.hl-2") as HTMLElement);
    const popover = within(await screen.findByRole("toolbar", { name: "칠한 구절" }));
    expect(popover.getByText("초록")).toBeInTheDocument();
    expect(popover.getByRole("button", { name: "초록 형광펜" })).toHaveAttribute("aria-pressed", "true");
    expect(popover.getByRole("button", { name: "노트 보기·고치기" })).toBeInTheDocument();
    // 보내기(구절 사진)는 아직 잇지 않아 칸이 없다
    expect(popover.queryByRole("button", { name: "보내기" })).toBeNull();
    // 지금 색을 다시 눌러도 지우지 않는다(예전 P0: 같은 색 재탭이 노트까지 조용히 지웠다)
    fireEvent.click(popover.getByRole("button", { name: "초록 형광펜" }));
    expect(libraryAPI.deleteHighlight).not.toHaveBeenCalled();

    // 노트가 있으면 먼저 묻는다 — 취소하면 아무것도 지우지 않는다
    fireEvent.click(view.container.querySelector("mark.hl-2") as HTMLElement);
    fireEvent.click(
      within(await screen.findByRole("toolbar", { name: "칠한 구절" })).getByRole("button", { name: "삭제" }),
    );
    let confirm = within(await screen.findByRole("dialog", { name: "노트도 함께 지울까요?" }));
    fireEvent.click(confirm.getByRole("button", { name: "취소" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(libraryAPI.deleteHighlight).not.toHaveBeenCalled();

    fireEvent.click(view.container.querySelector("mark.hl-2") as HTMLElement);
    fireEvent.click(
      within(await screen.findByRole("toolbar", { name: "칠한 구절" })).getByRole("button", { name: "삭제" }),
    );
    confirm = within(await screen.findByRole("dialog", { name: "노트도 함께 지울까요?" }));
    fireEvent.click(confirm.getByRole("button", { name: "함께 지우기" }));
    await waitFor(() => expect(libraryAPI.deleteHighlight).toHaveBeenCalledWith("h1"));
    await waitFor(() => expect(view.container.querySelector("mark.hl")).toBeNull());
    expect(await screen.findByText("형광펜과 노트를 지웠어요")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "되돌리기" }));
    await waitFor(() =>
      expect(libraryAPI.createHighlight).toHaveBeenCalledWith({
        volume: VOLUME,
        chunk_id: "c0",
        start_chunk_index: 0,
        start_offset: 3,
        end_chunk_index: 0,
        end_offset: 6,
        quote: "단락의",
        color: 2,
        note: "기억할 문장",
      }),
    );
    await waitFor(() => expect(view.container.querySelector("mark.hl-2")).toHaveTextContent("단락의"));
  });
  /** 칠한 구절 메뉴에서 삭제를 누른다(노트가 없어 묻지 않는다). 누르는 순간부터 가짜 시계로 잰다. */
  async function eraseWithFakeClock() {
    loggedIn();
    serverHighlights = [highlight()];
    const view = await showWords();
    await waitFor(() => expect(view.container.querySelector("mark.hl-2")).not.toBeNull());
    fireEvent.click(view.container.querySelector("mark.hl-2") as HTMLElement);
    const erase = within(await screen.findByRole("toolbar", { name: "칠한 구절" })).getByRole("button", {
      name: "삭제",
    });
    vi.useFakeTimers();
    onTestFinished(() => {
      vi.useRealTimers();
    });
    fireEvent.click(erase);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("형광펜을 지웠어요")).toBeInTheDocument();
    return view;
  }
  it("지운 뒤 5초 안에 되돌리면 형광펜이 돌아온다", async () => {
    const view = await eraseWithFakeClock();
    act(() => vi.advanceTimersByTime(4900));
    fireEvent.click(screen.getByRole("button", { name: "되돌리기" }));
    vi.useRealTimers();
    await waitFor(() =>
      expect(libraryAPI.createHighlight).toHaveBeenCalledWith(expect.objectContaining({ quote: "단락의", color: 2 })),
    );
    await waitFor(() => expect(view.container.querySelector("mark.hl-2")).toHaveTextContent("단락의"));
  });
  it("지우고 5초가 지나면 되돌리기가 사라진다", async () => {
    await eraseWithFakeClock();
    act(() => vi.advanceTimersByTime(4999));
    expect(screen.getByRole("button", { name: "되돌리기" })).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.queryByRole("button", { name: "되돌리기" })).toBeNull();
    expect(screen.queryByText("형광펜을 지웠어요")).toBeNull();
    vi.useRealTimers();
    await waitFor(() => expect(libraryAPI.deleteHighlight).toHaveBeenCalledWith("h1"));
    expect(libraryAPI.createHighlight).not.toHaveBeenCalled();
  });
  it("되돌리기에 초점이 있으면 5초가 지나도 남고, 초점이 나가면 사라진다", async () => {
    await eraseWithFakeClock();
    const undo = screen.getByRole("button", { name: "되돌리기" });
    act(() => undo.focus());
    act(() => vi.advanceTimersByTime(10000));
    expect(screen.getByRole("button", { name: "되돌리기" })).toHaveFocus();
    act(() => undo.blur());
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.queryByRole("button", { name: "되돌리기" })).toBeNull();
    expect(screen.queryByText("형광펜을 지웠어요")).toBeNull();
  });
  it("형광펜 도구에서 다른 색을 고르면 색만 바꾼다", async () => {
    loggedIn();
    serverHighlights = [highlight()];
    const view = await showWords();
    await waitFor(() => expect(view.container.querySelector("mark.hl-2")).not.toBeNull());
    fireEvent.click(view.container.querySelector("mark.hl-2") as HTMLElement);
    fireEvent.click(
      within(await screen.findByRole("toolbar", { name: "칠한 구절" })).getByRole("button", { name: "노랑 형광펜" }),
    );
    await waitFor(() => expect(libraryAPI.updateHighlight).toHaveBeenCalledWith("h1", { color: 1 }));
    await waitFor(() => expect(view.container.querySelector("mark.hl-1")).toHaveTextContent("단락의"));
  });
  it("새 구절에 노트를 남기면 저장을 누를 때 형광펜과 함께 만든다", async () => {
    loggedIn();
    await showWords();
    await waitFor(() => expect(libraryAPI.highlights).toHaveBeenCalled());
    const toolbar = await selectText("둘째 단락의 본문", 0, 2);
    fireEvent.click(toolbar.getByRole("button", { name: "노트" }));
    const sheet = within(await screen.findByRole("dialog", { name: "노트 남기기" }));
    expect(sheet.getByText("둘째")).toBeInTheDocument();
    expect(sheet.getByText("내 계정에 저장돼요")).toBeInTheDocument();
    // 아무것도 적지 않으면 저장하지 않는다 — 노트를 열었다고 형광펜이 생기지 않는다
    expect(sheet.getByRole("button", { name: "저장" })).toBeDisabled();
    expect(libraryAPI.createHighlight).not.toHaveBeenCalled();
    fireEvent.change(sheet.getByLabelText("노트"), { target: { value: " 오늘 붙들 말씀 " } });
    fireEvent.click(sheet.getByRole("button", { name: "저장" }));
    await waitFor(() =>
      expect(libraryAPI.createHighlight).toHaveBeenCalledWith({
        volume: VOLUME,
        chunk_id: "c1",
        start_chunk_index: 1,
        start_offset: 0,
        end_chunk_index: 1,
        end_offset: 2,
        quote: "둘째",
        color: 1,
        note: "오늘 붙들 말씀",
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await screen.findByText("노트를 내 계정에 저장했어요")).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "노트 보기" })).toBeInTheDocument();
  });
  it("노트 표지를 누르면 노트를 먼저 보이고, 고치기로 고치며 비워서 저장하면 노트만 지운다", async () => {
    loggedIn();
    serverHighlights = [highlight({ note: "기억할 문장" })];
    const view = await showWords();
    fireEvent.click(await screen.findByRole("button", { name: "노트 보기" }));
    const reading = within(await screen.findByRole("dialog", { name: "노트" }));
    expect(reading.getByText("기억할 문장")).toBeInTheDocument();
    expect(reading.getByText("내 계정에 저장돼요")).toBeInTheDocument();
    fireEvent.click(reading.getByRole("button", { name: "고치기" }));
    let sheet = within(await screen.findByRole("dialog", { name: "노트 고치기" }));
    expect(sheet.getByLabelText("노트")).toHaveValue("기억할 문장");
    fireEvent.change(sheet.getByLabelText("노트"), { target: { value: "고친 생각" } });
    fireEvent.click(sheet.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(libraryAPI.updateHighlight).toHaveBeenCalledWith("h1", { note: "고친 생각" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    fireEvent.click(await screen.findByRole("button", { name: "노트 보기" }));
    fireEvent.click(
      within(await screen.findByRole("dialog", { name: "노트" })).getByRole("button", { name: "고치기" }),
    );
    sheet = within(await screen.findByRole("dialog", { name: "노트 고치기" }));
    expect(sheet.getByLabelText("노트")).toHaveValue("고친 생각");
    fireEvent.change(sheet.getByLabelText("노트"), { target: { value: "  " } });
    expect(sheet.getByText("비워서 저장하면 노트만 지워지고 형광펜은 남아요.")).toBeInTheDocument();
    fireEvent.click(sheet.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(libraryAPI.updateHighlight).toHaveBeenLastCalledWith("h1", { note: null }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "노트 보기" })).toBeNull());
    expect(view.container.querySelector("mark.hl-2")).toHaveTextContent("단락의");
    expect(libraryAPI.deleteHighlight).not.toHaveBeenCalled();
  });
  it("노트 읽기에서 노트 삭제는 형광펜을 남기고, 되돌리면 같은 노트를 다시 붙인다", async () => {
    loggedIn();
    serverHighlights = [highlight({ note: "기억할 문장" })];
    const view = await showWords();
    fireEvent.click(await screen.findByRole("button", { name: "노트 보기" }));
    fireEvent.click(
      within(await screen.findByRole("dialog", { name: "노트" })).getByRole("button", { name: "노트 삭제" }),
    );
    await waitFor(() => expect(libraryAPI.updateHighlight).toHaveBeenCalledWith("h1", { note: null }));
    expect(await screen.findByText("노트를 지웠어요")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("button", { name: "노트 보기" })).toBeNull());
    expect(view.container.querySelector("mark.hl-2")).toHaveTextContent("단락의");
    fireEvent.click(screen.getByRole("button", { name: "되돌리기" }));
    await waitFor(() => expect(libraryAPI.updateHighlight).toHaveBeenLastCalledWith("h1", { note: "기억할 문장" }));
    expect(await screen.findByRole("button", { name: "노트 보기" })).toBeInTheDocument();
    expect(libraryAPI.deleteHighlight).not.toHaveBeenCalled();
  });
  it("노트 저장이 실패하면 시트를 닫지 않고 적은 글을 지킨다", async () => {
    loggedIn();
    serverHighlights = [highlight({ note: "기억할 문장" })];
    vi.mocked(libraryAPI.updateHighlight).mockRejectedValue(new ApiError(500, { message: "down" }));
    await showWords();
    fireEvent.click(await screen.findByRole("button", { name: "노트 보기" }));
    fireEvent.click(
      within(await screen.findByRole("dialog", { name: "노트" })).getByRole("button", { name: "고치기" }),
    );
    const sheet = within(await screen.findByRole("dialog", { name: "노트 고치기" }));
    fireEvent.change(sheet.getByLabelText("노트"), { target: { value: "지켜야 할 글" } });
    fireEvent.click(sheet.getByRole("button", { name: "저장" }));
    expect(await sheet.findByText(/기록을 저장하지 못했어요/)).toBeInTheDocument();
    expect(sheet.getByLabelText("노트")).toHaveValue("지켜야 할 글");
    expect(sheet.getByRole("button", { name: "저장" })).toBeEnabled();
  });
  it("연결이 끊긴 채 노트를 저장하면 바로 알리고 시트에 갇히지 않는다", async () => {
    loggedIn();
    serverHighlights = [highlight({ note: "기억할 문장" })];
    await showWords();
    fireEvent.click(await screen.findByRole("button", { name: "노트 보기" }));
    fireEvent.click(
      within(await screen.findByRole("dialog", { name: "노트" })).getByRole("button", { name: "고치기" }),
    );
    const sheet = within(await screen.findByRole("dialog", { name: "노트 고치기" }));
    fireEvent.change(sheet.getByLabelText("노트"), { target: { value: "지켜야 할 글" } });
    onTestFinished(() => onlineManager.setOnline(true));
    onlineManager.setOnline(false);
    fireEvent.click(sheet.getByRole("button", { name: "저장" }));
    expect(await sheet.findByText(/기록을 저장하지 못했어요/)).toBeInTheDocument();
    expect(sheet.getByLabelText("노트")).toHaveValue("지켜야 할 글");
    fireEvent.click(sheet.getByRole("button", { name: "닫기" }));
    fireEvent.click(await screen.findByRole("button", { name: "지우고 나가기" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // 지웠다고 고른 노트가 연결이 돌아온 뒤 저장되지 않는다
    await act(async () => onlineManager.setOnline(true));
    expect(libraryAPI.updateHighlight).not.toHaveBeenCalled();
  });
  it("비로그인은 색·메모를 누르면 로그인 안내를 보고 아무것도 보내지 않는다", async () => {
    await showWords();
    const toolbar = await selectText("첫째 단락의 본문", 0, 2);
    fireEvent.click(toolbar.getByRole("button", { name: "노랑 형광펜" }));
    const gate = within(await screen.findByRole("dialog", { name: "형광펜·노트" }));
    expect(gate.getByText("로그인하면 기록이 남아요")).toBeInTheDocument();
    expect(gate.getByRole("link", { name: "로그인하고 표시하기" }).getAttribute("href")).toContain("/onboarding");
    expect(libraryAPI.createHighlight).not.toHaveBeenCalled();
    expect(libraryAPI.highlights).not.toHaveBeenCalled();
  });
  it("복사는 로그인 없이 인용과 출처를 함께 담는다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    try {
      await showWords();
      const toolbar = await selectText("첫째 단락의 본문", 3, 9);
      fireEvent.click(toolbar.getByRole("button", { name: "복사" }));
      await waitFor(() => expect(writeText).toHaveBeenCalledWith("단락의 본문\n\n말씀선집 001권 · 단락 1"));
      expect(await screen.findByText("복사했어요")).toBeInTheDocument();
      writeText.mockRejectedValueOnce(new Error("denied"));
      fireEvent.click((await selectText("둘째 단락의 본문", 0, 2)).getByRole("button", { name: "복사" }));
      expect(await screen.findByText(/복사하지 못했어요/)).toBeInTheDocument();
    } finally {
      Reflect.deleteProperty(navigator, "clipboard");
    }
  });
  it("보내기는 로그인 없이 사진 카드로 보내기 시트를 열고, 미리보기는 글 없이 위치만 실은 원문 구절 이미지다", async () => {
    vi.stubEnv("NEXT_PUBLIC_HOONDOK_CARDS", "1");
    // jsdom 의 File 은 undici Response 의 Blob 을 못 받아 jsdom Blob 을 주는 응답으로 흉내 낸다
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () => ({ ok: true, status: 200, blob: async () => new Blob(["png"], { type: "image/png" }) }) as Response,
      ),
    );
    onTestFinished(() => {
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
    });
    await showWords();
    const toolbar = await selectText("첫째 단락의 본문", 3, 9);
    fireEvent.click(toolbar.getByRole("button", { name: "보내기" }));
    const sheet = within(await screen.findByRole("dialog", { name: "사진 카드로 보내기" }));
    const preview = sheet.getByRole("img", { name: /보낼 사진 카드: 단락의 본문/ });
    const src = new URL(preview.getAttribute("src") ?? "", "http://x");
    expect(src.pathname).toBe("/words-image");
    expect(Object.fromEntries(src.searchParams)).toMatchObject({ v: VOLUME, p: "1", s: "0:3", e: "0:9", f: "feed" });
    expect(sheet.getByRole("link", { name: "사진 저장" })).toHaveAttribute("download", "말씀-구절.png");
    expect(await sheet.findByRole("button", { name: /다른 앱으로 보내기/ })).toBeEnabled();
  });
  it("카드 공유가 꺼진 빌드에서는 구절 메뉴에 보내기가 없다", async () => {
    await showWords();
    const toolbar = await selectText("첫째 단락의 본문", 3, 9);
    expect(toolbar.queryByRole("button", { name: "보내기" })).toBeNull();
  });
  it("Esc 로 고른 구절 도구를 닫는다", async () => {
    await showWords();
    await selectText("첫째 단락의 본문", 0, 2);
    // 도구가 화면에 뜬 직후에는 Esc 를 듣는 effect 가 아직 안 붙었을 수 있다. 닫힐 때까지 다시 누른다.
    await waitFor(() => {
      fireEvent.keyDown(document, { key: "Escape" });
      expect(screen.queryByRole("toolbar", { name: "고른 구절" })).toBeNull();
    });
    expect(window.getSelection()?.isCollapsed).toBe(true);
  });
  it("형광펜이 하나도 없으면 첫 사용 안내를 보이고, 닫으면 이 기기에서 다시 보이지 않는다", async () => {
    const view = await showWords();
    const hint = await screen.findByText(/글자를 길게 누르면 원하는 구절에 형광펜과 노트를/);
    fireEvent.click(within(hint).getByRole("button", { name: "알겠어요" }));
    expect(screen.queryByText(/글자를 길게 누르면 원하는 구절에/)).toBeNull();
    expect(localStorage.getItem("hoondok:hl-hint-dismissed")).toBe("1");
    view.unmount();
    await showWords();
    await screen.findByText("첫째 단락의 본문");
    expect(screen.queryByText(/글자를 길게 누르면 원하는 구절에/)).toBeNull();
  });
  it("요약이 없는 장의 읽기 도구는 노트·목차 둘이고 노트는 시트로 연다", async () => {
    await showWords();
    await screen.findByText("첫째 단락의 본문");
    // 폰·태블릿 하단 독과 ≥1024px 본문 아래 도구줄이 같은 도구를 보인다. 북마크는 앱바 버튼이 맡는다
    const bars = screen.getAllByLabelText("읽기 도구");
    expect(bars).toHaveLength(2);
    for (const bar of bars)
      expect(
        within(bar)
          .getAllByRole("button")
          .map((button) => button.textContent),
      ).toEqual(["노트", "목차"]);
    const bar = bars[1];
    fireEvent.click(within(bar).getByRole("button", { name: "노트" }));
    expect(await screen.findByRole("dialog", { name: "노트" })).toBeInTheDocument();
  });
});

describe("북마크 (API-HD-155)", () => {
  /** Aa·북마크가 포털로 붙는 앱 셸의 앱바 줄 */
  function withAppbar() {
    const appbar = document.createElement("header");
    appbar.innerHTML = '<div class="appbar__in"></div>';
    document.body.append(appbar);
    onTestFinished(() => appbar.remove());
  }
  const findMark = () => screen.findByRole("button", { name: "이 구간 북마크" });

  it("누르면 지금 구간을 남기고, 다시 누르면 빼며, 되돌릴 수 있다", async () => {
    loggedIn();
    withAppbar();
    await showWords();
    const mark = await findMark();
    await waitFor(() => expect(mark).toBeEnabled());
    expect(mark).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(mark);
    expect(await screen.findByText("북마크했어요")).toBeInTheDocument();
    expect(vi.mocked(libraryAPI.addBookmark).mock.calls[0][0]).toMatchObject({
      volume: VOLUME,
      chunk_id: "c0",
      chunk_index: 0,
      excerpt: expect.stringContaining("첫째 단락의 본문"),
    });
    expect(mark).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "목록 보기" }));
    const notes = within(await screen.findByRole("dialog", { name: "노트" }));
    expect(notes.getByRole("heading", { name: /북마크 1개/ })).toBeInTheDocument();
    fireEvent.click(notes.getByRole("button", { name: "닫기" }));

    fireEvent.click(mark);
    expect(await screen.findByText("북마크를 뺐어요")).toBeInTheDocument();
    expect(libraryAPI.removeBookmark).toHaveBeenCalledWith("bm-c0");
    expect(mark).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(screen.getByRole("button", { name: "되돌리기" }));
    await waitFor(() => expect(mark).toHaveAttribute("aria-pressed", "true"));
  });
  it("구간 안 다른 단락에 남은 북마크도 켜진 것으로 보고, 다른 구간의 것은 보지 않는다", async () => {
    loggedIn();
    withAppbar();
    serverBookmarks = [bookmark(1), bookmark(40)];
    await showWords();
    const mark = await findMark();
    await waitFor(() => expect(mark).toHaveAttribute("aria-pressed", "true"));
    fireEvent.click(mark);
    await waitFor(() => expect(mark).toHaveAttribute("aria-pressed", "false"));
    expect(serverBookmarks.map((item) => item.chunk_index)).toEqual([40]);
  });
  it("저장하지 못하면 꺼진 상태로 돌아가고 알린다", async () => {
    loggedIn();
    withAppbar();
    vi.mocked(libraryAPI.addBookmark).mockRejectedValue(new ApiError(500, { message: "x" }));
    await showWords();
    const mark = await findMark();
    await waitFor(() => expect(mark).toBeEnabled());
    fireEvent.click(mark);
    expect(
      await screen.findByText("기록을 저장하지 못했어요. 연결을 확인하고 다시 시도해 주세요."),
    ).toBeInTheDocument();
    expect(mark).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByText("북마크했어요")).toBeNull();
  });
  it("비로그인이 누르면 로그인 안내를 띄우고 요청하지 않는다", async () => {
    withAppbar();
    await showWords();
    const mark = await findMark();
    await waitFor(() => expect(mark).toBeEnabled());
    fireEvent.click(mark);
    const sheet = within(await screen.findByRole("dialog", { name: "북마크" }));
    expect(sheet.getByRole("link", { name: "로그인하고 북마크하기" })).toHaveAttribute(
      "href",
      expect.stringContaining("/onboarding"),
    );
    expect(libraryAPI.bookmarks).not.toHaveBeenCalled();
    expect(libraryAPI.addBookmark).not.toHaveBeenCalled();
  });
  it("노트 시트에서 지금 구간의 북마크를 누르면 시트를 닫고 그 단락으로 내린다", async () => {
    loggedIn();
    serverBookmarks = [bookmark(1)];
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    try {
      await showWords();
      const sheet = within(await openNotes());
      const link = await sheet.findByRole("link", { name: /단락 2/ });
      scrollIntoView.mockClear();
      expect(fireEvent.click(link)).toBe(false); // 같은 구간이라 문서 이동을 막는다
      expect(screen.queryByRole("dialog", { name: "노트" })).toBeNull();
      await waitFor(() => expect(scrollIntoView.mock.contexts).toContain(document.getElementById("verse-1")));
    } finally {
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    }
  });
});

describe("노트 시트", () => {
  it("이 권의 형광펜을 본문 순서로 색 이름·단락·메모와 함께 모은다", async () => {
    loggedIn();
    serverHighlights = [
      highlight({
        id: "late",
        chunk_id: "c1",
        start_chunk_index: 1,
        end_chunk_index: 1,
        start_offset: 0,
        end_offset: 2,
        quote: "둘째",
        color: 3,
      }),
      highlight({ id: "early", note: "붙들 말씀", color: 1 }),
    ];
    await showWords();
    const items = await within(await openNotes()).findAllByRole("listitem");
    expect(items.map((item) => item.textContent)).toEqual(["노랑 · 단락 1단락의붙들 말씀", "분홍 · 단락 2둘째"]);
    expect(within(items[0]).getByRole("link")).toHaveAttribute("href", wordsHref(VOLUME, "c0"));
    // 기록이 있어도 형광펜을 칠하는 법은 늘 보인다
    expect(screen.getByText(/형광펜을 칠할 수 있어요/)).toBeInTheDocument();
    // 누르면 시트를 닫고 본문으로 돌아간다
    fireEvent.click(within(items[1]).getByRole("link"));
    expect(screen.queryByRole("dialog", { name: "노트" })).toBeNull();
  });
  it("비어 있으면 길게 눌러 고르는 법을 알린다", async () => {
    loggedIn();
    await showWords();
    await openNotes();
    expect(await screen.findByText("이 권에 남긴 기록이 아직 없어요")).toBeInTheDocument();
    expect(screen.getByText(/본문 글자를 길게 누르면/)).toBeInTheDocument();
  });
  it("비로그인은 로그인 안내를 보인다", async () => {
    await showWords();
    await openNotes();
    expect(screen.getByText("로그인하면 기록이 남아요")).toBeInTheDocument();
    expect(libraryAPI.highlights).not.toHaveBeenCalled();
  });
});

describe("넓은 PC 오른쪽 칸", () => {
  /** 넓은 화면(기본 1400px 이상) + 앱 셸 앱바 줄(Aa 가 포털로 붙는 곳) */
  function wideScreen(width = 1440) {
    const appbar = document.createElement("header");
    appbar.className = "appbar";
    appbar.innerHTML = '<div class="appbar__in"></div>';
    document.body.append(appbar);
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: (query: string) => ({
        matches: Number(/min-width: (\d+)px/.exec(query)?.[1] ?? Number.POSITIVE_INFINITY) <= width,
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }),
    });
    onTestFinished(() => {
      appbar.remove();
      Reflect.deleteProperty(window, "matchMedia");
    });
  }
  it("노트 시트 대신 오른쪽 칸 탭을 두고, Aa 와 노트 도구는 그 칸의 탭을 연다", async () => {
    wideScreen();
    await showWords();
    const side = await screen.findByRole("tablist", { name: "오른쪽 칸" });
    expect(within(side).getByRole("tab", { name: "노트" })).toHaveAttribute("aria-selected", "true");

    fireEvent.click(screen.getByRole("button", { name: "읽기 설정" }));
    expect(within(side).getByRole("tab", { name: "읽기 설정" })).toHaveAttribute("aria-selected", "true");
    // 시트는 열리지 않는다 — 설정 화면은 오른쪽 칸 하나뿐이다
    expect(screen.getAllByRole("radiogroup", { name: "정렬" })).toHaveLength(1);

    fireEvent.click(screen.getAllByRole("button", { name: "노트" })[0]);
    expect(within(side).getByRole("tab", { name: "노트" })).toHaveAttribute("aria-selected", "true");
    expect(document.querySelector(".wd-panel")?.querySelector(".verse")).not.toBeNull();
  });

  it("1224~1399px 은 목차 | 본문 두 칸이라 오른쪽 칸 없이 노트를 시트로 연다", async () => {
    wideScreen(1300);
    await showWords();
    await openNotes();
    expect(screen.queryByRole("tablist", { name: "오른쪽 칸" })).toBeNull();
  });
});

describe("AI 요약 전체 화면", () => {
  const LIST_ITEM = {
    id: "s1",
    content_right_id: "book",
    work_title: ITEM.work_title,
    slug: "cheon-01-01-01",
    group_title: "제1편",
    position: 1,
    title: "이웃을 듣는 마음",
    lead: "핵심",
    section_position: 2,
  };
  const DETAIL = {
    ...LIST_ITEM,
    volume: VOLUME,
    lead: "듣는 마음이 이웃을 살린다는 이야기예요.",
    key_points: ["요점 하나"],
    body: {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "먼저 들어야 해요 (말씀 5–7)" }] }],
    },
    body_version: 1,
    evidence: [{ claim: "듣는 마음이 먼저다", from: 5, to: 7, chunk_id: "c1", chunk_index: 1 }],
    reflection_questions: ["오늘 누구의 말을 끝까지 들었나요?"],
    source: { edition: "판", locator: "말씀 1–9", text: "", paragraph_from: 1, paragraph_to: 9, chunk_ids: [] },
    images: [{ kind: "concept" as const, asset_id: "a", alt: "듣는 마음 도해", caption: null, url: "/c.webp" }],
    assets: [],
    next_id: null,
  };
  /** 하단 독·본문 아래 도구줄 중 첫 줄(둘은 같은 도구를 보인다)에서 "AI 요약"을 누른다 */
  async function openSummaryScreen() {
    await waitFor(() => expect(screen.getAllByRole("button", { name: "AI 요약" })).toHaveLength(2));
    fireEvent.click(screen.getAllByRole("button", { name: "AI 요약" })[0]);
    return screen.findByRole("dialog", { name: "AI 요약" });
  }
  function expectNoSummaryEntry() {
    for (const bar of screen.getAllByLabelText("읽기 도구"))
      expect(
        within(bar)
          .getAllByRole("button")
          .map((button) => button.textContent),
      ).toEqual(["노트", "목차"]);
    expect(screen.queryByRole("button", { name: /오늘 말씀 읽/ })).toBeNull();
  }

  it("요약이 있는 장은 읽기 도구에 AI 요약을 끼운다", async () => {
    vi.mocked(summariesAPI.list).mockResolvedValue([LIST_ITEM]);
    await showWords();
    await waitFor(() => expect(screen.getAllByRole("button", { name: "AI 요약" })).toHaveLength(2));
    for (const bar of screen.getAllByLabelText("읽기 도구"))
      expect(
        within(bar)
          .getAllByRole("button")
          .map((button) => button.textContent),
      ).toEqual(["노트", "AI 요약", "목차"]);
    expect(screen.getByRole("button", { name: "오늘 말씀 읽었습니다" })).toBeInTheDocument();
  });
  it("AI 요약을 누르면 원문 위에 전체 화면으로 요약 글을 보이고, 뒤로 가면 원문 그대로다", async () => {
    vi.mocked(summariesAPI.list).mockResolvedValue([LIST_ITEM]);
    vi.mocked(summariesAPI.detail).mockResolvedValue(DETAIL as never);
    await showWords();
    const layer = within(await openSummaryScreen());
    expect(await layer.findByRole("heading", { name: "이웃을 듣는 마음", level: 2 })).toBeInTheDocument();
    expect(layer.getByText("듣는 마음이 이웃을 살린다는 이야기예요.")).toBeInTheDocument();
    expect(layer.getByRole("img", { name: "듣는 마음 도해" })).toBeInTheDocument();
    // 원문은 밑에 그대로 남아 있다(닫으면 읽던 자리)
    expect(screen.getByText("첫째 단락의 본문")).toBeInTheDocument();
    fireEvent.click(layer.getByRole("button", { name: "원문으로 돌아가기" }));
    expect(screen.queryByRole("dialog", { name: "AI 요약" })).toBeNull();
  });
  it("근거 원문 시트에서 원문 보기를 누르면 요약을 닫고 그 단락으로 내려 준다", async () => {
    vi.mocked(summariesAPI.list).mockResolvedValue([LIST_ITEM]);
    vi.mocked(summariesAPI.detail).mockResolvedValue(DETAIL as never);
    vi.mocked(summariesAPI.evidence).mockResolvedValue({ exact: true, paragraphs: ["근거 원문 단락"] });
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    try {
      await showWords();
      const layer = within(await openSummaryScreen());
      fireEvent.click(await layer.findByRole("button", { name: "말씀 5–7 근거 원문 보기" }));
      const sheet = await screen.findByRole("dialog", { name: "말씀 5–7" });
      expect(await within(sheet).findByText("근거 원문 단락")).toBeInTheDocument();
      expect(summariesAPI.evidence).toHaveBeenCalledWith("s1", 0, expect.anything());
      scrollIntoView.mockClear();
      fireEvent.click(within(sheet).getByRole("button", { name: /원문에서 앞뒤 읽기/ }));
      // 같은 구간의 단락이면 페이지를 옮기지 않는다 — 요약 화면이 닫히고 그 단락이 화면 가운데로 온다
      await waitFor(() => expect(scrollIntoView.mock.contexts).toContain(document.getElementById("verse-1")));
      const call = scrollIntoView.mock.contexts.indexOf(document.getElementById("verse-1"));
      expect(scrollIntoView.mock.calls[call][0]).toMatchObject({ block: "center" });
      expect(screen.queryByRole("dialog", { name: "AI 요약" })).toBeNull();
      expect(screen.queryByRole("dialog", { name: "말씀 5–7" })).toBeNull();
      expect(push).not.toHaveBeenCalled();
    } finally {
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    }
  });
  it("다른 구간의 근거 단락이면 그 단락이 있는 원문 구간으로 간다", async () => {
    vi.mocked(summariesAPI.list).mockResolvedValue([LIST_ITEM]);
    vi.mocked(summariesAPI.detail).mockResolvedValue({
      ...DETAIL,
      evidence: [{ claim: "듣는 마음이 먼저다", from: 5, to: 7, chunk_id: "c9", chunk_index: 9 }],
    } as never);
    vi.mocked(summariesAPI.evidence).mockResolvedValue({ exact: true, paragraphs: ["근거 원문 단락"] });
    await showWords();
    const layer = within(await openSummaryScreen());
    fireEvent.click(await layer.findByRole("button", { name: "말씀 5–7 근거 원문 보기" }));
    const sheet = await screen.findByRole("dialog", { name: "말씀 5–7" });
    await within(sheet).findByText("근거 원문 단락");
    fireEvent.click(within(sheet).getByRole("button", { name: /원문에서 앞뒤 읽기/ }));
    await waitFor(() => expect(push).toHaveBeenCalledWith(wordsHref(VOLUME, "c9")));
    expect(screen.queryByRole("dialog", { name: "AI 요약" })).toBeNull();
  });
  it("절 화면은 같은 제목의 절 요약을 본문 표지에 보이고, 표지를 누르면 전체 화면 요약이 열린다", async () => {
    const jeol = {
      position: 3,
      level: 3,
      title: "듣는 마음",
      start_chunk_index: 0,
      end_chunk_index: 9,
      spoken_on: null,
      place: null,
    };
    vi.mocked(libraryAPI.sections).mockResolvedValue({ volume: VOLUME, sections: [...SECTIONS, jeol] });
    vi.mocked(libraryAPI.words).mockResolvedValue({ ...WORDS, section: { position: 3, level: 3, title: "듣는 마음" } });
    vi.mocked(summariesAPI.list).mockResolvedValue([
      { ...LIST_ITEM, group_title: "제1편 · 1장 이웃을 듣는 마음 · 1절 듣는 마음", title: "듣는 마음" },
      { ...LIST_ITEM, id: "s2", group_title: "제1편 · 1장 이웃을 듣는 마음 · 2절 다른 절", title: "다른 절" },
    ]);
    vi.mocked(summariesAPI.detail).mockResolvedValue({ ...DETAIL, title: "듣는 마음" } as never);
    await showWords();
    const mark = await screen.findByRole("navigation", { name: "이 절의 AI 요약" });
    expect(within(mark).queryByText("다른 절")).toBeNull();
    fireEvent.click(within(mark).getByRole("button", { name: /듣는 마음/ }));
    const layer = within(await screen.findByRole("dialog", { name: "AI 요약" }));
    expect(await layer.findByRole("heading", { name: "듣는 마음", level: 2 })).toBeInTheDocument();
    expect(layer.getByText(/이 절의 AI 요약 · 약/)).toBeInTheDocument();
    expect(summariesAPI.detail).toHaveBeenCalledWith("s1", expect.anything());
  });
  it("장 화면은 요약이 여럿이면 목록을 먼저 보이고 누르면 같은 화면 안에서 연다", async () => {
    vi.mocked(summariesAPI.list).mockResolvedValue([
      LIST_ITEM,
      { ...LIST_ITEM, id: "s2", title: "둘째 요약", lead: "둘째 핵심" },
    ]);
    vi.mocked(summariesAPI.detail).mockResolvedValue({ ...DETAIL, id: "s2", title: "둘째 요약" } as never);
    await showWords();
    const layer = within(await openSummaryScreen());
    const list = await layer.findByRole("navigation", { name: "이 장의 AI 요약 2개" });
    expect(within(list).getByText("둘째 핵심")).toBeInTheDocument();
    fireEvent.click(within(list).getByRole("button", { name: /둘째 요약/ }));
    expect(await layer.findByRole("heading", { name: "둘째 요약", level: 2 })).toBeInTheDocument();
    fireEvent.click(layer.getByRole("button", { name: "요약 목록" }));
    expect(await layer.findByRole("navigation", { name: "이 장의 AI 요약 2개" })).toBeInTheDocument();
  });
  it("요약이 없는 장은 AI 요약 도구와 오늘 말씀 읽었습니다를 숨긴다", async () => {
    // 다른 장의 요약만 있다
    vi.mocked(summariesAPI.list).mockResolvedValue([{ ...LIST_ITEM, section_position: 9 }]);
    await showWords();
    await screen.findByText("첫째 단락의 본문");
    await waitFor(() => expect(summariesAPI.list).toHaveBeenCalled());
    await act(async () => {});
    expectNoSummaryEntry();
    expect(summariesAPI.detail).not.toHaveBeenCalled();
  });
  it("요약 화면을 연 채 요약이 사라지면 닫히고, 요약이 돌아와도 저절로 열리지 않는다", async () => {
    vi.mocked(summariesAPI.list).mockResolvedValue([LIST_ITEM]);
    vi.mocked(summariesAPI.detail).mockResolvedValue(DETAIL as never);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        {
          await WordsPage({
            params: Promise.resolve({ id: encodeURIComponent(VOLUME) }),
            searchParams: Promise.resolve({}),
          })
        }
      </QueryClientProvider>,
    );
    await openSummaryScreen();
    // 이 칸의 요약이 목록에서 빠진다(다른 칸 요약만 남음)
    act(() => client.setQueryData(aiSummaryListKey(VOLUME), [{ ...LIST_ITEM, section_position: 9 }]));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "AI 요약" })).toBeNull());
    expectNoSummaryEntry();
    // 요약이 돌아와도 도구만 다시 보이고 화면은 닫힌 채다
    act(() => client.setQueryData(aiSummaryListKey(VOLUME), [LIST_ITEM]));
    await waitFor(() => expect(screen.getAllByRole("button", { name: "AI 요약" })).toHaveLength(2));
    expect(screen.queryByRole("dialog", { name: "AI 요약" })).toBeNull();
  });
  it("요약을 불러오는 중이거나 실패해도 둘 다 숨긴다", async () => {
    vi.mocked(summariesAPI.list).mockReturnValue(new Promise(() => {}));
    const loading = await showWords();
    await screen.findByText("첫째 단락의 본문");
    expectNoSummaryEntry();
    loading.unmount();

    vi.mocked(summariesAPI.list).mockRejectedValue(new ApiError(500, { message: "down" }));
    await showWords();
    await screen.findByText("첫째 단락의 본문");
    await waitFor(() => expect(summariesAPI.list).toHaveBeenCalledTimes(2));
    await act(async () => {});
    expectNoSummaryEntry();
  });
  describe("묵상 카드(결정 8 — 누를 때만 연다)", () => {
    beforeEach(() => {
      // 칸의 마지막 구간 — 묵상 입구가 놓이는 자리
      vi.mocked(libraryAPI.words).mockResolvedValue({ ...WORDS, section_part: 2, section_parts: 2 });
      vi.mocked(summariesAPI.list).mockResolvedValue([LIST_ITEM]);
      vi.mocked(summariesAPI.detail).mockResolvedValue(DETAIL as never);
      vi.mocked(notesAPI.listMeditate).mockResolvedValue({ items: [], next_before: null });
      // 맡긴 글은 적은 화면의 경로로 되찾는다
      pathname = window.location.pathname;
    });
    it("읽기 끝에 입구만 보이고 저절로 열지 않으며, 누르면 그림·질문 카드가 열린다", async () => {
      loggedIn();
      vi.mocked(missionsAPI.summary).mockResolvedValue({
        streak_days: 1,
        today: { read: false, pray: false, study: true },
      } as never);
      await showWords();
      const entry = await screen.findByRole("button", { name: /잠깐 머물러 볼까요/ });
      expect(entry).toHaveTextContent("그림 한 장 · 묵상 질문 1개");
      expect(screen.queryByRole("dialog", { name: DETAIL.title })).toBeNull();

      fireEvent.click(entry);
      const card = within(await screen.findByRole("dialog", { name: DETAIL.title }));
      expect(card.getAllByRole("img", { name: "듣는 마음 도해" }).length).toBeGreaterThan(0);
      fireEvent.click(card.getByRole("button", { name: /묵상 질문/ }));
      expect(card.getByText("오늘 누구의 말을 끝까지 들었나요?")).toBeInTheDocument();
      fireEvent.click(card.getByRole("button", { name: "닫기" }));
      expect(screen.queryByRole("dialog", { name: DETAIL.title })).toBeNull();
    });
    it("그림이 없는 요약은 첫 장 없이 질문부터 열고 한 줄을 질문 위에 둔다", async () => {
      vi.mocked(summariesAPI.detail).mockResolvedValue({ ...DETAIL, images: [] } as never);
      await showWords();
      const entry = await screen.findByRole("button", { name: /잠깐 머물러 볼까요/ });
      expect(entry).toHaveTextContent("묵상 질문 1개");
      expect(entry).not.toHaveTextContent("그림 한 장");
      fireEvent.click(entry);
      const card = within(await screen.findByRole("dialog", { name: DETAIL.title }));
      expect(card.getByText("오늘 누구의 말을 끝까지 들었나요?")).toBeInTheDocument();
      expect(card.getByText(/묵상 질문 1$/)).toBeInTheDocument();
      expect(card.queryByText(/그림 한 장/)).toBeNull();
      expect(card.getAllByText(DETAIL.lead).length).toBeGreaterThan(0);
    });
    it("칸 마지막 구간이 아니면 입구가 없다", async () => {
      vi.mocked(libraryAPI.words).mockResolvedValue(WORDS);
      await showWords();
      await screen.findByRole("button", { name: "오늘 말씀 읽었습니다" });
      await waitFor(() => expect(summariesAPI.list).toHaveBeenCalled());
      expect(screen.queryByRole("button", { name: /잠깐 머물러 볼까요/ })).toBeNull();
      expect(summariesAPI.detail).not.toHaveBeenCalled();
    });
    it("로그인 사용자가 오늘 말씀 읽었습니다를 누르면 기록하고 묵상 카드를 연다", async () => {
      loggedIn();
      vi.mocked(missionsAPI.complete).mockResolvedValue({} as never);
      await showWords();
      await screen.findByRole("button", { name: /잠깐 머물러 볼까요/ });
      fireEvent.click(await screen.findByRole("button", { name: "오늘 말씀 읽었습니다" }));
      expect(await screen.findByRole("dialog", { name: DETAIL.title })).toBeInTheDocument();
      await waitFor(() => expect(missionsAPI.complete).toHaveBeenCalledWith("study"));
    });

    const QUESTION = "오늘 누구의 말을 끝까지 들었나요?";
    const ASK = "쓰던 묵상을 지우고 나갈까요?";
    /** jsdom 의 뒤로 가기는 나중에 일어난다. 가드가 넣은 칸을 되돌리는 이동까지 기다린다 */
    const settleHistory = () => act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    /** 가드가 뒤로 가기를 받으려고 넣은 칸 위에 있는가 */
    const onGuard = () => window.history.state?.hoondokLeaveGuard !== undefined;
    /** 입구를 눌러 카드를 열고 첫 질문 장으로 간다 */
    async function openQuestion() {
      await showWords();
      fireEvent.click(await screen.findByRole("button", { name: /잠깐 머물러 볼까요/ }));
      const card = within(await screen.findByRole("dialog", { name: DETAIL.title }));
      fireEvent.click(card.getByRole("button", { name: /묵상 질문/ }));
      return card;
    }
    function savedNote(text: string) {
      return {
        id: "n1",
        summary_id: "s1",
        question_index: 0,
        question: QUESTION,
        volume: VOLUME,
        section_position: 2,
        text,
        note_date: "2026-12-20",
        created_at: "2026-12-20T00:00:00Z",
        updated_at: "2026-12-20T00:00:00Z",
      };
    }

    it("비로그인은 적을 수 있지만 '로그인하고 저장하기'가 로그인 확인 시트만 열고 보내지 않는다", async () => {
      const card = await openQuestion();
      const box = card.getByRole("textbox", { name: QUESTION });
      fireEvent.change(box, { target: { value: "엄마 말" } });
      expect(card.getByText("로그인하면 내 계정에 저장돼요")).toBeInTheDocument();
      fireEvent.click(card.getByRole("button", { name: "로그인하고 저장하기" }));
      expect(await screen.findByRole("dialog", { name: "묵상을 저장할까요?" })).toBeInTheDocument();
      expect(notesAPI.saveMeditate).not.toHaveBeenCalled();
      expect(notesAPI.listMeditate).not.toHaveBeenCalled();
      expect(box).toHaveValue("엄마 말");
    });

    it("비로그인이 '로그인하고 저장하기'로 떠났다 돌아오면 적던 글이 남아 있고, 저절로 저장하지 않는다", async () => {
      sessionStorage.clear();
      onTestFinished(() => sessionStorage.clear());
      let card = await openQuestion();
      fireEvent.change(card.getByRole("textbox", { name: QUESTION }), { target: { value: "엄마 말" } });
      fireEvent.click(card.getByRole("button", { name: "로그인하고 저장하기" }));
      const sheet = within(await screen.findByRole("dialog", { name: "묵상을 저장할까요?" }));
      expect(onGuard()).toBe(true);
      fireEvent.click(sheet.getByRole("button", { name: "로그인하고 저장하기" }));
      await waitFor(() => expect(push).toHaveBeenCalled());
      // 넣은 칸을 되돌리고 떠난다 — 남기면 돌아온 뒤 뒤로 가기를 한 번 더 눌러야 한다
      expect(onGuard()).toBe(false);

      // 로그인 화면에 다녀온다 — 다른 계정의 기기 정리(claimDeviceForUser)도 맡긴 글은 남긴다
      cleanup();
      clearGuestStorage({ keepMeditateDraft: true });
      loggedIn();
      card = await openQuestion();
      expect(card.getByRole("textbox", { name: QUESTION })).toHaveValue("엄마 말");
      expect(card.getByRole("button", { name: "저장" })).toBeEnabled();
      expect(notesAPI.saveMeditate).not.toHaveBeenCalled();
      // 되살아난 글이 있다고 떠나지도 않는데 묻지 않는다
      await settleHistory();
      expect(screen.queryByRole("dialog", { name: ASK })).toBeNull();
      // 한 번 되읽으면 지운다 — 새로고침이 저장한 글을 덮지 않는다
      expect(sessionStorage.length).toBe(0);
    });

    /** 폰의 뒤로 가기 */
    async function goBack() {
      window.history.back();
      await settleHistory();
    }
    /** 입구를 다시 눌러 첫 질문의 답 칸을 찾는다 */
    async function reopenBox() {
      fireEvent.click(screen.getByRole("button", { name: /잠깐 머물러 볼까요/ }));
      const card = within(await screen.findByRole("dialog", { name: DETAIL.title }));
      fireEvent.click(card.getByRole("button", { name: /묵상 질문/ }));
      return { card, box: card.getByRole("textbox", { name: QUESTION }) };
    }

    it("카드를 닫을 때는 묻지 않고, 원문을 떠날 때 물으며, 나가기를 고르면 글을 정말 비운다", async () => {
      const card = await openQuestion();
      fireEvent.change(card.getByRole("textbox", { name: QUESTION }), { target: { value: "엄마 말" } });
      fireEvent.click(card.getByRole("button", { name: "닫기" }));
      expect(screen.queryByRole("dialog", { name: ASK })).toBeNull();

      await goBack();
      expect(screen.getByRole("dialog", { name: ASK })).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "계속 쓰기" }));
      let again = await reopenBox();
      expect(again.box).toHaveValue("엄마 말");
      fireEvent.click(again.card.getByRole("button", { name: "닫기" }));

      await goBack();
      fireEvent.click(screen.getByRole("button", { name: "지우고 나가기" }));
      // 같은 책의 앞 구간으로 돌아가면 화면이 남는다 — 글은 비고, 다시 적으면 다시 묻는다
      await settleHistory();
      again = await reopenBox();
      expect(again.box).toHaveValue("");
      fireEvent.change(again.box, { target: { value: "아빠 말" } });
      await goBack();
      expect(screen.getByRole("dialog", { name: ASK })).toBeInTheDocument();
    });

    it("구절 사진을 내려받는 링크는 화면을 떠나지 않으므로 묻지 않는다", async () => {
      vi.stubEnv("NEXT_PUBLIC_HOONDOK_CARDS", "1");
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => ({ ok: true, status: 200, blob: async () => new Blob(["png"]) }) as Response),
      );
      onTestFinished(() => {
        vi.unstubAllEnvs();
        vi.unstubAllGlobals();
      });
      const card = await openQuestion();
      fireEvent.change(card.getByRole("textbox", { name: QUESTION }), { target: { value: "엄마 말" } });
      fireEvent.click(card.getByRole("button", { name: "닫기" }));
      const toolbar = await selectText("첫째 단락의 본문", 3, 9);
      fireEvent.click(toolbar.getByRole("button", { name: "보내기" }));
      const sheet = within(await screen.findByRole("dialog", { name: "사진 카드로 보내기" }));
      // fireEvent 는 기본 동작(내려받기)이 막히면 false 를 준다
      expect(fireEvent.click(sheet.getByRole("link", { name: "사진 저장" }))).toBe(true);
      expect(screen.queryByRole("dialog", { name: ASK })).toBeNull();
    });

    it("말씀 카드로 돌아가는 버튼도 묻고, 나가기를 골라야 넘어간다", async () => {
      vi.stubEnv("NEXT_PUBLIC_HOONDOK_CARDS", "1");
      onTestFinished(() => void vi.unstubAllEnvs());
      vi.spyOn(cardsAPI, "get").mockResolvedValue({ id: "k1", text: "첫째 단락", chunk_id: "c0" } as never);
      vi.spyOn(cardsAPI, "today").mockResolvedValue({ card: null } as never);
      await showWords({ chunk_id: "c0", card: "k1" });
      await screen.findByRole("button", { name: /잠깐 머물러 볼까요/ });
      const { card, box } = await reopenBox();
      fireEvent.change(box, { target: { value: "엄마 말" } });
      fireEvent.click(card.getByRole("button", { name: "닫기" }));

      fireEvent.click(await screen.findByRole("button", { name: "말씀 카드로 돌아가기" }));
      expect(screen.getByRole("dialog", { name: ASK })).toBeInTheDocument();
      await settleHistory();
      expect(push).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "지우고 나가기" }));
      await waitFor(() => expect(push).toHaveBeenCalledExactlyOnceWith(cardPath("k1")));
    });

    it("로그인하러 떠나며 맡긴 글을 다른 화면이 되읽어 묻지 않는다", async () => {
      onTestFinished(() => {
        sessionStorage.clear();
        window.history.replaceState(null, "", "/");
      });
      window.history.replaceState(null, "", "/words/other");
      stashMeditateDrafts({ "other:0": "다른 책에 적은 글" });
      window.history.replaceState(null, "", "/words/this");
      pathname = "/words/this";
      await showWords();
      await screen.findByText("첫째 단락의 본문");
      await goBack();
      expect(screen.queryByRole("dialog", { name: ASK })).toBeNull();
      expect(sessionStorage.getItem(ANSWER_DRAFTS_KEY)).toBeNull();
    });

    it("로그인하고 돌아온 첫 그림에서 주소가 아직 로그인 화면이어도 맡긴 글을 되살린다", async () => {
      onTestFinished(() => {
        sessionStorage.clear();
        window.history.replaceState(null, "", "/");
      });
      window.history.replaceState(null, "", "/words/this");
      stashMeditateDrafts({ "s1:0": "엄마 말" });
      window.history.replaceState(null, "", "/onboarding/done");
      pathname = "/words/this";
      loggedIn();
      /** Next 는 router.replace 때 새 화면을 먼저 그리고 주소는 그린 것을 반영할 때 바꾼다 */
      function CommitUrl() {
        useInsertionEffect(() => window.history.replaceState(null, "", "/words/this"), []);
        return null;
      }
      const page = await WordsPage({
        params: Promise.resolve({ id: encodeURIComponent(VOLUME) }),
        searchParams: Promise.resolve({}),
      });
      show(
        <>
          <CommitUrl />
          {page}
        </>,
      );
      await screen.findByRole("button", { name: /잠깐 머물러 볼까요/ });
      expect((await reopenBox()).box).toHaveValue("엄마 말");
    });

    it("저장을 누르고 응답 전에 카드를 닫아도, 저장되면 떠날 때 묻지 않는다", async () => {
      loggedIn();
      let respond: () => void = () => {};
      vi.mocked(notesAPI.saveMeditate).mockReturnValueOnce(
        new Promise((resolve) => {
          respond = () => resolve({ note: savedNote("엄마 말") });
        }),
      );
      const card = await openQuestion();
      fireEvent.change(card.getByRole("textbox", { name: QUESTION }), { target: { value: "엄마 말 " } });
      fireEvent.click(card.getByRole("button", { name: "저장" }));
      await waitFor(() => expect(notesAPI.saveMeditate).toHaveBeenCalled());
      fireEvent.click(card.getByRole("button", { name: "닫기" }));
      await act(async () => respond());
      await goBack();
      expect(screen.queryByRole("dialog", { name: ASK })).toBeNull();
    });

    it("저장을 기다리는 사이 카드를 다시 열어 더 적은 글은 저장이 끝나도 남고, 떠날 때 묻는다", async () => {
      loggedIn();
      let respond: () => void = () => {};
      vi.mocked(notesAPI.saveMeditate).mockReturnValueOnce(
        new Promise((resolve) => {
          respond = () => resolve({ note: savedNote("엄마 말") });
        }),
      );
      const card = await openQuestion();
      fireEvent.change(card.getByRole("textbox", { name: QUESTION }), { target: { value: "엄마 말" } });
      fireEvent.click(card.getByRole("button", { name: "저장" }));
      await waitFor(() => expect(notesAPI.saveMeditate).toHaveBeenCalled());
      fireEvent.click(card.getByRole("button", { name: "닫기" }));
      const { box } = await reopenBox();
      fireEvent.change(box, { target: { value: "엄마 말과 아빠 말" } });
      await act(async () => respond());
      expect(box).toHaveValue("엄마 말과 아빠 말");
      await goBack();
      expect(screen.getByRole("dialog", { name: ASK })).toBeInTheDocument();
    });

    it("저장한 답과 같으면(끝에 띄어쓰기만 더해도) 묻지 않고 나간다", async () => {
      loggedIn();
      vi.mocked(notesAPI.listMeditate).mockResolvedValue({ items: [savedNote("있던 답")], next_before: null });
      const card = await openQuestion();
      const box = card.getByRole("textbox", { name: QUESTION });
      await waitFor(() => expect(box).toHaveValue("있던 답"));
      fireEvent.change(box, { target: { value: "있던 답 하나 더" } });
      fireEvent.change(box, { target: { value: "있던 답 " } });
      expect(card.getByText("내 계정에 저장했어요")).toBeInTheDocument();
      await goBack();
      expect(screen.queryByRole("dialog", { name: ASK })).toBeNull();
    });

    it("적은 뒤 원문을 다시 받지 못한 화면에서도 떠날 때 묻는다", async () => {
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      const page = await WordsPage({
        params: Promise.resolve({ id: encodeURIComponent(VOLUME) }),
        searchParams: Promise.resolve({}),
      });
      render(<QueryClientProvider client={client}>{page}</QueryClientProvider>);
      await screen.findByRole("button", { name: /잠깐 머물러 볼까요/ });
      const { box } = await reopenBox();
      fireEvent.change(box, { target: { value: "엄마 말" } });
      vi.mocked(libraryAPI.words).mockRejectedValue(new ApiError(500, { message: "down" }));
      await act(() => client.invalidateQueries());
      fireEvent.click(await screen.findByRole("link", { name: "서고로 돌아가기" }));
      expect(screen.getByRole("dialog", { name: ASK })).toBeInTheDocument();
    });

    it.each([
      { button: "로그인하고 기록", isStashed: true },
      { button: "이번엔 그냥 마칠게요", isStashed: false },
    ])(
      "비로그인이 묵상을 적고 '오늘 말씀 읽었습니다'에서 '$button'를 고르면 맡긴 글이 있다: $isStashed",
      async ({ button, isStashed }) => {
        sessionStorage.clear();
        onTestFinished(() => sessionStorage.clear());
        const card = await openQuestion();
        fireEvent.change(card.getByRole("textbox", { name: QUESTION }), { target: { value: "엄마 말" } });
        fireEvent.click(card.getByRole("button", { name: "닫기" }));
        fireEvent.click(screen.getByRole("button", { name: "오늘 말씀 읽었습니다" }));
        const sheet = within(await screen.findByRole("dialog", { name: "오늘 기록을 남길까요?" }));
        fireEvent.click(sheet.getByRole("button", { name: button }));
        await settleHistory();
        expect(push).toHaveBeenCalledTimes(isStashed ? 1 : 0);
        expect(onGuard()).toBe(!isStashed);
        expect(sessionStorage.getItem(ANSWER_DRAFTS_KEY)?.includes("엄마 말") ?? false).toBe(isStashed);
        expect(screen.queryByRole("dialog", { name: ASK })).toBeNull();
      },
    );

    it("500자에서 자르고, 저장 버튼을 눌러야 보내며, 닫았다 열어도 저장한 답이 보인다", async () => {
      loggedIn();
      vi.mocked(notesAPI.saveMeditate).mockImplementation(async (body) => ({ note: savedNote(body.text ?? "") }));
      let card = await openQuestion();
      const save = card.getByRole("button", { name: "저장" });
      expect(save).toBeDisabled();
      fireEvent.change(card.getByRole("textbox", { name: QUESTION }), { target: { value: "가".repeat(600) } });
      expect(card.getByRole("textbox", { name: QUESTION })).toHaveValue("가".repeat(500));
      expect(card.getByText("500/500")).toBeInTheDocument();
      expect(notesAPI.saveMeditate).not.toHaveBeenCalled();

      fireEvent.click(save);
      expect(await card.findByText("내 계정에 저장했어요")).toBeInTheDocument();
      expect(notesAPI.saveMeditate).toHaveBeenCalledWith({
        summary_id: "s1",
        question_index: 0,
        question: QUESTION,
        volume: VOLUME,
        section_position: 2,
        text: "가".repeat(500),
      });

      // 같은 화면에서 입구를 다시 눌러 연다 — 저장한 답이 남아 있다
      fireEvent.click(card.getByRole("button", { name: "닫기" }));
      fireEvent.click(screen.getByRole("button", { name: /잠깐 머물러 볼까요/ }));
      card = within(await screen.findByRole("dialog", { name: DETAIL.title }));
      fireEvent.click(card.getByRole("button", { name: /묵상 질문/ }));
      expect(card.getByRole("textbox", { name: QUESTION })).toHaveValue("가".repeat(500));
      expect(card.getByRole("button", { name: "저장" })).toBeDisabled();
    });

    it("저장에 실패하면 적은 글을 그대로 두고, 로그인이 끝났으면 로그인 확인 시트를 연다", async () => {
      loggedIn();
      vi.mocked(notesAPI.saveMeditate).mockRejectedValueOnce(new ApiError(500, { message: "boom" }));
      const card = await openQuestion();
      const box = card.getByRole("textbox", { name: QUESTION });
      fireEvent.change(box, { target: { value: "동생 말" } });
      fireEvent.click(card.getByRole("button", { name: "저장" }));
      expect(await card.findByRole("alert")).toHaveTextContent("적은 글은 그대로 있어요");
      expect(box).toHaveValue("동생 말");

      vi.mocked(notesAPI.saveMeditate).mockRejectedValueOnce(new ApiError(401, { message: "unauthorized" }));
      fireEvent.click(card.getByRole("button", { name: "저장" }));
      expect(await screen.findByRole("dialog", { name: "묵상을 저장할까요?" })).toBeInTheDocument();
      expect(card.getByRole("alert")).toHaveTextContent("다시 로그인하면 저장할 수 있어요");
      expect(box).toHaveValue("동생 말");
    });

    it("연결이 끊긴 채 저장하면 바로 알리고, 지우고 나간 글은 연결이 돌아와도 보내지 않는다", async () => {
      loggedIn();
      vi.mocked(notesAPI.saveMeditate).mockRejectedValueOnce(new TypeError("fetch failed"));
      const card = await openQuestion();
      fireEvent.change(card.getByRole("textbox", { name: QUESTION }), { target: { value: "지울 글" } });
      onTestFinished(() => onlineManager.setOnline(true));
      onlineManager.setOnline(false);
      fireEvent.click(card.getByRole("button", { name: "저장" }));
      expect(await card.findByRole("alert")).toHaveTextContent("적은 글은 그대로 있어요");
      fireEvent.click(card.getByRole("button", { name: "닫기" }));
      await goBack();
      fireEvent.click(screen.getByRole("button", { name: "지우고 나가기" }));
      await settleHistory();
      await act(async () => onlineManager.setOnline(true));
      // 끊긴 채 보낸 한 번뿐이다
      expect(notesAPI.saveMeditate).toHaveBeenCalledTimes(1);
    });

    it("저장한 답을 비우고 저장하면 빈 글을 보내 지운다", async () => {
      loggedIn();
      vi.mocked(notesAPI.listMeditate).mockResolvedValue({ items: [savedNote("있던 답")], next_before: null });
      vi.mocked(notesAPI.saveMeditate).mockResolvedValue({ note: null });
      const card = await openQuestion();
      const box = card.getByRole("textbox", { name: QUESTION });
      await waitFor(() => expect(box).toHaveValue("있던 답"));
      fireEvent.change(box, { target: { value: "" } });
      fireEvent.click(card.getByRole("button", { name: "저장" }));
      expect(await card.findByText("내 계정에서 지웠어요")).toBeInTheDocument();
      expect(notesAPI.saveMeditate).toHaveBeenCalledWith(expect.objectContaining({ question_index: 0, text: "" }));
      expect(box).toHaveValue("");
    });
  });
  it("구간 끝과 단락 시트 모두 질문 링크를 노출하지 않는다", async () => {
    vi.mocked(summariesAPI.list).mockResolvedValue([LIST_ITEM]);
    await showWords();
    await screen.findByRole("button", { name: "오늘 말씀 읽었습니다" });
    expect(screen.queryByRole("link", { name: /이 말씀에 질문하기/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "단락 2 표시하기" }));
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).queryByRole("link", { name: /질문하기/ })).toBeNull();
  });
});

describe("듣기 바", () => {
  it("음성 합성이 없는 브라우저는 한 줄 안내만 보인다", async () => {
    await showWords();
    expect(await screen.findByText("이 브라우저는 소리 내어 읽기를 지원하지 않아요.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "듣기 시작" })).toBeNull();
  });
  it.each([
    {
      name: "시트가 열려 있으면",
      open: async () => {
        fireEvent.click(screen.getByRole("button", { name: "단락 1 표시하기" }));
        await screen.findByRole("dialog");
      },
      close: () => fireEvent.click(screen.getByRole("dialog")), // 배경막
    },
    {
      name: "구절을 고르는 중이면",
      open: () => selectText("첫째 단락의 본문", 3, 6),
      close: () => fireEvent.keyDown(document, { key: "Escape" }),
    },
  ])("구간 끝에서 다음 구간으로 이어 읽으며 화면을 옮긴다. $name 끝낸 뒤 옮긴다", async ({ open, close }) => {
    const spoken: { text: string; onend: (() => void) | null }[] = [];
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: {
        speak: (utterance: { text: string; onend: (() => void) | null }) => spoken.push(utterance),
        cancel: vi.fn(),
        pause: vi.fn(),
        resume: vi.fn(),
        getVoices: () => [{ lang: "ko-KR", name: "유나" }],
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      configurable: true,
      value: class {
        onend: (() => void) | null = null;
        constructor(readonly text: string) {}
      },
    });
    try {
      const nextWords = {
        ...WORDS,
        page: 2,
        chunks: [{ chunk_id: "c2", chunk_index: 2, text: "다음 구간의 본문", display_text: "다음 구간의 본문" }],
      };
      vi.mocked(libraryAPI.words).mockImplementation(async (_volume, page) => (page === 2 ? nextWords : WORDS));
      const view = await showWords();
      // 재생 전에는 총 단락 수만 보인다
      expect(await screen.findByText("2단락")).toBeInTheDocument();
      fireEvent.click(await screen.findByRole("button", { name: "듣기 시작" }));
      await waitFor(() => expect(document.getElementById("verse-0")).toHaveClass("verse--speaking"));
      expect(screen.getByRole("progressbar", { name: "듣기 진행" })).toHaveAttribute("aria-valuenow", "1");
      // 하단 독에 미니 플레이어가 붙는다 — 위 듣기 바가 스크롤로 접혀도 여기서 멈출 수 있다
      expect(screen.getByRole("button", { name: "일시정지 · 단락 1 / 2" })).toBeInTheDocument();
      act(() => spoken[0].onend?.());
      await waitFor(() => expect(document.getElementById("verse-1")).toHaveClass("verse--speaking"));
      await waitFor(() => expect(libraryAPI.words).toHaveBeenCalledWith(VOLUME, 2));

      await open();
      act(() => spoken[1].onend?.());
      expect(spoken[2].text).toBe("다음 구간의 본문");
      expect(screen.getByRole("button", { name: "일시정지 · 단락 1 / 1" })).toBeInTheDocument();
      expect(view.container.querySelector(".verse--speaking")).toBeNull();
      expect(replace).not.toHaveBeenCalled();
      close();
      await waitFor(() => expect(replace).toHaveBeenCalledWith(`${wordsHref(VOLUME)}?page=2`));
      expect(replace).toHaveBeenCalledTimes(1);
    } finally {
      Reflect.deleteProperty(window, "speechSynthesis");
      Reflect.deleteProperty(window, "SpeechSynthesisUtterance");
    }
  });
});

describe("이 단락부터 듣기", () => {
  it("단락 시트의 버튼은 그 단락부터 읽기 시작하고 시트를 닫는다", async () => {
    const spoken: { text: string }[] = [];
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: {
        speak: (utterance: { text: string }) => spoken.push(utterance),
        cancel: vi.fn(),
        pause: vi.fn(),
        resume: vi.fn(),
        getVoices: () => [{ lang: "ko-KR", name: "유나" }],
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      configurable: true,
      value: class {
        onend: (() => void) | null = null;
        constructor(readonly text: string) {}
      },
    });
    try {
      await showWords();
      await screen.findByRole("button", { name: "듣기 시작" });
      // 듣기는 로그인과 무관하다 — 비로그인 안내 시트에도 버튼이 있다
      fireEvent.click(await screen.findByRole("button", { name: "단락 2 표시하기" }));
      fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "이 단락부터 듣기" }));
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(spoken.map((utterance) => utterance.text)).toEqual(["둘째 단락의 본문"]);
      await waitFor(() => expect(document.getElementById("verse-1")).toHaveClass("verse--speaking"));
      expect(screen.getByRole("progressbar", { name: "듣기 진행" })).toHaveAttribute("aria-valuenow", "2");

      // 읽는 중에도 다른 단락을 고르면 그 단락부터 다시 읽는다
      fireEvent.click(screen.getByRole("button", { name: "단락 1 표시하기" }));
      fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "이 단락부터 듣기" }));
      expect(spoken.at(-1)?.text).toBe("첫째 단락의 본문");
      await waitFor(() => expect(document.getElementById("verse-0")).toHaveClass("verse--speaking"));
    } finally {
      Reflect.deleteProperty(window, "speechSynthesis");
      Reflect.deleteProperty(window, "SpeechSynthesisUtterance");
    }
  });
  it("낭독이 읽지 않는 글자는 흐리게 보이고 소리에서 빠지며, 남는 말이 없는 단락은 건너뛴다", async () => {
    const spoken: { text: string; onend: (() => void) | null }[] = [];
    Object.defineProperty(window, "speechSynthesis", {
      configurable: true,
      value: {
        speak: (utterance: { text: string; onend: (() => void) | null }) => spoken.push(utterance),
        cancel: vi.fn(),
        pause: vi.fn(),
        resume: vi.fn(),
        getVoices: () => [{ lang: "ko-KR", name: "유나" }],
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      configurable: true,
      value: class {
        onend: (() => void) | null = null;
        constructor(readonly text: string) {}
      },
    });
    const source = "(12-34, 1959.1.2)";
    const first = `참사랑의 근원입니다.${source}`;
    vi.mocked(libraryAPI.words).mockResolvedValue({
      ...WORDS,
      total_pages: 1,
      chunks: [
        {
          chunk_id: "c0",
          chunk_index: 0,
          text: "",
          display_text: first,
          skip_ranges: [{ start: first.length - source.length, end: first.length }],
        },
        {
          chunk_id: "c1",
          chunk_index: 1,
          text: "",
          display_text: source,
          skip_ranges: [{ start: 0, end: source.length }],
        },
        { chunk_id: "c2", chunk_index: 2, text: "", display_text: "셋째 단락의 본문" },
      ],
    });
    try {
      await showWords();
      const [dimmed] = await screen.findAllByText(source);
      expect(dimmed).toHaveClass("verse__skip");
      expect(document.getElementById("verse-0")).toHaveTextContent(first); // 화면의 글은 그대로다
      fireEvent.click(await screen.findByRole("button", { name: "듣기 시작" }));
      await waitFor(() => expect(document.getElementById("verse-0")).toHaveClass("verse--speaking"));
      expect(spoken[0].text.trim()).toBe("참사랑의 근원입니다.");
      act(() => spoken[0].onend?.());
      await waitFor(() => expect(document.getElementById("verse-2")).toHaveClass("verse--speaking"));
      expect(spoken[1].text).toBe("셋째 단락의 본문");
      // 출처뿐인 단락을 고르면 그다음 단락부터 읽는다
      fireEvent.click(screen.getByRole("button", { name: "단락 2 표시하기" }));
      fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "이 단락부터 듣기" }));
      expect(spoken.at(-1)?.text).toBe("셋째 단락의 본문");
    } finally {
      Reflect.deleteProperty(window, "speechSynthesis");
      Reflect.deleteProperty(window, "SpeechSynthesisUtterance");
    }
  });
  it("소리 내어 읽을 수 없는 브라우저는 시트에 듣기 버튼을 두지 않는다", async () => {
    await showWords();
    await screen.findByText("이 브라우저는 소리 내어 읽기를 지원하지 않아요.");
    fireEvent.click(await screen.findByRole("button", { name: "단락 1 표시하기" }));
    const sheet = within(await screen.findByRole("dialog"));
    expect(sheet.queryByRole("button", { name: "이 단락부터 듣기" })).toBeNull();
  });
});

describe("이어 읽기", () => {
  it("로그인 사용자는 페이지마다 한 번만 서버에 위치를 남긴다", async () => {
    loggedIn();
    const view = await showWords();
    await waitFor(() => expect(libraryAPI.saveReadingPosition).toHaveBeenCalledWith(VOLUME, 0));
    view.rerender(<div />);
    expect(libraryAPI.saveReadingPosition).toHaveBeenCalledTimes(1);
  });
  it("비로그인은 서버를 부르지 않고 기기에만 남긴다", async () => {
    await showWords();
    await screen.findByText("첫째 단락의 본문");
    expect(libraryAPI.saveReadingPosition).not.toHaveBeenCalled();
    expect(libraryAPI.readingPositions).not.toHaveBeenCalled();
    expect(JSON.parse(localStorage.getItem("hoondok:read:last") ?? "null")).toEqual({
      volume: VOLUME,
      chunk_index: 0,
      at: expect.any(Number),
    });
  });
  it("서버 값이 있으면 서버 위치를 이어 읽기로 보인다", async () => {
    loggedIn();
    vi.mocked(libraryAPI.readingPositions).mockResolvedValue({
      items: [
        {
          volume: VOLUME,
          chunk_index: 12,
          updated_at: "2026-09-23T00:00:00Z",
          work_title: "말씀선집 001권",
          series: SERIES,
          label: "001권",
        },
      ],
    });
    show(LibraryPage());
    // 카드 제목은 그 단락이 든 장 제목이다(시안)
    expect(await screen.findByRole("heading", { name: "1장 이웃을 듣는 마음" })).toBeInTheDocument();
    // 저장값은 마지막으로 연 구간의 첫 단락이다 — 홈 카드와 같은 "N단락부터" 문구
    expect(screen.getByRole("link", { name: "13단락부터 이어 읽기" })).toHaveAttribute(
      "href",
      `${wordsHref(VOLUME)}?at=12&from=resume`,
    );
    // 로그인은 최근 읽은 말씀 목록도 보인다(결정 17)
    const recent = within(await screen.findByRole("region", { name: "최근 읽은 말씀" }));
    expect(recent.getByRole("link", { name: /001권 13단락부터 이어 읽기/ })).toHaveAttribute(
      "href",
      `${wordsHref(VOLUME)}?at=12&from=resume`,
    );
    // 오늘·어제 밖의 기록은 날짜만 보이고 지난 기간은 세지 않는다(8차 결정)
    expect(recent.getByText("13단락부터 · 9월 23일")).toBeInTheDocument();
    expect(screen.queryByText(/일째|일 전/)).toBeNull();
    expect(screen.queryByText(/처음이라면 여기서 시작해요/)).toBeNull();
    expect(screen.queryByText(/까지 읽었어요/)).toBeNull();
    expect(libraryAPI.saveReadingPosition).not.toHaveBeenCalled();
  });
  it("서버 기록이라도 원문 공개가 닫힌 권이면 이어 읽기를 만들지 않는다", async () => {
    loggedIn();
    vi.mocked(libraryAPI.list).mockResolvedValue({
      items: [{ ...ITEM, scope_full_text: false }, OTHER],
      works: [WORK],
    });
    vi.mocked(libraryAPI.readingPositions).mockResolvedValue({
      items: [
        {
          volume: VOLUME,
          chunk_index: 42,
          updated_at: "2026-09-23T00:00:00Z",
          work_title: "말씀선집 001권",
          series: SERIES,
          label: "001권",
        },
      ],
    });
    show(LibraryPage());
    await screen.findByRole("link", { name: /문선명선생 말씀선집/ });
    await waitFor(() => expect(libraryAPI.readingPositions).toHaveBeenCalled());
    expect(screen.queryByRole("link", { name: /단락부터 이어 읽기/ })).toBeNull();
  });
  it("서버가 비어 있고 기기에만 기록이 있으면 한 번 올린다", async () => {
    loggedIn();
    localStorage.setItem("hoondok:device-owner", USER.id);
    writeLastReading({ volume: VOLUME, chunkIndex: 20 });
    show(LibraryPage());
    await waitFor(() => expect(libraryAPI.saveReadingPosition).toHaveBeenCalledWith(VOLUME, 20));
    expect(libraryAPI.saveReadingPosition).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(localStorage.getItem("hoondok:read:last")).toBeNull());
  });
  it("로그인 사용자의 원문 화면은 기기에 이어 읽기를 남기지 않고 계정 읽음 표시를 읽는다", async () => {
    loggedIn();
    await showWords();
    await waitFor(() => expect(libraryAPI.saveReadingPosition).toHaveBeenCalledWith(VOLUME, 0));
    await waitFor(() => expect(libraryAPI.readRanges).toHaveBeenCalledWith(VOLUME));
    expect(localStorage.getItem("hoondok:read:last")).toBeNull();
    expect(localStorage.getItem("hoondok:read:ranges")).toBeNull();
  });

  it("페이지 중간에 남긴 읽던 자리로 이어 읽으면 그 단락에 도착하고 첫 단락으로 덮지 않는다", async () => {
    loggedIn();
    const { container } = await showWords({ at: "1", from: "resume" });
    await screen.findByText("둘째 단락의 본문");
    expect(container.querySelector("#verse-1")).toHaveClass("verse--arrive");
    expect(container.querySelector("#verse-0")).not.toHaveClass("verse--arrive");
    expect(container.querySelector("#wd-resume")).toBeNull();
    await waitFor(() => expect(libraryAPI.saveReadingPosition).toHaveBeenCalledWith(VOLUME, 1));
    expect(libraryAPI.saveReadingPosition).not.toHaveBeenCalledWith(VOLUME, 0);
  });
});
