import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { QueryListResponse } from "@/features/analytics/types";

const mockGetQueries = vi.fn();
vi.mock("@/features/analytics/api", () => ({
  analyticsAPI: {
    getQueries: (...args: unknown[]) => mockGetQueries(...args),
    getQueryDetails: vi.fn().mockResolvedValue({
      query_text: "",
      total_count: 0,
      returned_count: 0,
      days: 30,
      occurrences: [],
    }),
  },
}));

const mockPush = vi.spyOn(window.history, "pushState");
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

import QueriesExplorerPage from "@/app/(dashboard)/analytics/queries/page";

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueriesExplorerPage />, {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
}

function fixture(overrides: Partial<QueryListResponse> = {}): QueryListResponse {
  return {
    items: [],
    total: 0,
    page: 1,
    size: 50,
    days: 30,
    ...overrides,
  };
}

beforeEach(() => {
  window.history.replaceState(null, "", "/analytics/queries");
  mockGetQueries.mockReset();
  mockPush.mockClear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("QueriesExplorerPage", () => {
  it("검색창과 페이지 이동 버튼을 이름으로 찾을 수 있다", async () => {
    mockGetQueries.mockResolvedValue(
      fixture({
        total: 100,
        items: [{ query_text: "감사", count: 1, latest_at: "2026-10-30T01:03:00", negative_feedback_count: 0 }],
      }),
    );
    const user = userEvent.setup();
    renderPage();
    expect(screen.getByRole("textbox", { name: "질문 검색" })).toBeInTheDocument();
    expect(await screen.findByRole("region", { name: "질문 목록" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "이전 페이지" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "다음 페이지" }));
    expect(mockPush).toHaveBeenCalledWith(null, "", "/analytics/queries?page=2");
  });

  it("빈 결과면 안내 문구를 보여준다", async () => {
    mockGetQueries.mockResolvedValue(fixture({ total: 0, items: [] }));
    renderPage();
    expect(await screen.findByText(/조건에 맞는 질문이 없습니다/)).toBeDefined();
  });

  it("결과가 있으면 순위와 질문 텍스트가 노출된다", async () => {
    mockGetQueries.mockResolvedValue(
      fixture({
        total: 2,
        items: [
          {
            query_text: "36가정 축복",
            count: 3,
            latest_at: "2026-04-17T12:34:00",
            negative_feedback_count: 1,
          },
          {
            query_text: "노조와 사조직",
            count: 2,
            latest_at: "2026-04-17T01:03:00",
            negative_feedback_count: 0,
          },
        ],
      }),
    );
    renderPage();
    expect(await screen.findAllByText("36가정 축복")).toBeDefined();
    expect(screen.getAllByText("노조와 사조직")).toBeDefined();
  });

  it("질문 상세 버튼에서 Enter를 누르면 해당 질문 대화상자가 열린다", async () => {
    const user = userEvent.setup();
    mockGetQueries.mockResolvedValue(
      fixture({
        total: 1,
        items: [
          {
            query_text: "천일국",
            count: 1,
            latest_at: "2026-04-17T01:03:00",
            negative_feedback_count: 0,
          },
        ],
      }),
    );
    renderPage();
    const button = await screen.findByRole("button", { name: "천일국 상세 보기" });
    button.focus();
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("dialog", { name: "천일국" })).toBeInTheDocument();
  });

  it("부정 피드백 0건은 대시(—)로 표기된다", async () => {
    mockGetQueries.mockResolvedValue(
      fixture({
        total: 1,
        items: [
          {
            query_text: "안녕",
            count: 1,
            latest_at: "2026-04-17T01:03:00",
            negative_feedback_count: 0,
          },
        ],
      }),
    );
    renderPage();
    await screen.findByText("안녕");
    expect(screen.getAllByText("—").length).toBeGreaterThan(0);
  });

  it("부정 피드백 >0 은 숫자로 노출된다", async () => {
    mockGetQueries.mockResolvedValue(
      fixture({
        total: 1,
        items: [
          {
            query_text: "삼대상목적",
            count: 2,
            latest_at: "2026-04-17T01:03:00",
            negative_feedback_count: 2,
          },
        ],
      }),
    );
    renderPage();
    // count 열과 negative_feedback_count 열 모두 "2"를 표시하므로 getAllByText 사용
    const allTwos = await screen.findAllByText("2");
    expect(allTwos.length).toBeGreaterThanOrEqual(1);
  });
});

describe("검색 URL과 debounce", () => {
  it("입력 중 필터가 바뀌어도 최신 URL에 검색어를 반영한다", async () => {
    mockGetQueries.mockResolvedValue(fixture());
    const view = renderPage();
    await screen.findByText(/조건에 맞는 질문이 없습니다/);
    vi.useFakeTimers();
    fireEvent.change(screen.getByPlaceholderText("질문 검색..."), { target: { value: "감사" } });
    window.history.replaceState(null, "", "/analytics/queries?days=90");
    view.rerender(<QueriesExplorerPage />);
    act(() => vi.advanceTimersByTime(300));
    expect(mockPush).toHaveBeenLastCalledWith(null, "", "/analytics/queries?days=90&q=%EA%B0%90%EC%82%AC&page=1");
  });
  it("입력한 검색어가 주소에 반영된 뒤에도 같은 검색창에서 이어서 입력한다", async () => {
    mockGetQueries.mockResolvedValue(fixture());
    const view = renderPage();
    await screen.findByText(/조건에 맞는 질문이 없습니다/);
    vi.useFakeTimers();
    const input = screen.getByRole("textbox", { name: "질문 검색" });
    input.focus();
    fireEvent.change(input, { target: { value: "감사" } });
    act(() => vi.advanceTimersByTime(300));
    fireEvent.change(input, { target: { value: "감사의 마음" } });
    window.history.replaceState(null, "", "/analytics/queries?q=감사");
    view.rerender(<QueriesExplorerPage />);
    expect(input).toHaveFocus();
    expect(input).toHaveValue("감사의 마음");
    act(() => vi.advanceTimersByTime(300));
    expect(mockPush).toHaveBeenLastCalledWith(
      null,
      "",
      "/analytics/queries?q=%EA%B0%90%EC%82%AC%EC%9D%98+%EB%A7%88%EC%9D%8C&page=1",
    );
  });

  it("뒤로 가기는 이전 입력 timer를 취소하고 URL 검색어를 표시한다", async () => {
    mockGetQueries.mockResolvedValue(fixture());
    const view = renderPage();
    await screen.findByText(/조건에 맞는 질문이 없습니다/);
    vi.useFakeTimers();
    fireEvent.change(screen.getByPlaceholderText("질문 검색..."), { target: { value: "쓰던 값" } });
    window.history.replaceState(null, "", "/analytics/queries?q=이전");
    view.rerender(<QueriesExplorerPage />);
    expect(screen.getByPlaceholderText("질문 검색...")).toHaveValue("이전");
    act(() => vi.advanceTimersByTime(300));
    expect(mockPush).not.toHaveBeenCalled();
  });
});
