import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ApiError } from "@truewords/api-client-ts";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

let pathname = "/library";

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  usePathname: () => pathname,
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn() }),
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
  },
}));
vi.mock("@/features/identity/api", () => ({ identityAPI: { me: vi.fn() } }));
vi.mock("@/features/hoondok/missions-api", () => ({ missionsAPI: { summary: vi.fn(), complete: vi.fn() } }));
// 서고 오늘 훈독 칸은 따로(hoondok-library-today.test.tsx) 본다 — 여기서는 오늘 공개분이 없는 날로 둔다
vi.mock("@/features/hoondok/meditate/api", async (original) => ({
  ...(await original<object>()),
  meditateAPI: { today: vi.fn(async () => null) },
}));
vi.mock("@/features/hoondok/summaries/api", () => ({
  summariesAPI: { list: vi.fn(async () => []), detail: vi.fn(), evidence: vi.fn() },
}));

import LibraryPage from "@/app/(hoondok)/library/page";
import SearchPage from "@/app/(hoondok)/search/page";
import WordsPage from "@/app/(hoondok)/words/[id]/page";
import { HoondokAppShell } from "@/components/hoondok";
import { libraryAPI, wordsHref, wordsSectionHref } from "@/features/hoondok/library/api";
import { parseLastReading, writeLastReading } from "@/features/hoondok/library/last-reading";
import { HomePcShelf } from "@/features/hoondok/meditate/components/home-pc-shelf";
import { missionsAPI } from "@/features/hoondok/missions-api";
import { summariesAPI } from "@/features/hoondok/summaries/api";
import { identityAPI } from "@/features/identity/api";

function show(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{children}</QueryClientProvider>);
}
const WORK = {
  volume: "말씀 1권.txt",
  work_title: "말씀 1권",
  scope_search: true,
  scope_full_text: true,
  source_keys: ["A"],
  book_series: null,
  authority_grade: "R" as const,
};
const WORDS = {
  ...WORK,
  page: 2,
  page_size: 20,
  total_chunks: 41,
  total_pages: 3,
  chunks: [{ chunk_id: "chunk-21", chunk_index: 20, text: "둘째 구간의 본문", display_text: "둘째 구간의 본문" }],
  body: "둘째 구간의 본문",
};
const RESULT = {
  chunk_id: "chunk-21",
  chunk_index: 20,
  volume: WORK.volume,
  work_title: WORK.work_title,
  authority_grade: "R" as const,
  text: "참사랑 말씀",
  display_text: "참사랑 말씀",
  score: 0.8,
  can_read_full_text: true,
};

beforeEach(() => {
  pathname = "/library";
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  vi.mocked(libraryAPI.list).mockResolvedValue({ items: [WORK] });
  vi.mocked(libraryAPI.search).mockResolvedValue({ results: [RESULT] });
  vi.mocked(libraryAPI.words).mockResolvedValue(WORDS);
  vi.mocked(libraryAPI.sections).mockResolvedValue({ volume: WORK.volume, sections: [] });
  vi.mocked(libraryAPI.readingPositions).mockResolvedValue({ items: [] });
  vi.mocked(identityAPI.me).mockRejectedValue(new ApiError(401, { message: "unauthorized" }));
});

function search(value: string) {
  fireEvent.change(screen.getByLabelText("말씀 검색"), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "찾기" }));
}

describe("말씀 서고", () => {
  it("프리뷰 OFF 에도 실데이터 저작물과 URL 인코딩 링크를 보인다", async () => {
    show(LibraryPage());
    expect(await screen.findByRole("link", { name: /말씀 1권/ })).toHaveAttribute("href", wordsHref(WORK.volume));
    expect(screen.queryByText("미리보기 예시 데이터입니다")).toBeNull();
  });
  it("검색전용 저작물에는 원문 링크 대신 사유와 검색 진입을 표시한다", async () => {
    vi.mocked(libraryAPI.list).mockResolvedValue({ items: [{ ...WORK, scope_full_text: false }] });
    show(LibraryPage());
    expect(await screen.findByText("검색 인용만 허용 · 원문 공개 확인 중")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /말씀 1권/ })).toBeNull();
    expect(screen.getByRole("link", { name: "말씀 검색하기" })).toHaveAttribute("href", "/search");
  });
  it("기기의 마지막 원문 구간은 현재 원문 권리가 허용된 경우에만 이어 읽기에 보인다", async () => {
    writeLastReading({ volume: WORK.volume, chunkIndex: 20 });
    const view = show(LibraryPage());
    // 비로그인은 이어 읽기 한 건만 보이고 최근 읽은 목록은 그리지 않는다(결정 17)
    expect(await screen.findByRole("link", { name: /21단락부터 이어 읽기/ })).toHaveAttribute(
      "href",
      `${wordsHref(WORK.volume)}?at=20&from=resume`,
    );
    expect(screen.getAllByRole("link", { name: /이어 읽기/ })).toHaveLength(1);
    expect(screen.queryByRole("heading", { name: "최근 읽은 말씀" })).toBeNull();
    expect(screen.queryByText(/처음이라면 여기서 시작해요/)).toBeNull();
    view.unmount();
    vi.mocked(libraryAPI.list).mockResolvedValue({ items: [{ ...WORK, scope_full_text: false }] });
    show(LibraryPage());
    await screen.findByText("검색 인용만 허용 · 원문 공개 확인 중");
    expect(screen.queryByRole("link", { name: /이어 읽기/ })).toBeNull();
  });
  it("없는 기록이나 깨진 기록은 이어 읽기와 가짜 제목을 만들지 않는다", async () => {
    for (const raw of [
      null,
      "broken",
      JSON.stringify({ volume: "말씀", page: 0 }),
      JSON.stringify({ volume: "말씀", page: 1.5 }),
    ])
      expect(parseLastReading(raw)).toBeNull();
    show(LibraryPage());
    // 기록이 없으면 처음 방문 카드로 첫 공개 권을 연다 — 목차가 없으면 책 이름과 권 첫머리로 둔다
    expect(await screen.findByText("처음이라면 여기서 시작해요 · 하루 한 구간씩")).toBeInTheDocument();
    expect(screen.queryByText(/약 3분/)).toBeNull();
    expect(screen.getByRole("heading", { name: WORK.work_title })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /첫 구간 읽기/ })).toHaveAttribute("href", wordsHref(WORK.volume));
    expect(screen.queryByRole("link", { name: /이어 읽기/ })).toBeNull();
  });
  it("처음 방문 카드는 목차의 첫 잎 구간 제목을 보이고 그 구간을 연다", async () => {
    const section = (position: number, level: number, title: string, start: number, end: number) => ({
      position,
      level,
      title,
      start_chunk_index: start,
      end_chunk_index: end,
      spoken_on: null,
      place: null,
    });
    // 편(1)은 장(2)을 품으므로 잎이 아니다 — 첫 잎인 장 제목과 그 구간이 카드에 온다
    vi.mocked(libraryAPI.sections).mockResolvedValue({
      volume: WORK.volume,
      sections: [
        section(1, 1, "제1편 참사랑", 0, 40),
        section(2, 2, "1장 듣는 마음", 0, 20),
        section(3, 2, "2장", 21, 40),
      ],
    });
    show(LibraryPage());
    expect(await screen.findByRole("heading", { name: "1장 듣는 마음" })).toBeInTheDocument();
    // 제목이 구간 제목이면 책 이름은 아래 줄 글자로 남는다 — 글자 표지는 보조 기술에 숨겨져 있다
    expect(screen.getByText(`${WORK.work_title} · 첫 구간부터 차례로 읽어요`)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /첫 구간 읽기/ })).toHaveAttribute(
      "href",
      wordsSectionHref(WORK.volume, 2),
    );
  });
  it("처음 방문 카드는 목차를 못 불러오면 책 이름과 권 첫머리로 둔다", async () => {
    vi.mocked(libraryAPI.sections).mockRejectedValue(new ApiError(503, { message: "unavailable" }));
    show(LibraryPage());
    expect(await screen.findByText("처음이라면 여기서 시작해요 · 하루 한 구간씩")).toBeInTheDocument();
    await waitFor(() => expect(libraryAPI.sections).toHaveBeenCalled());
    expect(screen.getByRole("heading", { name: WORK.work_title })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /첫 구간 읽기/ })).toHaveAttribute("href", wordsHref(WORK.volume));
  });
  it("권리가 비어 있으면 오늘 훈독으로 돌아갈 수 있다", async () => {
    vi.mocked(libraryAPI.list).mockResolvedValue({ items: [] });
    show(LibraryPage());
    expect(await screen.findByText("공개된 저작물이 아직 없어요")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "오늘 훈독으로 돌아가기" })).toHaveAttribute("href", "/");
  });
  it("volume 이 저작물 제목과 같으면 같은 글자를 두 줄 쓰지 않는다", async () => {
    const same = { ...WORK, volume: "말씀선집 001권", work_title: "말씀선집 001권" };
    vi.mocked(libraryAPI.list).mockResolvedValue({ items: [same] });
    const { container } = show(LibraryPage());
    await screen.findByRole("link", { name: /말씀선집 001권/ });
    const shelf = container.querySelector<HTMLElement>(".shelf") as HTMLElement;
    expect(within(shelf).getAllByText("말씀선집 001권")).toHaveLength(1);
  });
  function mockLibraryWithCovers() {
    const work = (series: string, title: string, cover_url: string | null) => ({
      series,
      title,
      volume_count: 2,
      allowed_count: 2,
      authority_grade: "R" as const,
      scope_search: true,
      scope_full_text: true,
      cover_url,
    });
    vi.mocked(libraryAPI.list).mockResolvedValue({
      items: [
        { ...WORK, volume: "천성경 1", book_series: "cheonseong_gyeong" },
        { ...WORK, volume: "원리강론 1", book_series: "wonri_gangron" },
      ],
      works: [
        work("cheonseong_gyeong", "천성경", "/api/backend/hoondok/library/cheonseong_gyeong/cover?v=a"),
        work("wonri_gangron", "원리강론", null),
      ],
    });
  }
  it("홈에서도 그림이 없거나 깨지면 서고의 글자 표지를 보이고 책 링크와 읽는 중 표시를 유지한다", async () => {
    mockLibraryWithCovers();
    vi.mocked(identityAPI.me).mockResolvedValue({ user: { id: "u1", email: "a@b.c", display_name: "효진" } });
    vi.mocked(libraryAPI.readingPositions).mockResolvedValue({
      items: [
        {
          volume: "천성경 1",
          series: "cheonseong_gyeong",
          work_title: "천성경",
          label: "1권",
          chunk_index: 0,
          updated_at: "2026-12-21T01:00:00Z",
        },
      ],
    });
    show(<HomePcShelf />);
    const reading = await screen.findByRole("link", { name: "읽는 중 천성경" });
    const other = screen.getByRole("link", { name: "원리강론" });
    expect(other).toHaveAttribute("href", "/library/wonri_gangron");
    expect(other.querySelector(".cover__t")).toHaveTextContent("원리강론");
    const img = within(reading).getByRole("img", { name: "천성경" });
    expect(img).toHaveAttribute("src", "/api/backend/hoondok/library/cheonseong_gyeong/cover?v=a");
    fireEvent.error(img);
    expect(within(reading).queryByRole("img")).toBeNull();
    expect(reading.querySelector(".cover__t")).toHaveTextContent("천성경");
    expect(within(reading).getByText("읽는 중")).toBeInTheDocument();
    expect(reading).toHaveAccessibleName("읽는 중 천성경");
    expect(reading).toHaveAttribute("href", "/library/cheonseong_gyeong");
  });
  it("표지 그림이 있는 저작물만 그림을 보이고, 그림을 못 불러오면 글자 표지로 돌아간다", async () => {
    mockLibraryWithCovers();
    const { container } = show(LibraryPage());
    await screen.findAllByRole("img", { name: "천성경" });
    // 책 선반만 본다 — 위쪽 이어 읽기·처음 방문 카드도 같은 표지를 쓴다
    const shelf = container.querySelector<HTMLElement>(".lib-books") as HTMLElement;
    const img = within(shelf).getByRole("img", { name: "천성경" });
    expect(img).toHaveAttribute("src", "/api/backend/hoondok/library/cheonseong_gyeong/cover?v=a");
    expect(shelf.querySelectorAll(".cover__img")).toHaveLength(1);
    expect(shelf.querySelector(".cover__t")?.textContent).toBe("원리강론");
    fireEvent.error(img);
    expect(within(shelf).queryByRole("img", { name: "천성경" })).toBeNull();
    expect(Array.from(shelf.querySelectorAll(".cover__t")).map((el) => el.textContent)).toEqual(["천성경", "원리강론"]);
  });
  it("서고에 있는 책으로 즐겨찾기가 60권이면 61번째 핀은 켜지 않고 안내하며, 끄기는 그대로 된다", async () => {
    vi.mocked(identityAPI.me).mockResolvedValue({ user: { id: "u1", email: "a@b.c", display_name: "효진" } });
    const work = (series: string, title: string) => ({
      series,
      title,
      volume_count: 1,
      allowed_count: 1,
      authority_grade: "R" as const,
      scope_search: true,
      scope_full_text: true,
      cover_url: null,
    });
    const saved = Array.from({ length: 60 }, (_, i) => ({ series: `s${i}`, title: `책 ${i}` }));
    localStorage.setItem("hoondok:favorites", JSON.stringify({ menu: [], works: saved }));
    vi.mocked(libraryAPI.list).mockResolvedValue({
      items: [
        { ...WORK, volume: "책 0 1", book_series: "s0" },
        { ...WORK, volume: "새 책 1", book_series: "new" },
      ],
      works: [...saved.map((item) => work(item.series, item.title)), work("new", "새 책")],
    });
    show(LibraryPage());
    const stored = () => JSON.parse(localStorage.getItem("hoondok:favorites") ?? "{}").works as { series: string }[];

    const newPin = await screen.findByRole("button", { name: "새 책 즐겨찾기" });
    fireEvent.click(newPin);
    expect(newPin).toHaveAttribute("aria-pressed", "false");
    expect(stored()).toHaveLength(60);
    expect(stored().some((item) => item.series === "new")).toBe(false);
    expect(screen.getByRole("status")).toHaveTextContent("즐겨찾기는 60권까지 둘 수 있어요");

    const savedPin = screen.getByRole("button", { name: "책 0 즐겨찾기" });
    expect(savedPin).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(savedPin);
    expect(savedPin).toHaveAttribute("aria-pressed", "false");
    expect(stored()).toHaveLength(59);
  });
  it("서고에서 빠진 옛 핀은 세지 않고, 새 핀을 켤 때 함께 정리한다", async () => {
    vi.mocked(identityAPI.me).mockResolvedValue({ user: { id: "u1", email: "a@b.c", display_name: "효진" } });
    const saved = Array.from({ length: 60 }, (_, i) => ({ series: `old${i}`, title: `옛 책 ${i}` }));
    localStorage.setItem("hoondok:favorites", JSON.stringify({ menu: [], works: saved }));
    vi.mocked(libraryAPI.list).mockResolvedValue({
      items: [{ ...WORK, volume: "새 책 1", book_series: "new" }],
      works: [
        {
          series: "new",
          title: "새 책",
          volume_count: 1,
          allowed_count: 1,
          authority_grade: "R" as const,
          scope_search: true,
          scope_full_text: true,
          cover_url: null,
        },
      ],
    });
    show(LibraryPage());
    const pin = await screen.findByRole("button", { name: "새 책 즐겨찾기" });
    fireEvent.click(pin);
    expect(pin).toHaveAttribute("aria-pressed", "true");
    expect(JSON.parse(localStorage.getItem("hoondok:favorites") ?? "{}").works).toEqual([
      { series: "new", title: "새 책" },
    ]);
  });
  it("오류는 0건으로 가장하지 않고 재시도한다", async () => {
    vi.mocked(libraryAPI.list).mockRejectedValueOnce(new Error("down"));
    show(LibraryPage());
    fireEvent.click(await screen.findByRole("button", { name: "다시 시도" }));
    expect(await screen.findByRole("link", { name: /말씀 1권/ })).toBeInTheDocument();
  });
});
describe("말씀 검색", () => {
  it("검색 결과에서 인용 청크가 포함된 원문 구간으로 이동한다", async () => {
    show(await SearchPage({ searchParams: Promise.resolve({}) }));
    search("참사랑");
    expect(await screen.findByRole("link", { name: /참사랑 말씀/ })).toHaveAttribute(
      "href",
      wordsHref(WORK.volume, "chunk-21", "참사랑"),
    );
    expect(libraryAPI.search).toHaveBeenCalledWith("참사랑", expect.any(AbortSignal));
  });
  it("전체는 서버 순서와 태그를 유지하고 필터로 전환하면 해당 결과만 태그 없이 표시한다", async () => {
    const near = { ...RESULT, chunk_id: "near-1", display_text: "하나님의 사랑을 닮는 삶" };
    const hit2 = { ...RESULT, chunk_id: "hit-2", display_text: "참사랑의 길" };
    vi.mocked(libraryAPI.search).mockResolvedValue({ results: [near, RESULT, hit2] });
    show(await SearchPage({ searchParams: Promise.resolve({}) }));
    search("참사랑");
    const region = await screen.findByRole("region", { name: "검색 결과" });
    const view = within(region);
    const all = view.getByRole("button", { name: "전체 3" });
    expect(all).toHaveAttribute("aria-pressed", "true");
    expect(view.getAllByRole("link").map((a) => a.textContent)).toEqual([
      expect.stringContaining("의미"),
      expect.stringContaining("참사랑 말씀"),
      expect.stringContaining("참사랑의 길"),
    ]);
    expect(view.getAllByText("키워드")).toHaveLength(2);
    fireEvent.click(view.getByRole("button", { name: "의미 1" }));
    expect(view.getByRole("link")).toHaveTextContent(near.display_text);
    expect(view.queryByText("의미")).toBeNull();
    expect(region.querySelector("mark")).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "키워드 2" }));
    expect(view.getAllByRole("link")).toHaveLength(2);
    expect(view.queryByText("키워드")).toBeNull();
    fireEvent.click(all);
    expect(view.getAllByRole("link")).toHaveLength(3);
    expect(libraryAPI.search).toHaveBeenCalledTimes(1);
  });
  it("결과가 없는 필터는 비활성화하고 새 검색은 전체로 돌아간다", async () => {
    show(await SearchPage({ searchParams: Promise.resolve({}) }));
    search("참사랑");
    expect(await screen.findByRole("button", { name: "의미 0" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "키워드 1" }));
    search("축복");
    expect(await screen.findByRole("button", { name: "키워드 0" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "전체 1" })).toHaveAttribute("aria-pressed", "true");
  });
  it("검색만 허용된 결과는 원문 링크를 만들지 않는다", async () => {
    vi.mocked(libraryAPI.search).mockResolvedValue({ results: [{ ...RESULT, can_read_full_text: false }] });
    show(await SearchPage({ searchParams: Promise.resolve({}) }));
    search("참사랑");
    expect(await screen.findByText(/검색 인용만 허용/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /참사랑 말씀/ })).toBeNull();
  });
  it("0건과 장애를 구분하고 장애 때 입력을 보존한다", async () => {
    vi.mocked(libraryAPI.search).mockResolvedValueOnce({ results: [] }).mockRejectedValueOnce(new Error("down"));
    show(await SearchPage({ searchParams: Promise.resolve({}) }));
    search("없는말");
    expect(await screen.findByText("검색 결과가 없어요")).toBeInTheDocument();
    search("다른말");
    expect(await screen.findByText("검색하지 못했어요")).toBeInTheDocument();
    expect(screen.getByLabelText("말씀 검색")).toHaveValue("다른말");
  });
  it("분류 칩은 입력만 채우고 검색하지 않는다", async () => {
    show(await SearchPage({ searchParams: Promise.resolve({}) }));
    fireEvent.click(screen.getByRole("button", { name: "탕감복귀" }));
    expect(screen.getByLabelText("말씀 검색")).toHaveValue("탕감복귀");
    expect(libraryAPI.search).not.toHaveBeenCalled();
  });
});
describe("주소의 검색어", () => {
  it("/search?q= 로 열면 그 말로 바로 찾고 최근 검색에는 넣지 않는다", async () => {
    show(await SearchPage({ searchParams: Promise.resolve({ q: " 참사랑 " }) }));
    expect(screen.getByLabelText("말씀 검색")).toHaveValue("참사랑");
    expect(await screen.findByRole("link", { name: /참사랑 말씀/ })).toBeInTheDocument();
    expect(libraryAPI.search).toHaveBeenCalledWith("참사랑", expect.any(AbortSignal));
    expect(screen.queryByRole("heading", { name: "최근 검색" })).toBeNull();
  });
});
describe("머리글 제자리 검색", () => {
  it("헤더 검색 자리를 누르면 패널이 열리고 Enter 로 찾으며 ESC 로 닫고 초점을 돌려준다", async () => {
    show(<HoondokAppShell>본문</HoondokAppShell>);
    const pill = document.querySelector<HTMLButtonElement>(".nav__search");
    if (!pill) throw new Error("헤더 검색 자리가 없다");
    fireEvent.click(pill);
    const dialog = screen.getByRole("dialog", { name: "말씀 검색" });
    expect(document.querySelector("main")).toHaveAttribute("inert");
    const input = within(dialog).getByRole("searchbox", { name: "말씀 검색" });
    expect(input).toHaveFocus();
    // 타자마다 찾지 않는다
    fireEvent.change(input, { target: { value: "참사랑" } });
    expect(libraryAPI.search).not.toHaveBeenCalled();
    fireEvent.submit(input);
    expect(await within(dialog).findByRole("link", { name: /참사랑 말씀/ })).toBeInTheDocument();
    expect(libraryAPI.search).toHaveBeenCalledWith("참사랑", expect.any(AbortSignal));
    expect(within(dialog).getByRole("link", { name: /결과 페이지로 크게 보기/ })).toHaveAttribute(
      "href",
      `/search?q=${encodeURIComponent("참사랑")}`,
    );
    fireEvent.keyDown(input, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.querySelector("main")).not.toHaveAttribute("inert");
    await waitFor(() => expect(document.querySelector(".nav__search")).toHaveFocus());
  });
  it("초점이 대화상자 밖으로 빠져도 ESC 로 닫힌다", () => {
    show(<HoondokAppShell>본문</HoondokAppShell>);
    const pill = document.querySelector<HTMLButtonElement>(".nav__search");
    if (!pill) throw new Error("헤더 검색 자리가 없다");
    fireEvent.click(pill);
    expect(screen.getByRole("dialog", { name: "말씀 검색" })).toBeInTheDocument();
    // 패널 빈 곳을 누르거나 누른 버튼이 사라지면 초점이 body 로 간다
    (document.activeElement as HTMLElement | null)?.blur();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("모바일 돋보기는 기록 한 칸을 넣고 폰의 뒤로 가기로 검색 층을 닫는다", async () => {
    const pushState = vi.spyOn(window.history, "pushState");
    show(<HoondokAppShell>본문</HoondokAppShell>);
    fireEvent.click(
      within(document.querySelector(".appbar") as HTMLElement).getByRole("button", { name: "말씀 검색" }),
    );
    expect(pushState).toHaveBeenCalledWith({ hoondokSearch: true }, "");
    expect(screen.getByRole("dialog", { name: "말씀 검색" })).toHaveClass("hs--mobile");
    fireEvent.popState(window);
    expect(screen.queryByRole("dialog")).toBeNull();
    pushState.mockRestore();
  });
  it("모바일 검색 층은 손잡이를 마우스로 끌어 내리면 닫힌다", async () => {
    show(<HoondokAppShell>본문</HoondokAppShell>);
    fireEvent.click(
      within(document.querySelector(".appbar") as HTMLElement).getByRole("button", { name: "말씀 검색" }),
    );
    const dialog = screen.getByRole("dialog", { name: "말씀 검색" });
    vi.spyOn(dialog, "offsetHeight", "get").mockReturnValue(400);
    const grip = dialog.querySelector(".sheet__grip") as HTMLElement;
    const mouse = { bubbles: true, cancelable: true, button: 0, clientX: 100 };
    fireEvent(grip, new MouseEvent("pointerdown", { ...mouse, clientY: 50 }));
    fireEvent(grip, new MouseEvent("pointermove", { ...mouse, clientY: 70 }));
    fireEvent(grip, new MouseEvent("pointermove", { ...mouse, clientY: 300 }));
    expect(dialog.style.transform).toContain("translateY");
    fireEvent(grip, new MouseEvent("pointerup", { ...mouse, clientY: 300 }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});
describe("원문 읽기", () => {
  async function showWords() {
    return show(
      await WordsPage({
        params: Promise.resolve({ id: encodeURIComponent(WORK.volume) }),
        searchParams: Promise.resolve({ chunk_id: "chunk-21" }),
      }),
    );
  }
  it("원문 구간·앞뒤 구간을 보이고 결측 문구는 숨기며 열기만으로 완료하지 않는다", async () => {
    // "오늘 말씀 읽었습니다"는 공개 AI 요약이 있는 장에서만 보인다 — 이 구간을 요약이 있는 장 안에 둔다
    const chapter = { position: 1, level: 2, title: "1장 듣는 마음" };
    vi.mocked(libraryAPI.words).mockResolvedValue({ ...WORDS, section: chapter });
    vi.mocked(libraryAPI.sections).mockResolvedValue({
      volume: WORK.volume,
      sections: [{ ...chapter, start_chunk_index: 0, end_chunk_index: 40, spoken_on: null, place: null }],
    });
    vi.mocked(summariesAPI.list).mockResolvedValue([
      {
        id: "s1",
        content_right_id: "book",
        work_title: WORK.work_title,
        slug: "s1",
        group_title: "1장",
        position: 1,
        title: "듣는 마음",
        lead: "핵심",
        section_position: 1,
      },
    ] as never);
    await showWords();
    expect(await screen.findByText("둘째 구간의 본문")).toBeInTheDocument();
    expect(libraryAPI.words).toHaveBeenCalledWith(
      WORK.volume,
      1,
      { chunkId: "chunk-21", section: undefined },
      expect.any(AbortSignal),
    );
    for (const missing of ["화자 확인되지 않음", "날짜 확인되지 않음", "판본 확인되지 않음"])
      expect(screen.queryByText(missing)).toBeNull();
    expect(screen.getByRole("link", { name: /^다음 구간/ })).toHaveAttribute(
      "href",
      `${wordsHref(WORK.volume)}?page=3`,
    );
    expect(missionsAPI.complete).not.toHaveBeenCalled();
    // 오늘 훈독으로 가는 링크는 읽음을 남긴 뒤에만 보인다
    expect(screen.queryByRole("link", { name: "오늘 훈독" })).toBeNull();
    // 그날 첫 기록 전에는 기록 칸이 다음 구간보다 먼저 크게 보인다(한 번 누르기)
    const button = await screen.findByRole("button", { name: "오늘 말씀 읽었습니다" });
    const next = screen.getByRole("link", { name: /^다음 구간/ });
    expect(button.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    // 비로그인은 기록 전에 로그인 여부를 묻는다
    fireEvent.click(await screen.findByRole("button", { name: "이번엔 그냥 마칠게요" }));
    expect(await screen.findByText("오늘 말씀 읽기를 마쳤어요")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "오늘 훈독" })).toHaveAttribute("href", "/");
    // 기록한 뒤에는 다음 구간이 먼저다
    const done = screen.getByText("오늘 말씀 읽기를 마쳤어요");
    expect(
      screen.getByRole("link", { name: /^다음 구간/ }).compareDocumentPosition(done) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(localStorage.getItem("hoondok:pending:study")).not.toBeNull();
    expect(localStorage.getItem("hoondok:pending:read")).toBeNull();
  });
  it("앱바 제목과 겹치는 저작물 제목을 본문에서 반복하지 않는다", async () => {
    const same = { ...WORDS, volume: "말씀선집 001권", work_title: "말씀선집 001권" };
    vi.mocked(libraryAPI.words).mockResolvedValue(same);
    show(
      await WordsPage({
        params: Promise.resolve({ id: encodeURIComponent(same.volume) }),
        searchParams: Promise.resolve({}),
      }),
    );
    await screen.findByText("둘째 구간의 본문");
    // 목차 제목 1회뿐 — 앱바 h1(titleSource: "work") 와 중복되던 lede h2·출처 줄 volume 은 사라진다
    expect(screen.getAllByText("말씀선집 001권")).toHaveLength(1);
  });
  it("URL 경계에서 한 번만 복원해 한글·공백·퍼센트가 포함된 volume 을 보존한다", async () => {
    const volume = "말씀 100% %20권";
    show(
      await WordsPage({
        params: Promise.resolve({ id: encodeURIComponent(volume) }),
        searchParams: Promise.resolve({}),
      }),
    );
    await screen.findByText("둘째 구간의 본문");
    expect(libraryAPI.words).toHaveBeenCalledWith(
      volume,
      1,
      { chunkId: undefined, section: undefined },
      expect.any(AbortSignal),
    );
  });
  it("깨진 퍼센트 인코딩은 API 로 보내지 않고 404 다", async () => {
    await expect(
      WordsPage({ params: Promise.resolve({ id: "%broken" }), searchParams: Promise.resolve({}) }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
    expect(libraryAPI.words).not.toHaveBeenCalled();
  });
  it("실제 저작물 제목을 앱바에 반영하고 단락 묶음 목록을 링크로 제공한다", async () => {
    pathname = `/words/${encodeURIComponent(WORK.volume)}`;
    show(
      <HoondokAppShell>
        {
          await WordsPage({
            params: Promise.resolve({ id: encodeURIComponent(WORK.volume) }),
            searchParams: Promise.resolve({ page: "2" }),
          })
        }
      </HoondokAppShell>,
    );
    expect(await screen.findByRole("heading", { level: 1, name: WORK.work_title })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "단락 1~20" })).toHaveAttribute("href", `${wordsHref(WORK.volume)}?at=0`);
    expect(screen.getByRole("link", { name: "단락 21~40" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "단락 41~41" })).toHaveAttribute("href", `${wordsHref(WORK.volume)}?at=40`);
    expect(JSON.parse(localStorage.getItem("hoondok:read:last") ?? "null")).toEqual({
      volume: WORK.volume,
      chunk_index: 20,
      at: expect.any(Number),
    });
  });
  it("권리 철회 404 는 편성이나 예시 본문으로 대체하지 않는다", async () => {
    vi.mocked(libraryAPI.words).mockRejectedValue(new ApiError(404, { message: "not found" }));
    await showWords();
    expect(await screen.findByText("이 원문을 열 수 없어요")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "오늘 말씀 읽음으로 기록" })).toBeNull();
    expect(screen.getByRole("link", { name: "서고로 돌아가기" })).toBeInTheDocument();
  });
});
