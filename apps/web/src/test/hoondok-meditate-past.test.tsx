import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ApiError } from "@truewords/api-client-ts";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// 지난 훈독 목록·하루 보기·빈 상태 (SCR-PWA 지난 훈독).
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/garden/past",
}));
vi.mock("@/features/identity/api", () => ({
  identityAPI: { signup: vi.fn(), login: vi.fn(), logout: vi.fn(), me: vi.fn() },
}));
vi.mock("@/features/hoondok/meditate/api", async (original) => ({
  ...(await original<object>()),
  pastAPI: { list: vi.fn(), day: vi.fn() },
}));

vi.mock("@/features/hoondok/note/notes-api", () => ({ notesAPI: { list: vi.fn() } }));

import { pastAPI } from "@/features/hoondok/meditate/api";
import { PastDayScreen, PastListScreen } from "@/features/hoondok/meditate/components/past-screens";
import { notesAPI } from "@/features/hoondok/note/notes-api";
import { identityAPI } from "@/features/identity/api";

const USER = { id: "u1", email: "a@b.c", display_name: "효진" };

function wrap(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function loggedIn() {
  vi.mocked(identityAPI.me).mockResolvedValue({ user: USER });
}
function loggedOut() {
  vi.mocked(identityAPI.me).mockRejectedValue(new ApiError(401, { message: "로그인이 필요합니다" }));
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(notesAPI.list).mockResolvedValue({ items: [], next_before: null });
});

describe("지난 훈독 목록", () => {
  it("달별로 묶고 행마다 날짜·제목·남긴 종류를 보이며, 다음 쪽이 있으면 더 보기로 이어 부른다", async () => {
    loggedIn();
    vi.mocked(pastAPI.list)
      .mockResolvedValueOnce({
        items: [
          { open_date: "2026-12-14", headline: "참사랑의 길", kinds: ["prayer", "underline", "note"] },
          { open_date: "2026-11-30", headline: null, kinds: [] },
        ],
        next_before: "2026-11-30",
      })
      .mockResolvedValueOnce({
        items: [{ open_date: "2025-12-01", headline: "지난해의 날", kinds: ["practice"] }],
        next_before: null,
      });
    render(wrap(<PastListScreen />));

    expect(await screen.findByRole("heading", { name: "12월" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "11월" })).toBeInTheDocument();
    const row = screen.getByRole("link", { name: /참사랑의 길/ });
    expect(row).toHaveAttribute("href", "/garden/past/2026-12-14");
    expect(within(row).getByText("14일 (월)")).toBeInTheDocument();
    // 종류는 정해진 순서(밑줄·적은 글·실천·기도)로 — 수를 세지 않는다
    expect(within(row).getByText("밑줄 · 적은 글 · 기도")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /네 단계 훈독/ })).toHaveAttribute("href", "/garden/past/2026-11-30");
    expect(pastAPI.list).toHaveBeenCalledWith(null);

    fireEvent.click(screen.getByRole("button", { name: "더 보기" }));
    // 해가 다른 달은 연도를 붙인다
    expect(await screen.findByRole("heading", { name: "2025년 12월" })).toBeInTheDocument();
    expect(pastAPI.list).toHaveBeenLastCalledWith("2026-11-30");
    expect(screen.queryByRole("button", { name: "더 보기" })).toBeNull();
  });

  it("남은 날이 없으면 빈 상태와 오늘 훈독으로 가는 길을 둔다", async () => {
    loggedIn();
    vi.mocked(pastAPI.list).mockResolvedValue({ items: [], next_before: null });
    render(wrap(<PastListScreen />));
    expect(await screen.findByRole("heading", { name: "아직 남은 훈독이 없어요" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "오늘 훈독 하러 가기" })).toHaveAttribute("href", "/meditate");
    expect(screen.queryByRole("button", { name: "더 보기" })).toBeNull();
  });

  it("불러오지 못하면 다시 시도를 둔다", async () => {
    loggedIn();
    vi.mocked(pastAPI.list)
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValue({ items: [], next_before: null });
    render(wrap(<PastListScreen />));
    expect(await screen.findByRole("heading", { name: "기록을 불러오지 못했어요" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(await screen.findByRole("heading", { name: "아직 남은 훈독이 없어요" })).toBeInTheDocument();
  });

  it("비로그인은 부르지 않고 로그인 안내(돌아올 곳 /garden/past)만 둔다", async () => {
    loggedOut();
    render(wrap(<PastListScreen />));
    expect(await screen.findByRole("heading", { name: "로그인하면 지난 훈독을 볼 수 있어요" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "시작하기" })).toHaveAttribute(
      "href",
      "/onboarding?returnTo=%2Fgarden%2Fpast",
    );
    expect(pastAPI.list).not.toHaveBeenCalled();
  });
});

describe("지난 훈독 하루 보기", () => {
  const DAY = {
    open_date: "2026-12-14",
    headline: "참사랑의 길",
    source_label: "천성경 1편",
    underlines: ["밑줄 하나", "밑줄 둘"],
    choice_label: null,
    note: null,
    practice: "먼저 인사하기",
    practice_note: null,
    prayed: true,
    reread_href: "/words/abc",
  };

  it("내용이 있는 묶음만 그리고, 안전한 다시 보기 링크를 둔다", async () => {
    loggedIn();
    vi.mocked(pastAPI.day).mockResolvedValue(DAY);
    render(wrap(<PastDayScreen date="2026-12-14" />));

    expect(await screen.findByRole("heading", { name: "12월 14일 (월)" })).toBeInTheDocument();
    expect(screen.getByText("참사랑의 길")).toBeInTheDocument();
    expect(screen.getByText("천성경 1편")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "내가 그은 밑줄" })).toBeInTheDocument();
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["밑줄 하나", "밑줄 둘"]);
    // 고른 해설·적은 글이 없으면 그 묶음을 숨긴다
    expect(screen.queryByRole("heading", { name: "고른 해설과 적은 한 줄" })).toBeNull();
    expect(screen.getByText("먼저 인사하기")).toBeInTheDocument();
    expect(screen.getByText("기도했어요")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "이날 말씀 다시 보기" })).toHaveAttribute("href", "/words/abc");
    expect(pastAPI.day).toHaveBeenCalledWith("2026-12-14");
  });

  it("다른 곳으로 가는 다시 보기 주소와 빈 묶음은 그리지 않는다", async () => {
    loggedIn();
    vi.mocked(pastAPI.day).mockResolvedValue({
      ...DAY,
      underlines: [],
      practice: null,
      prayed: false,
      choice_label: "해설 2",
      note: "적은 한 줄",
      reread_href: "//evil.example/x",
    });
    render(wrap(<PastDayScreen date="2026-12-14" />));

    expect(await screen.findByText("적은 한 줄")).toBeInTheDocument();
    expect(screen.getByText("해설 2")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "내가 그은 밑줄" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "오늘 해 볼 작은 실천" })).toBeNull();
    expect(screen.queryByText("기도했어요")).toBeNull();
    expect(screen.queryByRole("link", { name: "이날 말씀 다시 보기" })).toBeNull();
  });

  it("고른 실천에 덧붙인 글과 그날 적은 오늘의 한 줄을 함께 보인다", async () => {
    loggedIn();
    vi.mocked(pastAPI.day).mockResolvedValue({ ...DAY, practice_note: "점심에 어머니께 전화" });
    vi.mocked(notesAPI.list).mockResolvedValue({
      items: [
        {
          id: "n1",
          kind: "daily",
          note_date: "2026-12-14",
          text: "먼저 듣는 하루",
          card_id: null,
          created_at: "2026-12-14T00:00:00Z",
          updated_at: "2026-12-14T00:00:00Z",
        },
      ],
      next_before: null,
    });
    render(wrap(<PastDayScreen date="2026-12-14" />));

    expect(await screen.findByText("점심에 어머니께 전화")).toBeInTheDocument();
    expect(screen.getByText("먼저 인사하기")).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "오늘의 한 줄" })).toBeInTheDocument();
    expect(screen.getByText("먼저 듣는 하루")).toBeInTheDocument();
  });

  it("오늘의 한 줄을 못 읽으면 그 묶음만 빼고 하루를 보인다", async () => {
    loggedIn();
    vi.mocked(pastAPI.day).mockResolvedValue(DAY);
    vi.mocked(notesAPI.list).mockRejectedValue(new Error("down"));
    render(wrap(<PastDayScreen date="2026-12-14" />));

    expect(await screen.findByText("먼저 인사하기")).toBeInTheDocument();
    await waitFor(() => expect(notesAPI.list).toHaveBeenCalled());
    expect(screen.queryByRole("heading", { name: "오늘의 한 줄" })).toBeNull();
  });

  it("서버가 404 면 없는 날 안내와 목록으로 가는 길을 둔다", async () => {
    loggedIn();
    vi.mocked(pastAPI.day).mockRejectedValue(new ApiError(404, { message: "없음" }));
    render(wrap(<PastDayScreen date="2026-12-13" />));
    expect(await screen.findByRole("heading", { name: "이날 남은 훈독이 없어요" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "지난 훈독 목록" })).toHaveAttribute("href", "/garden/past");
  });

  it("형식이 틀린 날짜는 부르지 않는다", async () => {
    loggedIn();
    render(wrap(<PastDayScreen date="2026-02-30" />));
    expect(screen.getByRole("heading", { name: "이날 남은 훈독이 없어요" })).toBeInTheDocument();
    await waitFor(() => expect(identityAPI.me).toHaveBeenCalled());
    expect(pastAPI.day).not.toHaveBeenCalled();
  });
});
