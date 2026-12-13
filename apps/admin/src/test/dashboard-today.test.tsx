import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HoondokTodayStats } from "@/features/hoondok/stats-api";

const fetchAPI = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api", async () => ({
  ...(await vi.importActual<typeof import("@/lib/api")>("@/lib/api")),
  fetchAPI,
}));

import DashboardPage from "@/app/(dashboard)/dashboard/page";
import { todayStatsKey } from "@/features/hoondok/stats-api";

const DAYS = ["2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09"];

function stats(overrides: Partial<HoondokTodayStats> = {}): HoondokTodayStats {
  return {
    date: "2026-12-03",
    generated_at: "2026-12-03T00:00:00Z",
    checks: {
      ai_daily: { status: "published", title: "참사랑의 길", location_label: "제1편 1장 1절" },
      card: { status: "rotation", active_count: 12 },
      push: { sent_today: 40, failing: 0, enabled_users: 55 },
    },
    week: DAYS.map((date, i) => ({ date, ai_daily: i < 2 ? "ready" : "empty", card: i === 1 ? "pinned" : "rotation" })),
    queue: {
      ai_daily_failed: 1,
      ai_daily_empty_days: 5,
      questions_pending: 3,
      summaries_in_review: 0,
      rights_pending: 0,
      ingest_failed: 0,
    },
    today: {
      read_users: { today: 21, yesterday: 18 },
      ai_questions: { today: 9, yesterday: 9 },
      jeongseong: { total: 6, by_duration: { "7": 2, "21": 3, "40": 1 } },
    },
    ...overrides,
  };
}

function renderPage(client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  render(
    <QueryClientProvider client={client}>
      <DashboardPage />
    </QueryClientProvider>,
  );
  return client;
}

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe("오늘 운영", () => {
  it("송출 점검·7일 띠·지표를 한 요청으로 보여 준다", async () => {
    fetchAPI.mockResolvedValue(stats());
    renderPage();
    expect(await screen.findByText("참사랑의 길")).toBeInTheDocument();
    expect(fetchAPI).toHaveBeenCalledWith("/admin/hoondok/stats/today");
    expect(screen.getByText("편성됨")).toBeInTheDocument();
    expect(screen.getByText("순환 카드")).toBeInTheDocument();
    expect(screen.getByText("오늘 40개 기기에 보냄")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "오늘 훈독 지표" })).getByText("55명")).toBeInTheDocument();
    expect(screen.getByText("어제보다 +3")).toBeInTheDocument();
    expect(screen.getByText("어제와 같음")).toBeInTheDocument();
    expect(screen.getByText("7일 2 · 21일 3 · 40일 1")).toBeInTheDocument();
    // 같은 달의 다른 빈 날을 실수로 편성하지 않도록 선택한 날짜까지 전달한다.
    const fill = screen.getByRole("link", { name: "12/5 (토) AI 훈독 편성하기" });
    expect(fill).toHaveAttribute("href", "/hoondok/ai-daily?date=2026-12-05");
  });

  it("오늘 글이 없거나 권리가 빠지면 경고로 알린다", async () => {
    fetchAPI.mockResolvedValue(
      stats({
        checks: {
          ai_daily: { status: "missing", title: null, location_label: null },
          card: { status: "none", active_count: 0 },
          push: { sent_today: 0, failing: 4, enabled_users: 55 },
        },
      }),
    );
    renderPage();
    expect(await screen.findByText("오늘 글 없음")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "AI 훈독 편성하기" })).toHaveAttribute(
      "href",
      "/hoondok/ai-daily?date=2026-12-03",
    );
    expect(screen.getByText("활성 카드 없음")).toBeInTheDocument();
    expect(screen.getByText("실패 4")).toBeInTheDocument();
  });

  it("처리 대기는 0건 항목을 접어 두고 펼칠 수 있다", async () => {
    fetchAPI.mockResolvedValue(stats());
    renderPage();
    await screen.findByText("참사랑의 길");
    const queue = within(screen.getByText("처리 대기").closest("section") as HTMLElement);
    expect(queue.getByRole("link", { name: /AI 훈독 생성 실패/ })).toHaveAttribute("href", "/hoondok/ai-daily");
    expect(queue.getByRole("link", { name: /추천 질문 검수 대기/ })).toHaveAttribute("href", "/hoondok/questions");
    expect(queue.getByRole("link", { name: /AI 훈독 7일 중 편성 빈 날/ })).toHaveAttribute("href", "/hoondok/ai-daily");
    expect(queue.queryByText("훈독 권리 확인 대기")).not.toBeInTheDocument();
    await userEvent.setup().click(queue.getByRole("button", { name: "0건 항목 3개 보기" }));
    expect(queue.getByText("훈독 권리 확인 대기")).toBeInTheDocument();
  });

  it("불러오기 실패는 다시 시도로 복구한다", async () => {
    fetchAPI.mockRejectedValue(new Error("503"));
    renderPage();
    expect(await screen.findByText("오늘 운영 현황을 불러오지 못했습니다.")).toBeInTheDocument();
    expect(screen.queryByText("처리할 일이 없습니다.")).not.toBeInTheDocument();
    fetchAPI.mockResolvedValue(stats());
    await userEvent.setup().click(screen.getByRole("button", { name: "다시 시도" }));
    expect(await screen.findByText("참사랑의 길")).toBeInTheDocument();
    expect(screen.queryByText("오늘 운영 현황을 불러오지 못했습니다.")).not.toBeInTheDocument();
  });

  it("처리 대기 전부가 0건일 때 빈 상태를 보여 준다", async () => {
    fetchAPI.mockResolvedValue(
      stats({
        queue: {
          ai_daily_failed: 0,
          ai_daily_empty_days: 0,
          questions_pending: 0,
          summaries_in_review: 0,
          rights_pending: 0,
          ingest_failed: 0,
        },
      }),
    );
    renderPage();
    expect(await screen.findByText("처리할 일이 없습니다.")).toBeInTheDocument();
  });

  it("재조회 실패는 이전 값을 유지하며 최신 정보가 아님을 알린다", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(todayStatsKey, stats());
    fetchAPI.mockRejectedValue(new Error("503"));
    renderPage(client);
    await act(async () => {
      await client.invalidateQueries({ queryKey: todayStatsKey });
    });
    expect(await screen.findByText("이전에 불러온 정보를 표시하고 있습니다.")).toBeInTheDocument();
    expect(screen.getByText("참사랑의 길")).toBeInTheDocument();
  });
});
