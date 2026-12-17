import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { JeongseongTodayResponse } from "@truewords/api-client-ts/types";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HomeWeek } from "@/features/hoondok/components/home-sky";
import { useEffectiveToday } from "@/features/hoondok/jeongseong/use-effective-today";
import { jeongseongAPI } from "@/features/hoondok/jeongseong-api";
import { missionsAPI } from "@/features/hoondok/missions-api";
import { JEONGSEONG_TODAY_KEY, PROGRESS_KEYS } from "@/features/hoondok/query-keys";
import { formatKstDate, type TodayResponse } from "@/features/hoondok/today";
import { useKstDate } from "@/features/hoondok/use-kst-date";
import { CURRENT_USER_KEY } from "@/features/identity/use-current-user";

vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/features/hoondok/jeongseong-api", () => ({ jeongseongAPI: { today: vi.fn() } }));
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
const PERSONAL: JeongseongTodayResponse = {
  date: DATE,
  status: "available",
  reason: null,
  period_id: "period",
  reading: {
    ...PUBLIC.reading!,
    id: "personal",
    title: "오늘 정성 말씀",
    body: "맞춤 원문",
    review_status: "unverified",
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
  vi.mocked(jeongseongAPI.today).mockResolvedValue(PERSONAL);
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
  it.each(["no_candidates", "rights_withdrawn", "upcoming"] as const)(
    "%s 는 이유를 알리고 일반 편성으로 돌아간다",
    async (reason) => {
      vi.mocked(jeongseongAPI.today).mockResolvedValue({
        date: DATE,
        status: "none",
        reason,
        period_id: "period",
        reading: null,
      });
      const { wrapper } = setup();
      const { result } = renderHook(() => useEffectiveToday(PUBLIC), { wrapper });
      await waitFor(() => expect(result.current.isResolving).toBe(false));
      expect(result.current.reading?.title).toBe("일반 편성");
      expect(result.current.reason).toMatch(/일반 편성/);
    },
  );
  it("조회 실패는 기존 편성 폴백의 이유를 알린다", async () => {
    vi.mocked(jeongseongAPI.today).mockRejectedValue(new Error("offline"));
    const { wrapper } = setup();
    const { result } = renderHook(() => useEffectiveToday(PUBLIC), { wrapper });
    await waitFor(() => expect(result.current.reason).toMatch(/확인하지 못해/));
    expect(result.current.reading?.id).toBe("regular");
  });
  it("완료 무효화는 정성 진행률만 다시 읽고 당일 선택을 재생성하지 않는다", async () => {
    const { client, wrapper } = setup();
    const { result } = renderHook(() => useEffectiveToday(PUBLIC), { wrapper });
    await waitFor(() => expect(result.current.reading?.id).toBe("personal"));
    await act(async () => {
      await Promise.all(PROGRESS_KEYS.map((queryKey) => client.invalidateQueries({ queryKey })));
    });
    expect(jeongseongAPI.today).toHaveBeenCalledTimes(1);
    expect(client.getQueryData([...JEONGSEONG_TODAY_KEY, USER.id, DATE])).toEqual(PERSONAL);
  });
  it("로그아웃·계정 전환 때 이전 사용자의 말씀을 보이지 않는다", async () => {
    const { client, wrapper } = setup();
    const { result } = renderHook(() => useEffectiveToday(PUBLIC), { wrapper });
    await waitFor(() => expect(result.current.reading?.id).toBe("personal"));
    act(() => client.setQueryData(CURRENT_USER_KEY, null));
    await waitFor(() => expect(result.current.reading?.id).toBe("regular"));
    vi.mocked(jeongseongAPI.today).mockResolvedValue({
      ...PERSONAL,
      reading: { ...PERSONAL.reading!, id: "second", title: "두번째 사용자 말씀" },
    });
    act(() => client.setQueryData(CURRENT_USER_KEY, { ...USER, id: "two" }));
    await waitFor(() => expect(result.current.reading?.id).toBe("second"));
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
  it("비로그인에는 개인화 API 를 요청하지 않는다", () => {
    const { wrapper } = setup(null);
    const { result } = renderHook(() => useEffectiveToday(PUBLIC), { wrapper });
    expect(result.current.reading?.id).toBe("regular");
    expect(jeongseongAPI.today).not.toHaveBeenCalled();
  });
});
