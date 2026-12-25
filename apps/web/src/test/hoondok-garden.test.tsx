import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ApiError } from "@truewords/api-client-ts";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/garden",
}));
vi.mock("@/features/identity/api", () => ({
  identityAPI: { signup: vi.fn(), login: vi.fn(), logout: vi.fn(), me: vi.fn() },
}));
vi.mock("@/features/hoondok/missions-api", () => ({
  missionsAPI: { complete: vi.fn(), summary: vi.fn() },
}));
vi.mock("@/features/hoondok/history-api", () => ({ historyAPI: { month: vi.fn() } }));
vi.mock("@/features/hoondok/note/notes-api", () => ({ notesAPI: { list: vi.fn() } }));
vi.mock("@/features/hoondok/weekly/api", () => ({
  weeklyAPI: { get: vi.fn(), put: vi.fn(), pin: vi.fn(), list: vi.fn() },
}));
// 정원 '나의 기록' 섹션(C1)의 표시 목록 — 이 파일은 달력·지난 주들·정성만 보므로 빈 목록으로 둔다(실제 fetch 0)
vi.mock("@/features/hoondok/library/api", async (original) => ({
  ...(await original<object>()),
  libraryAPI: { highlights: vi.fn().mockResolvedValue({ items: [] }) },
}));
vi.mock("@/features/hoondok/jeongseong-api", () => ({
  jeongseongAPI: {
    current: vi.fn(),
    create: vi.fn(),
    abandon: vi.fn(),
    closings: { list: vi.fn(async () => ({ items: [] })), get: vi.fn(), save: vi.fn() },
  },
}));

import { GardenScreen } from "@/features/hoondok/garden/components/garden-screen";
import { historyAPI } from "@/features/hoondok/history-api";
import type { JeongseongPeriodResponse } from "@/features/hoondok/jeongseong-api";
import { jeongseongAPI } from "@/features/hoondok/jeongseong-api";
import { missionsAPI } from "@/features/hoondok/missions-api";
import { notesAPI } from "@/features/hoondok/note/notes-api";
import { type WeeklyBookmarkWeek, weeklyAPI } from "@/features/hoondok/weekly/api";
import { identityAPI } from "@/features/identity/api";

const USER = { id: "u1", email: "a@b.c", display_name: "효진" };

const PAST_WEEK: WeeklyBookmarkWeek = {
  week_start: "2026-08-30",
  card: {
    id: "c1",
    text: "사랑은 주고 잊어버리는 것입니다.",
    source_label: "천성경 1권",
    work_title: "천성경",
    volume: "1",
    chunk_id: "chunk-1",
    chunk_index: 0,
    topic: null,
    can_read_full_text: false,
  },
  basis: "general",
  opened: true,
  pinned: true,
  pinned_on: "2026-09-06",
  lines: [{ open_date: "2026-09-01", text: "먼저 사랑하라", work_title: "천성경" }],
  star_dates: ["2026-09-01"],
};
const OLDER_WEEK: WeeklyBookmarkWeek = { ...PAST_WEEK, week_start: "2026-08-23", lines: [], star_dates: [] };

const PERIOD: JeongseongPeriodResponse = {
  id: "p1",
  topic: "가정의 화목",
  resolution: null,
  duration_days: 21,
  started_on: "2026-09-04",
  reminder_time: null,
  status: "active",
  // 7일차(21 - 14)에 읽은 날은 5일 — 일차와 읽은 날을 일부러 다르게 둬 화면이 done 기준 값을 쓰면 잡히게 한다
  progress: { end_on: "2026-09-24", done_days: 5, missed_days: 1, remaining_days: 14, percent: 24, state: "active" },
};

function wrap(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function loggedOut() {
  vi.mocked(identityAPI.me).mockRejectedValue(new ApiError(401, { message: "x" }));
}

function loggedIn(period: JeongseongPeriodResponse | null = PERIOD) {
  vi.mocked(identityAPI.me).mockResolvedValue({ user: USER });
  vi.mocked(weeklyAPI.list).mockResolvedValue({ items: [PAST_WEEK], next_before: null });
  vi.mocked(jeongseongAPI.current).mockResolvedValue({ period });
}

function renderGarden() {
  return render(wrap(<GardenScreen />));
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});

describe("GardenScreen 비로그인", () => {
  it("안내 카드 + 온보딩 링크(returnTo=/garden)만 보이고 기록 API 를 부르지 않는다", async () => {
    loggedOut();
    renderGarden();

    expect(
      await screen.findByRole("heading", { name: "로그인하면 훈독 기록과 정성을 볼 수 있어요" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "로그인하고 기록 보기" })).toHaveAttribute(
      "href",
      "/onboarding?returnTo=%2Fgarden",
    );
    expect(missionsAPI.summary).not.toHaveBeenCalled();
    expect(historyAPI.month).not.toHaveBeenCalled();
    expect(weeklyAPI.list).not.toHaveBeenCalled();
    expect(jeongseongAPI.current).not.toHaveBeenCalled();
  });
});

describe("GardenScreen 비로그인 아이콘", () => {
  it("빈 안내에 자라남 비유(새싹) 아이콘을 쓰지 않는다(D8)", async () => {
    loggedOut();
    const { container } = renderGarden();
    await screen.findByRole("heading", { name: "로그인하면 훈독 기록과 정성을 볼 수 있어요" });
    expect(container.querySelector(".lucide-sprout")).toBeNull();
  });
});

describe("GardenScreen 로그인", () => {
  it("최신 구절부터 보고, 한 주를 펼치면 출처와 켜진 별만 나온다", async () => {
    loggedIn();
    const { container } = renderGarden();
    await screen.findByRole("heading", { name: "지난 주들" });
    expect(weeklyAPI.list).toHaveBeenCalledWith(null);
    expect(screen.getByRole("button", { name: /8월 30일 – 9월 5일$/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "9월 1일 화요일" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("먼저 사랑하라")).toBeInTheDocument();
    expect(screen.queryByText("사랑은 주고 잊어버리는 것입니다.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "한 주 펼치기" }));
    const sheet = within(screen.getByRole("dialog", { name: /8월 30일 – 9월 5일$/ }));
    const card = sheet.getByRole("article", { name: "그 주 말씀 카드" });
    expect(card).toHaveTextContent("사랑은 주고 잊어버리는 것입니다.");
    expect(card).toHaveTextContent("천성경 1권");
    expect(sheet.getByRole("img", { name: "그 주 별자리: 화요일" })).toBeInTheDocument();
    const lines = sheet.getByRole("list", { name: /8월 30일 – 9월 5일 엮인 줄$/ });
    expect(lines).toHaveTextContent("9월 1일 화요일");
    expect(lines).toHaveTextContent("먼저 사랑하라");
    expect(screen.queryByText("누적일")).toBeNull();
    expect(screen.queryByText(/연속/)).toBeNull();
    expect(container.querySelectorAll(".gd-cal__day")).toHaveLength(0);
    expect(missionsAPI.summary).not.toHaveBeenCalled();
    expect(historyAPI.month).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "더 보기" })).toBeNull();
  });

  it("공개 카드가 없는 주는 사진을 두지 않고 구절 없는 별을 골라도 전날 구절을 남기지 않는다", async () => {
    loggedIn();
    vi.mocked(weeklyAPI.list).mockResolvedValue({
      items: [{ ...PAST_WEEK, card: null, star_dates: ["2026-09-01", "2026-09-03"] }, OLDER_WEEK],
      next_before: null,
    });
    const { container } = renderGarden();
    await screen.findByText("먼저 사랑하라");
    expect(container.querySelector(".gd-cover")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "9월 3일 목요일" }));
    expect(screen.queryByText("먼저 사랑하라")).toBeNull();
    expect(screen.getByText("이날은 훈독을 마친 별이 남아 있어요.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "한 주 펼치기" }));
    const detail = within(screen.getByRole("dialog"));
    expect(detail.queryByRole("article")).toBeNull();
    expect(detail.getByRole("img", { name: "그 주 별자리: 화·목요일" })).toBeInTheDocument();
    fireEvent.click(detail.getByRole("button", { name: "닫기" }));
    fireEvent.click(screen.getByRole("button", { name: "더 오래된 주" }));
    expect(screen.getByText("사랑은 주고 잊어버리는 것입니다.")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "훈독한 날의 별" })).toBeNull();
    expect(screen.getByRole("button", { name: "더 오래된 주" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "더 최근 주" }));
    expect(screen.getByText("먼저 사랑하라")).toBeInTheDocument();
  });

  it("하늘에서 가로로 밀면 한 주씩 움직이고 세로 스크롤·확대·끝 주는 그대로 둔다", async () => {
    loggedIn();
    vi.mocked(weeklyAPI.list).mockResolvedValue({ items: [PAST_WEEK, OLDER_WEEK], next_before: null });
    renderGarden();
    const sky = await screen.findByRole("group", { name: "훈독한 날의 별" });
    const start = { clientX: 100, clientY: 160 };
    const right = { clientX: 200, clientY: 165 };
    fireEvent.touchStart(sky, { touches: [start] });
    fireEvent.touchEnd(sky, { changedTouches: [{ clientX: 190, clientY: 290 }] });
    fireEvent.touchStart(sky, { touches: [start, right] });
    fireEvent.touchEnd(sky, { changedTouches: [right] });
    expect(screen.getByText("먼저 사랑하라")).toBeInTheDocument();

    fireEvent.touchStart(sky, { touches: [start] });
    fireEvent.touchEnd(sky, { changedTouches: [right] });
    const older = screen.getByRole("button", { name: /8월 23일 – 29일$/ });
    fireEvent.touchStart(older, { touches: [start] });
    fireEvent.touchEnd(older, { changedTouches: [right] });
    expect(weeklyAPI.list).toHaveBeenCalledTimes(1);
    fireEvent.touchStart(older, { touches: [right] });
    fireEvent.touchEnd(older, { changedTouches: [start] });
    expect(screen.getByText("먼저 사랑하라")).toBeInTheDocument();
  });

  it("내가 쓴 한 줄을 열 때만 해당 주의 일요일부터 토요일까지 직접 쓴 글을 모은다", async () => {
    loggedIn();
    const note = (date: string, text: string) => ({
      id: date,
      kind: "daily" as const,
      note_date: date,
      text,
      card_id: null,
      created_at: "2026-09-01T01:00:00Z",
      updated_at: "2026-09-01T01:00:00Z",
    });
    vi.mocked(notesAPI.list).mockResolvedValue({
      items: [note("2026-09-05", "토요일 글"), note("2026-08-30", "일요일 글"), note("2026-08-29", "이전 주 글")],
      next_before: null,
    });
    renderGarden();
    fireEvent.click(await screen.findByRole("button", { name: "한 주 펼치기" }));
    expect(notesAPI.list).not.toHaveBeenCalled();
    const open = screen.getByRole("button", { name: /이 주에 내가 쓴 한 줄/ });
    fireEvent.click(open);
    const notes = await screen.findByRole("list", { name: "이 주에 적은 오늘의 한 줄" });
    expect(notesAPI.list).toHaveBeenCalledWith("daily", "2026-09-06", 7);
    expect(notes).toHaveTextContent(/일요일 글.*토요일 글/);
    expect(notes).not.toHaveTextContent("이전 주 글");
    expect(screen.getByRole("link", { name: "나의 한 줄 전체 보기" })).toHaveAttribute("href", "/records/notes");
    fireEvent.click(open);
    expect(screen.queryByText("토요일 글")).toBeNull();
  });

  it("기록이 없어도 공개된 말씀 카드 탭 셋으로 바로 갈 수 있다", async () => {
    vi.stubEnv("NEXT_PUBLIC_HOONDOK_CARDS", "1");
    try {
      loggedIn();
      vi.mocked(weeklyAPI.list).mockResolvedValue({ items: [], next_before: null });
      renderGarden();
      const nav = within(await screen.findByRole("navigation", { name: "말씀 카드 바로가기" }));
      expect(nav.getByRole("link", { name: "책장" })).toHaveAttribute("href", "/bookmarks");
      expect(nav.getByRole("link", { name: "모음" })).toHaveAttribute("href", "/bookmarks?filter=collections");
      expect(nav.getByRole("link", { name: "내 카드" })).toHaveAttribute("href", "/bookmarks?filter=shared");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("꽂힌 주가 없으면 오늘 훈독으로 안내하고, 다음 쪽이 있으면 '더 보기' 로 이어 읽는다", async () => {
    loggedIn();
    vi.mocked(weeklyAPI.list)
      .mockResolvedValueOnce({ items: [], next_before: null })
      .mockResolvedValue({ items: [OLDER_WEEK], next_before: null });
    const { unmount } = renderGarden();
    expect(await screen.findByText("한 주를 마치면 그 주의 말씀 카드와 엮인 줄이 여기에 꽂혀요.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "오늘 훈독 보기" })).toHaveAttribute("href", "/");
    unmount();

    vi.mocked(weeklyAPI.list)
      .mockResolvedValueOnce({ items: [PAST_WEEK], next_before: "2026-08-30" })
      .mockResolvedValue({ items: [OLDER_WEEK], next_before: null });
    renderGarden();
    fireEvent.click(await screen.findByRole("button", { name: /8월 30일 – 9월 5일$/ }));
    expect(screen.getByText("9월 6일에 꽂아 두었어요")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "더 보기" }));
    const older = await screen.findByRole("button", { name: /2026년 8월 23일 – 29일/ });
    expect(weeklyAPI.list).toHaveBeenLastCalledWith("2026-08-30");
    expect(screen.queryByRole("button", { name: "더 보기" })).toBeNull();
    fireEvent.click(older);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: /8월 23일 – 29일$/ })).toBeInTheDocument();
  });

  it("불러오는 동안 실제 카드 높이의 자리 지킴을 둔다 — 글자 한 줄이 아니다", async () => {
    loggedIn();
    const { container } = renderGarden();

    const loading = screen.getByRole("status", { name: "기록을 불러오는 중" });
    expect(loading).toHaveAttribute("aria-busy", "true");
    // 지난 주들 · 정성 두 카드 자리 (DES §1.5 loading)
    expect(container.querySelectorAll(".skeleton")).toHaveLength(2);

    await screen.findByRole("heading", { name: "지난 주들" });
    expect(screen.queryByRole("status", { name: "기록을 불러오는 중" })).toBeNull();
  });

  it("진행 중인 정성이 없으면 '시작' 링크가 홈 시작 시트로 간다", async () => {
    loggedIn(null);
    renderGarden();

    expect(await screen.findByText("지금 하는 정성이 없어요")).toBeInTheDocument();
    expect(screen.getByText("정성 동안 이번 주 말씀 카드가 이 마음에 맞춰 와요")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "정성 시작하기" })).toHaveAttribute("href", "/?sheet=jeongseong&back=1");
  });

  it("진행 중인 정성은 주제 · N일 중 M일째(날짜 기준) · 시작일을 적고 정성 살펴보기로 간다", async () => {
    loggedIn();
    renderGarden();

    const row = await screen.findByRole("link", { name: /지금 하는 정성/ });
    expect(row).toHaveAttribute("href", "/jeongseong");
    // 7일차(21 - 14) — 읽은 날(5)이 아니다
    expect(row).toHaveTextContent("가정의 화목 · 21일 중 7일째 · 9월 4일(금)에 시작");
    for (const banned of ["진행한 날", "%", "받은 말씀 카드"]) expect(row).not.toHaveTextContent(banned);
  });

  it("시작 전 정성은 '곧 시작할 정성 · M월 D일(요일)부터 시작해요' 만 단다", async () => {
    loggedIn({
      ...PERIOD,
      started_on: "2026-09-13",
      progress: { ...PERIOD.progress, state: "upcoming", done_days: 0, percent: 0, remaining_days: 23 },
    });
    renderGarden();

    const row = await screen.findByRole("link", { name: /곧 시작할 정성/ });
    expect(row).toHaveTextContent("가정의 화목 · 9월 13일(일)부터 시작해요");
    expect(screen.queryByText(/남았어요|일째/)).toBeNull();
  });

  it("'마친 정성' 묶음에 마친 정성을 모두 한 줄씩(N일 정성 · 기간 · 마음 · 한 줄) 두고 상세로 간다", async () => {
    loggedIn();
    const closed = [
      {
        period_id: "a",
        topic: "가정의 화목",
        duration_days: 21,
        started_on: "2026-08-01",
        ended_on: "2026-08-21",
        closed_on: "2026-08-21",
        note: "조금 더 다정해졌어요",
      },
      {
        period_id: "b",
        topic: "가정의 화목",
        duration_days: 7,
        started_on: "2026-07-01",
        ended_on: "2026-07-07",
        closed_on: "2026-07-07",
        note: "",
      },
      {
        period_id: "c",
        topic: "가정의 화목",
        duration_days: 7,
        started_on: "2026-06-01",
        ended_on: "2026-06-07",
        closed_on: "2026-06-07",
        note: "",
      },
    ];
    vi.mocked(jeongseongAPI.closings.list).mockResolvedValue({ items: closed });
    renderGarden();

    expect(await screen.findByRole("heading", { name: "마친 정성" })).toBeInTheDocument();
    const rows = screen.getAllByRole("link", { name: /일 정성 ·/ });
    expect(rows.map((row) => row.getAttribute("href"))).toEqual([
      "/garden/jeongseong/a",
      "/garden/jeongseong/b",
      "/garden/jeongseong/c",
    ]);
    expect(rows[0]).toHaveTextContent("21일 정성 · 8월 1일 ~ 21일");
    expect(rows[0]).toHaveTextContent("가정의 화목");
    expect(rows[0]).toHaveTextContent("“조금 더 다정해졌어요”");
    // 해마다 묶은 목록 입구는 그대로
    expect(screen.getByRole("link", { name: "해마다 보기" })).toHaveAttribute("href", "/garden/jeongseong");
    // 지금 하는 정성은 '정성' 묶음 자리에 그대로
    expect(screen.getByRole("link", { name: /지금 하는 정성/ })).toHaveAttribute("href", "/jeongseong");
  });

  it("주간 기록이 실패해도 모아 보기를 열 수 있고 다시 시도해 복구한다", async () => {
    loggedIn();
    vi.mocked(weeklyAPI.list).mockRejectedValue(new ApiError(500, { message: "boom" }));
    const { container } = renderGarden();

    // useWeeklyHistory 는 retry: 1 이라 첫 실패 뒤 한 번 더 시도한다 — 기본 1s 대기로는 짧다
    expect(
      await screen.findByRole("heading", { name: "기록을 불러오지 못했어요" }, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(container.querySelector(".gd-week")).toBeNull();
    expect(screen.getByRole("link", { name: "지난 훈독" })).toHaveAttribute("href", "/garden/past");

    vi.mocked(weeklyAPI.list).mockResolvedValue({ items: [PAST_WEEK], next_before: null });
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "지난 주들" })).toBeInTheDocument());
  });
});
