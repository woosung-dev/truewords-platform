import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import { ApiError } from "@truewords/api-client-ts";
import type { ReactNode } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockPush = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/",
}));
vi.mock("@/features/identity/api", () => ({
  identityAPI: { signup: vi.fn(), login: vi.fn(), logout: vi.fn(), me: vi.fn() },
}));
vi.mock("@/features/hoondok/missions-api", () => ({
  missionsAPI: { complete: vi.fn(), summary: vi.fn() },
}));

import { HeroProvider, HomeGreeting } from "@/features/hoondok/components/home-sky";
import { DONE_GREETINGS, pickGreeting, RETURN_GREETINGS } from "@/features/hoondok/greeting";
import { missionsAPI } from "@/features/hoondok/missions-api";
import { useNoticeSignal } from "@/features/hoondok/notice/notice-store";
import { clearPending, readPending, writePending } from "@/features/hoondok/pending";
import { formatKstDate } from "@/features/hoondok/today";
import { useMissionCompletion } from "@/features/hoondok/use-missions";
import { identityAPI } from "@/features/identity/api";
import { CURRENT_USER_KEY } from "@/features/identity/use-current-user";

const USER = { id: "u1", email: "a@b.c", display_name: "효진" };
const TODAY = formatKstDate().iso;
const KEY = "hoondok:pending:read";
const EMPTY_SUMMARY = {
  today: { read: false, pray: false, study: false },
  streak_days: 0,
  best_streak_days: 0,
  total_days: 0,
  week: [],
};

function wrap(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function loggedOut() {
  vi.mocked(identityAPI.me).mockRejectedValue(new ApiError(401, { message: "x" }));
}
function loggedIn() {
  vi.mocked(identityAPI.me).mockResolvedValue({ user: USER });
  vi.mocked(missionsAPI.summary).mockResolvedValue(EMPTY_SUMMARY);
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("pending (비로그인 완료 체크, KST 날짜 키)", () => {
  it("오늘 키만 유효하고 어제 키(자정 경과)는 버린다", () => {
    writePending("read", "2026-09-16");
    expect(readPending("read", "2026-09-17")).toBe(false);
    expect(localStorage.getItem(KEY)).toBeNull();
    writePending("read", "2026-09-17");
    expect(readPending("read", "2026-09-17")).toBe(true);
    clearPending("read");
    expect(readPending("read", "2026-09-17")).toBe(false);
  });

  it("로그인 실패 완료는 해당 계정에만 보이고 지연된 전날 응답은 새 날짜 키를 지우지 않는다", () => {
    writePending("study", TODAY, "one");
    expect(readPending("study", TODAY, "two")).toBe(false);
    expect(readPending("study", TODAY, "one")).toBe(true);
    clearPending("study", "2000-01-01", "one");
    expect(readPending("study", TODAY, "one")).toBe(true);
    clearPending("study", TODAY, "one");
    expect(readPending("study", TODAY, "one")).toBe(false);
  });

  it("localStorage 가 던져도 예외 없이 '없음' 으로 본다", () => {
    const spy = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(readPending("read", TODAY)).toBe(false);
    expect(() => writePending("read", TODAY)).not.toThrow();
    spy.mockRestore();
  });
});

describe("완료 상태의 계정·날짜 경계", () => {
  it("같은 컴포넌트에서 사용자가 바뀌면 앞 계정의 낙관적 완료를 재사용하지 않는다", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(CURRENT_USER_KEY, USER);
    vi.mocked(missionsAPI.complete).mockResolvedValue({ mission_date: TODAY, kind: "study", completed_at: "x" });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    const { result, rerender } = renderHook(({ id }) => useMissionCompletion("study", { ...USER, id }, false), {
      wrapper,
      initialProps: { id: USER.id },
    });
    act(() => result.current.markDone());
    await waitFor(() => expect(result.current.isDone).toBe(true));
    act(() => {
      client.setQueryData(CURRENT_USER_KEY, { ...USER, id: "other" });
      rerender({ id: "other" });
    });
    await waitFor(() => expect(result.current.isDone).toBe(false));
  });
});

// 2026-11-09 홈 "오늘의 하늘" — 히어로가 사진 대신 KST 시간대 하늘이다. 하늘 글자는 날짜와 한 줄 인사뿐이다(이름 인사 줄 없음, D13).
describe("HomeGreeting 오늘의 하늘", () => {
  afterEach(() => vi.useRealTimers());

  it("이벤트 연결 전에 배경 로드가 실패해도 기본 하늘이 보인다", () => {
    const loaded = vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(true);
    try {
      const periods = (["dawn", "day", "dusk", "night"] as const).map((slot, i) => ({
        slot,
        image: `1A-${slot}`,
        starts_at: `${TODAY}T${["05", "08", "17", "19"][i]}:00:00+09:00`,
      }));
      const { container } = render(
        wrap(
          <HeroProvider initial={{ day: TODAY, periods }}>
            <HomeGreeting serverSlot="day" />
          </HeroProvider>,
        ),
      );
      expect(loaded).toHaveBeenCalled();
      expect(container.querySelector(".sky__layer--day")).not.toBeNull();
      expect(container.querySelector(".sky__painting")).toBeNull();
    } finally {
      loaded.mockRestore();
    }
  });

  it("사진 없이 지금 KST 시간대 하늘에 '11월 9일 월요일'과 그 시간대 한 줄 인사를 그린다", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-09T12:00:00Z")); // KST 21:00
    loggedOut();
    const { container } = render(wrap(<HomeGreeting serverSlot="day" />));
    expect(await screen.findByText("11월 9일 월요일")).toBeInTheDocument();
    // 두 줄 인사의 줄바꿈은 화면 글자에서 띄어쓰기로 읽힌다
    expect(screen.getByText(pickGreeting("night", "2026-11-09").replace("\n", " "))).toBeInTheDocument();
    expect(container.querySelector(".sky")).toHaveAttribute("data-sky", "night");
    expect(container.querySelector("img")).toBeNull();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("로그인해도 하늘에 이름 인사 줄을 두지 않는다", async () => {
    loggedIn();
    render(wrap(<HomeGreeting serverSlot="day" />));
    expect(await screen.findByText(/^\d+월 \d+일 .요일$/)).toBeInTheDocument();
    expect(screen.queryByText(/효진님/)).toBeNull();
  });

  it("3일 만에 연 홈은 hydration 동안 서버와 같은 문장이고 마운트 뒤 돌아온 날 인사로 바뀌며 오늘 방문을 남긴다", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-12T03:00:00Z")); // KST 목 12:00 (낮)
    localStorage.setItem("hoondok:home-visit", "2026-11-09");
    loggedOut();
    const container = document.createElement("div");
    container.innerHTML = renderToString(wrap(<HomeGreeting serverSlot="day" />));
    document.body.appendChild(container);
    expect(container.querySelector(".sky__greet")).toHaveTextContent(
      pickGreeting("day", "2026-11-12").replace("\n", " "),
    );
    const onRecoverableError = vi.fn();
    const root = await act(async () =>
      hydrateRoot(container, wrap(<HomeGreeting serverSlot="day" />), { onRecoverableError }),
    );
    const back = pickGreeting("day", "2026-11-12", { isReturning: true, isDone: false });
    expect(RETURN_GREETINGS).toContain(back);
    await waitFor(() => expect(container.querySelector(".sky__greet")).toHaveTextContent(back));
    expect(container.querySelector(".sky__greet")).toHaveAttribute("data-swap");
    expect(onRecoverableError).not.toHaveBeenCalled();
    expect(localStorage.getItem("hoondok:home-visit")).toBe("2026-11-12:back");
    act(() => root.unmount());
    container.remove();
  });

  it("홈 실천이 오늘 훈독 마침 신호를 보내면 마친 뒤 인사로 바꾼다", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-12T03:00:00Z")); // KST 목 12:00
    loggedOut();
    function DoneSignal() {
      useNoticeSignal({ placement: "home", isReadDone: true });
      return null;
    }
    render(
      wrap(
        <>
          <HomeGreeting serverSlot="day" />
          <DoneSignal />
        </>,
      ),
    );
    const done = pickGreeting("day", "2026-11-12", { isReturning: false, isDone: true });
    expect(DONE_GREETINGS.day).toContain(done);
    expect(await screen.findByText(done)).toBeInTheDocument();
  });
});
