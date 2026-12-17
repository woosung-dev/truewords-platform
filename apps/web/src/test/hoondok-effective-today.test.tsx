import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HomeWeek } from "@/features/hoondok/components/home-sky";
import { useEffectiveToday } from "@/features/hoondok/jeongseong/use-effective-today";
import { missionsAPI } from "@/features/hoondok/missions-api";
import { formatKstDate, type TodayResponse } from "@/features/hoondok/today";
import { useKstDate } from "@/features/hoondok/use-kst-date";
import { CURRENT_USER_KEY } from "@/features/identity/use-current-user";

vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/features/hoondok/missions-api", () => ({ missionsAPI: { summary: vi.fn(), complete: vi.fn() } }));
// 홈 이어 읽기 카드(A1)는 기록이 없으면 서고 안내 그대로다 — 이 파일은 오늘 말씀만 본다
vi.mock("@/features/hoondok/library/api", async (original) => ({
  ...(await original<object>()),
  libraryAPI: { readingPositions: vi.fn(async () => ({ items: [] })), list: vi.fn(), sections: vi.fn() },
}));

const DATE = formatKstDate().iso;
const PUBLIC: TodayResponse = {
  date: DATE,
  status: "available",
  reading: {
    id: "regular",
    reading_date: DATE,
    title: "일반 편성",
    body: "일반 본문",
    speaker: "화자",
    spoken_on: null,
    work_title: "정본",
    edition: "판본",
    authority_grade: "O1",
    review_status: "reviewed",
    estimated_minutes: 3,
  },
};
const USER = { id: "one", display_name: "사용자", email: "one@example.com" };
function setup(user: typeof USER | null = USER) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(CURRENT_USER_KEY, user);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { client, wrapper };
}
beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  vi.mocked(missionsAPI.summary).mockResolvedValue({
    today: { read: false, study: false, pray: false },
    week: [],
    streak_days: 0,
    best_streak_days: 0,
    total_days: 0,
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("홈 공통 오늘 말씀", () => {
  it("하늘의 별은 요약이 도착해도 날수를 말하지 않는다", async () => {
    let resolve!: (value: Awaited<ReturnType<typeof missionsAPI.summary>>) => void;
    vi.mocked(missionsAPI.summary).mockReturnValue(
      new Promise((done) => {
        resolve = done;
      }),
    );
    const { wrapper } = setup();
    // 하늘 안 별(HomeWeek)이다 — 이어 온 날수는 홈에 적지 않는다
    const view = render(<HomeWeek today={PUBLIC} todayWeekday={1} serverSlot="day" />, { wrapper });
    expect(view.container.querySelector(".week__streak")).toBeNull();
    await act(async () =>
      resolve({
        today: { read: true, study: false, pray: false },
        week: [],
        streak_days: 3,
        best_streak_days: 3,
        total_days: 3,
      }),
    );
    expect(await screen.findByText("오늘의 별")).toBeInTheDocument();
    expect(view.container.querySelector(".week__streak")).toBeNull();
    expect(view.container.querySelector(".sect__meta")).toBeNull();
    expect(screen.queryByText(/연속/)).toBeNull();
  });
  it("토요일 밤(하늘의 밤 시간대)에만 이번 주 별자리를 그린다", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-19T13:30:00Z")); // 토요일 KST 22:30
    vi.mocked(missionsAPI.summary).mockResolvedValue({
      today: { read: false, study: false, pray: false },
      week: [true, false, true, false, false, false, true].map((done, index) => ({
        date: `2026-12-${13 + index}`,
        done,
      })),
      streak_days: 0,
      best_streak_days: 0,
      total_days: 3,
    });
    const { wrapper } = setup();
    const night = render(<HomeWeek today={PUBLIC} todayWeekday={6} serverSlot="night" />, { wrapper });
    expect(await screen.findByText("이번 주 별자리")).toBeInTheDocument();
    await waitFor(() => expect(night.container.querySelectorAll(".week__day[data-done]")).toHaveLength(3));
    night.unmount();
    // 같은 토요일 낮에는 오늘의 별 하나다
    vi.setSystemTime(new Date("2026-12-19T03:00:00Z")); // KST 12:00
    const day = render(<HomeWeek today={PUBLIC} todayWeekday={6} serverSlot="day" />, { wrapper });
    expect(await screen.findByText("오늘의 별")).toBeInTheDocument();
    expect(day.container.querySelectorAll(".week__day")).toHaveLength(1);
    day.unmount();
    // 토요일 05시~새벽 전은 하늘은 밤이어도 그날 훈독 전이다 — 별자리를 먼저 완성하지 않는다
    vi.setSystemTime(new Date("2026-12-18T20:30:00Z")); // 토요일 KST 05:30
    const early = render(<HomeWeek today={PUBLIC} todayWeekday={6} serverSlot="night" />, { wrapper });
    expect(await screen.findByText("오늘의 별")).toBeInTheDocument();
    expect(early.container.querySelectorAll(".week__day")).toHaveLength(1);
    early.unmount();
    // 일요일 05시 전은 아직 서비스 하루가 토요일이다 — 별자리가 그대로 보인다
    vi.setSystemTime(new Date("2026-12-19T17:00:00Z")); // 일요일 KST 02:00
    const late = render(<HomeWeek today={PUBLIC} todayWeekday={6} serverSlot="night" />, { wrapper });
    expect(await screen.findByText("이번 주 별자리")).toBeInTheDocument();
    await waitFor(() => expect(late.container.querySelectorAll(".week__day[data-done]")).toHaveLength(3));
  });
  it("정성 중이어도 홈 말씀은 모두 같은 편성이다 — 정성 맞춤 말씀 API 를 부르지 않는다", async () => {
    const fetchMock = vi.fn(async (_url: RequestInfo | URL) => Response.json(PUBLIC));
    vi.stubGlobal("fetch", fetchMock);
    const { wrapper } = setup();
    const { result } = renderHook(() => useEffectiveToday(PUBLIC), { wrapper });
    expect(result.current.reading?.id).toBe("regular");
    expect(result.current.reason).toBeNull();
    expect(result.current.isResolving).toBe(false);
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("/jeongseong"))).toBe(false);
  });
  it("편성 조회 실패는 빈 날이 아니라 원인을 알린다", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("offline");
      }),
    );
    const { wrapper } = setup();
    // 서버가 다른 날짜를 넘겼으면 초기값 없이 다시 읽는다
    const { result } = renderHook(() => useEffectiveToday({ ...PUBLIC, date: "2000-01-01" }), { wrapper });
    await waitFor(() => expect(result.current.reason).toBe("오늘의 말씀을 불러오지 못했어요. 연결을 확인해 주세요."));
    expect(result.current.reading).toBeNull();
    expect(result.current.isEmptyDay).toBe(false);
  });
  it("열린 화면은 KST 05시에 날짜 키를 바꾼다", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-21T19:59:59.900Z"));
    const { result } = renderHook(() => useKstDate());
    expect(result.current).toBe("2026-09-21");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(101);
    });
    expect(result.current).toBe("2026-09-22");
  });
  it("구독자가 여럿이어도 날짜 타이머는 하나이고 마지막 구독자가 떠나면 정리한다", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-21T10:00:00Z"));
    const first = renderHook(() => useKstDate());
    const second = renderHook(() => useKstDate());
    expect(vi.getTimerCount()).toBe(1);
    first.unmount();
    expect(vi.getTimerCount()).toBe(1);
    second.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
