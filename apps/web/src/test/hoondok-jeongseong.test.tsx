import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockPush = vi.fn();
const mockReplace = vi.fn();
let sheetParam: string | null = null;
let backParam: string | null = null;
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace, prefetch: vi.fn() }),
  usePathname: () => "/",
  useSearchParams: () => ({ get: (key: string) => (key === "sheet" ? sheetParam : key === "back" ? backParam : null) }),
}));

import { CLOSINGS_KEY, parseClosings } from "@/features/hoondok/jeongseong/closings";
import { ThemeJeongseongChip, ThemeJeongseongRow } from "@/features/hoondok/jeongseong/components/theme-home";
import {
  JeongseongCloseScreen,
  JeongseongOverviewScreen,
} from "@/features/hoondok/jeongseong/components/theme-screens";
import { ThemeHomeSheets } from "@/features/hoondok/jeongseong/components/theme-sheets";
import {
  addDaysIso,
  formatMonthDay,
  jeongseongDayProgress,
  nextSundayIso,
  startRange,
} from "@/features/hoondok/jeongseong/theme-state";
import type { JeongseongPeriodResponse } from "@/features/hoondok/jeongseong-api";
import { formatKstDate } from "@/features/hoondok/today";
import { onboardingHref } from "@/features/identity/gate";
import type { HoondokUser } from "@/features/identity/types";

// API 모듈을 mock 하지 않고 fetch 만 바꿔 끼운다 — 헤더·상태 코드 변환까지 실제 경로로 검증한다.
const fetchMock = vi.fn<typeof fetch>();
const routes = new Map<string, Array<() => Response>>();

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}
/** `on("POST", "/hoondok/me/jeongseong", …)` — 응답이 여러 개면 호출 순서대로, 하나면 계속 같은 값. */
function on(method: string, path: string, ...makers: Array<() => Response>) {
  routes.set(`${method} ${path}`, makers);
}

const USER: HoondokUser = { id: "u1", email: "a@b.c", display_name: "효진" };
const TODAY = formatKstDate().iso;
const PERIOD: JeongseongPeriodResponse = {
  id: "p1",
  topic: "가족을 위해 · 감사",
  resolution: null,
  duration_days: 21,
  started_on: "2026-09-19",
  reminder_time: "05:30:00",
  status: "active",
  // 7일차(21 - 14)에 읽은 날은 5일 — 일차와 읽은 날을 일부러 다르게 둬 화면이 done 기준 값을 쓰면 잡히게 한다
  progress: { end_on: "2026-10-09", done_days: 5, missed_days: 1, remaining_days: 14, percent: 24, state: "active" },
};

function wrap(children: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function loggedIn() {
  on("GET", "/hoondok/auth/me", () => json({ user: USER }));
}
/** 정성 상태 — 마친 목록(closings)은 접두가 같아 먼저 등록한다 */
function jeongseong(current: unknown, closings: unknown[] = []) {
  on("GET", "/hoondok/me/jeongseong/closings", () => json({ items: closings }));
  on("GET", "/hoondok/me/jeongseong", () => json(current));
}
function loggedOut() {
  on("GET", "/hoondok/auth/me", () => json({ message: "로그인이 필요합니다" }, 401));
}
/** 마지막 POST(또는 method) 요청의 본문·헤더 */
function lastPost(method = "POST") {
  const call = fetchMock.mock.calls.filter(([, init]) => init?.method === method).at(-1);
  const [input, init] = call ?? [];
  return {
    url: String(input instanceof Request ? input.url : input),
    body: JSON.parse(String(init?.body ?? "{}")),
    headers: new Headers(init?.headers),
  };
}

beforeEach(() => {
  sheetParam = null;
  routes.clear();
  vi.clearAllMocks();
  fetchMock.mockImplementation(async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    const method = (init?.method ?? "GET").toUpperCase();
    for (const [key, makers] of routes) {
      const [routeMethod, routePath] = key.split(" ");
      if (routeMethod !== method || !url.includes(routePath)) continue;
      const maker = makers.length > 1 ? makers.shift() : makers[0];
      if (maker) return maker();
    }
    return json({ message: `핸들러 없음: ${method} ${url}` }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

/** 1단계에서 주제를 고르고 2단계로 넘어간다 */
async function toStep2() {
  fireEvent.click(await screen.findByRole("button", { name: "가족을 위해" }));
  fireEvent.click(screen.getByRole("button", { name: "다음" }));
  await screen.findByRole("radiogroup", { name: "언제부터" });
}

describe("정성 시작 시트 (시안 11)", () => {
  beforeEach(() => {
    sheetParam = "jeongseong";
    loggedIn();
    jeongseong({ period: null, last_ended: null });
  });

  it("주제를 골라야 다음으로 가고, 2단계 기본은 오늘부터 · 21일 · '오늘부터 시작'이다", async () => {
    render(wrap(<ThemeHomeSheets />));
    expect(await screen.findByRole("heading", { name: "무엇을 위한 정성인가요?" })).toBeInTheDocument();
    expect(screen.getByText(/정성 동안 이번 주 말씀 카드가 이 마음에 맞춰 와요/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "주제를 골라 주세요" })).toBeDisabled();

    await toStep2();
    expect(screen.getByRole("radio", { name: /^오늘부터/ })).toBeChecked();
    expect(screen.getByRole("radio", { name: /^21/ })).toBeChecked();
    for (const days of ["7", "40"])
      expect(screen.getByRole("radio", { name: new RegExp(`^${days}`) })).not.toBeChecked();
    // 한 줄은 50자까지(선택)
    const vow = screen.getByLabelText(/한 줄/);
    expect(vow).toHaveAttribute("maxLength", "50");
    expect(vow).not.toBeRequired();
    expect(screen.getByRole("button", { name: "오늘부터 시작" })).toBeEnabled();
  });

  it("오늘부터 21일 · 한 줄 → POST 본문(앞뒤 공백 지움)과 CSRF 헤더, 성공하면 홈으로 닫는다", async () => {
    on("POST", "/hoondok/me/jeongseong", () => json(PERIOD, 201));
    render(wrap(<ThemeHomeSheets />));
    await toStep2();
    fireEvent.change(screen.getByLabelText(/한 줄/), { target: { value: "  어머니의 건강을 위해  " } });
    fireEvent.click(screen.getByRole("button", { name: "오늘부터 시작" }));

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/", { scroll: false }));
    const post = lastPost();
    expect(post.url).toBe("/api/backend/hoondok/me/jeongseong");
    expect(post.body).toEqual({
      topic: "가족을 위해",
      duration_days: 21,
      started_on: TODAY,
      resolution: "어머니의 건강을 위해",
    });
    expect(post.headers.get("X-Requested-With")).toBe("XMLHttpRequest");
  });

  it("다른 화면에서 연 시트는 닫으면 그 화면으로 한 번만 돌아가고, 시작하면 홈에 남는다", async () => {
    on("POST", "/hoondok/me/jeongseong", () => json(PERIOD, 201));
    backParam = "1";
    vi.stubGlobal("navigation", { canGoBack: true });
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    try {
      const { container, unmount } = render(wrap(<ThemeHomeSheets />));
      const [close] = await screen.findAllByRole("button", { name: "닫기" });
      fireEvent.click(close as HTMLElement);
      // 폰의 뒤로 가기·Esc 는 dialog 의 close 이벤트로 온다
      fireEvent(container.ownerDocument.querySelector("dialog") as HTMLDialogElement, new Event("close"));
      expect(back).toHaveBeenCalledOnce();
      expect(mockReplace).not.toHaveBeenCalled();
      unmount();

      render(wrap(<ThemeHomeSheets />));
      await toStep2();
      fireEvent.click(screen.getByRole("button", { name: "오늘부터 시작" }));
      await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/", { scroll: false }));
      expect(back).toHaveBeenCalledOnce();
    } finally {
      backParam = null;
      back.mockRestore();
      vi.stubGlobal("navigation", undefined);
    }
  });

  it("다음 주일부터 — 버튼 문구와 started_on 이 다음 주일을 따른다", async () => {
    on("POST", "/hoondok/me/jeongseong", () => json(PERIOD, 201));
    render(wrap(<ThemeHomeSheets />));
    await toStep2();
    const sunday = nextSundayIso(TODAY);
    fireEvent.click(screen.getByRole("radio", { name: /^다음 주일부터/ }));
    fireEvent.click(screen.getByRole("button", { name: `${formatMonthDay(sunday)} 주일부터 시작` }));

    await waitFor(() => expect(mockReplace).toHaveBeenCalled());
    expect(lastPost().body).toMatchObject({ started_on: sunday, duration_days: 21 });
  });

  it("날짜 고르기 — 오늘 ~ 30일 안만 시작할 수 있다", async () => {
    on("POST", "/hoondok/me/jeongseong", () => json(PERIOD, 201));
    render(wrap(<ThemeHomeSheets />));
    await toStep2();
    fireEvent.click(screen.getByRole("radio", { name: /^날짜 고르기/ }));
    expect(screen.getByRole("button", { name: "시작일을 골라 주세요" })).toBeDisabled();

    const date = screen.getByLabelText("시작일");
    expect(date).toHaveAttribute("min", TODAY);
    expect(date).toHaveAttribute("max", addDaysIso(TODAY, 30));
    fireEvent.change(date, { target: { value: addDaysIso(TODAY, 31) } });
    expect(screen.getByRole("button", { name: "시작일을 골라 주세요" })).toBeDisabled();

    const last = addDaysIso(TODAY, 30);
    fireEvent.change(date, { target: { value: last } });
    fireEvent.click(screen.getByRole("button", { name: `${formatMonthDay(last)}부터 시작` }));
    await waitFor(() => expect(mockReplace).toHaveBeenCalled());
    expect(lastPost().body).toMatchObject({ started_on: last });
  });

  it("직접 정하기 — 1~365일만 받고, 끝날을 글로 알려 준다", async () => {
    on("POST", "/hoondok/me/jeongseong", () => json(PERIOD, 201));
    render(wrap(<ThemeHomeSheets />));
    await toStep2();
    fireEvent.click(screen.getByRole("button", { name: "직접 정하기" }));
    const input = screen.getByLabelText(/직접 정하기/);
    expect(input).toHaveFocus();
    // 직접 정하면 고정 기간 라디오는 모두 풀린다
    expect(screen.getByRole("radio", { name: /^21/ })).not.toBeChecked();

    for (const bad of ["", "0", "366", "1.5"]) {
      fireEvent.change(input, { target: { value: bad } });
      expect(screen.getByRole("button", { name: "오늘부터 시작" })).toBeDisabled();
    }
    fireEvent.change(input, { target: { value: "100" } });
    expect(screen.getByText(`${formatMonthDay(addDaysIso(TODAY, 99))}까지`)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "오늘부터 시작" }));
    await waitFor(() => expect(mockReplace).toHaveBeenCalled());
    expect(lastPost().body).toMatchObject({ duration_days: 100, started_on: TODAY });
  });

  it("직접 정하기를 다시 누르면 접히고, 고르던 기간(21일)으로 돌아가 시작한다", async () => {
    on("POST", "/hoondok/me/jeongseong", () => json(PERIOD, 201));
    render(wrap(<ThemeHomeSheets />));
    await toStep2();
    const toggle = screen.getByRole("button", { name: "직접 정하기" });
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    fireEvent.change(screen.getByLabelText(/직접 정하기/, { selector: "input" }), { target: { value: "100" } });

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("spinbutton")).toBeNull();
    expect(screen.getByRole("radio", { name: /^21/ })).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "오늘부터 시작" }));
    await waitFor(() => expect(mockReplace).toHaveBeenCalled());
    expect(lastPost().body).toMatchObject({ duration_days: 21 });
  });

  it("409 는 '이미 진행 중인 정성' 안내로 남고 시트는 닫지 않는다", async () => {
    on("POST", "/hoondok/me/jeongseong", () => json({ message: "이미 진행 중인 정성 기간이 있어요" }, 409));
    render(wrap(<ThemeHomeSheets />));
    await toStep2();
    fireEvent.click(screen.getByRole("button", { name: "오늘부터 시작" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("이미 진행 중인 정성이 있어요");
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it("401 은 안내 대신 온보딩으로 보낸다 (returnTo 가 시트를 다시 연다)", async () => {
    on("POST", "/hoondok/me/jeongseong", () => json({ message: "로그인이 필요합니다" }, 401));
    render(wrap(<ThemeHomeSheets />));
    await toStep2();
    fireEvent.click(screen.getByRole("button", { name: "오늘부터 시작" }));

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/onboarding?returnTo=%2F%3Fsheet%3Djeongseong"));
  });

  it("비로그인이 시트를 열면 폼 대신 로그인 안내를 보여준다", async () => {
    routes.clear();
    loggedOut();
    render(wrap(<ThemeHomeSheets />));
    expect(await screen.findByRole("link", { name: "로그인하고 시작하기" })).toHaveAttribute(
      "href",
      "/onboarding?returnTo=%2F%3Fsheet%3Djeongseong",
    );
    expect(screen.queryByRole("button", { name: "가족을 위해" })).toBeNull();
  });
});

describe("시작일 범위 · 다음 주일 (theme-state)", () => {
  it("시작일은 오늘 ~ 30일", () => {
    expect(startRange("2026-12-17")).toEqual({ min: "2026-12-17", max: "2027-01-16" });
  });

  it("다음 주일 — 일요일이면 그다음 주일이다", () => {
    expect(nextSundayIso("2026-12-17")).toBe("2026-12-20"); // 목
    expect(nextSundayIso("2026-12-19")).toBe("2026-12-20"); // 토
    expect(nextSundayIso("2026-12-20")).toBe("2026-12-27"); // 일
  });
});

describe("정성 날짜 기준 진행 jeongseongDayProgress", () => {
  const period = (
    remaining_days: number,
    state: "active" | "upcoming" | "completed" = "active",
    duration_days = 21,
  ) => ({
    duration_days,
    progress: { ...PERIOD.progress, remaining_days, state },
  });

  it("일차 = 기간 − 남은 날 (읽은 날 수와 무관)", () => {
    expect(jeongseongDayProgress(period(20))).toEqual({ day: 1, remainingDays: 20, percent: 5 });
    expect(jeongseongDayProgress(period(13))).toEqual({ day: 8, remainingDays: 13, percent: 38 });
    expect(
      jeongseongDayProgress({ duration_days: 21, progress: { ...PERIOD.progress, done_days: 0, percent: 0 } }),
    ).toEqual({ day: 7, remainingDays: 14, percent: 33 });
  });

  it("마지막 날은 기간일차, 끝난 뒤에도 마지막 날에 멈추고, 1일 정성도 1일째다", () => {
    expect(jeongseongDayProgress(period(0))).toEqual({ day: 21, remainingDays: 0, percent: 100 });
    expect(jeongseongDayProgress(period(0, "completed", 7))).toEqual({ day: 7, remainingDays: 0, percent: 100 });
    expect(jeongseongDayProgress(period(0, "active", 1))).toEqual({ day: 1, remainingDays: 0, percent: 100 });
  });

  it("시작 전이면 null", () => {
    expect(jeongseongDayProgress(period(30, "upcoming"))).toBeNull();
  });
});

describe("홈 정성 칩 · 정성 한 줄", () => {
  it("진행 중이면 '정성 7일째 · 가정을 위해' — 첫 마음 하나만(칩 글자만 '가정을 위해', 저장값은 '가족을 위해'), 누르면 정성 살펴보기", async () => {
    loggedIn();
    jeongseong({ period: PERIOD, last_ended: null });
    render(wrap(<ThemeJeongseongChip />));
    const chip = await screen.findByRole("link", { name: "정성 7일째 · 가정을 위해" });
    expect(chip).toHaveAttribute("href", "/jeongseong");
  });

  it("예정이면 시작일을 말한다", async () => {
    loggedIn();
    jeongseong({
      period: { ...PERIOD, started_on: "2026-10-01", progress: { ...PERIOD.progress, state: "upcoming" } },
      last_ended: null,
    });
    render(wrap(<ThemeJeongseongChip />));
    expect(await screen.findByRole("link", { name: "정성 예정 · 10월 1일부터" })).toBeInTheDocument();
  });

  it("정성이 없거나 비로그인이면 칩을 그리지 않는다", async () => {
    loggedIn();
    jeongseong({ period: null, last_ended: null });
    const { container } = render(wrap(<ThemeJeongseongChip />));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(container.querySelector(".jt-chip")).toBeNull();
  });

  it("진행 중에는 날짜 기준 일차와 기간을 표시한다", async () => {
    loggedIn();
    jeongseong({ period: PERIOD, last_ended: null });
    render(wrap(<ThemeJeongseongRow />));
    expect(await screen.findByText("21일 중 7일째")).toBeInTheDocument();
    expect(screen.getByText("9월 19일 시작 · 10월 9일까지")).toBeInTheDocument();
    expect(screen.queryByText(/받은 말씀 카드/)).toBeNull();
  });

  it("비로그인은 로그인 뒤 정성 시작 화면으로 돌아온다", async () => {
    loggedOut();
    render(wrap(<ThemeJeongseongRow />));
    const login = await screen.findByRole("link", { name: /로그인하고 정성 시작하기/ });
    expect(login).toHaveAttribute("href", onboardingHref("/?sheet=jeongseong"));
    expect(screen.getAllByRole("link")).toHaveLength(1);
  });
  it("로그인했고 정성이 없으면 시작 줄만 보인다", async () => {
    loggedIn();
    jeongseong({ period: null, last_ended: null });
    render(wrap(<ThemeJeongseongRow />));
    expect(await screen.findByRole("link", { name: /^정성 시작하기/ })).toHaveAttribute("href", "/?sheet=jeongseong");
    expect(screen.queryByText(/로그인/)).toBeNull();
  });
});

describe("정성 살펴보기 · 그만하기", () => {
  it("기간별 말씀을 보여 주고, 그만하기는 확인을 거쳐 DELETE 후 홈으로 간다", async () => {
    loggedIn();
    jeongseong({ period: PERIOD, last_ended: null });
    on("DELETE", "/hoondok/me/jeongseong", () => new Response(null, { status: 204 }));
    const { container } = render(wrap(<JeongseongOverviewScreen />));

    expect(await screen.findByText("21일 중 7일째")).toBeInTheDocument();
    expect(container.textContent).not.toContain("받은 말씀 카드");
    expect(container.textContent).not.toMatch(/쉬기|쉬어|맺/);

    expect(screen.getByRole("heading", { name: "무엇을 위한 정성" })).toBeInTheDocument();
    expect(screen.getByText("정성 동안 모은 말씀")).toBeInTheDocument();
    expect(screen.queryByText(/그만하면 말씀 카드/)).toBeNull();
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    fireEvent.click(screen.getByRole("button", { name: "정성 그만하기" }));
    // 화면 맨 아래에서 열려 아래 탭에 가리므로 가운데로 올린다
    expect(scroll).toHaveBeenCalledWith({ block: "center" });
    scroll.mockRestore();
    fireEvent.click(screen.getByRole("button", { name: "그대로 두기" }));
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === "DELETE")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "정성 그만하기" }));
    expect(screen.getByText("이 정성을 여기서 그만할까요?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "그만하기" }));
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/"));
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === "DELETE")).toBe(true);
  });
});

describe("정성 마치기 (시안 13)", () => {
  const LAST_DAY = { ...PERIOD, progress: { ...PERIOD.progress, remaining_days: 0 } };
  /** 오늘 편성 글과 내 기록 — isDone 이면 네 단계를 마친 기록 */
  function todayHoondok(isDone: boolean) {
    on("GET", "/hoondok/ai-daily/today", () => json({ id: "c1", open_date: TODAY }));
    on("GET", "/hoondok/me/meditate/record", () =>
      json({ record: isDone ? { content_id: "c1", progress: { v: 2, at: 3, finished: true } } : null }),
    );
  }

  it("한 줄(선택)과 '정성 마치기'만 — card_id 없이 keep 으로 저장하고 '21일 정성을 다 채웠어요'로 이어 간다", async () => {
    loggedIn();
    jeongseong({ period: LAST_DAY, last_ended: null });
    todayHoondok(true);
    on("PUT", "/hoondok/me/jeongseong/closings/p1", () =>
      json({ period_id: "p1", closed_on: TODAY, card_id: null, note: "고마웠어요", way: "keep" }),
    );
    const { container } = render(wrap(<JeongseongCloseScreen />));

    const finish = await screen.findByRole("button", { name: "정성 마치기" });
    // 사진 머리 카드 한 장 — 주제를 이은 제목, 오늘 훈독을 마쳤다는 줄
    expect(screen.getByRole("heading", { name: "오늘이 마지막 날" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "가족을 위해 · 감사" })).toBeInTheDocument();
    expect(screen.getByText("오늘 훈독까지 함께했어요")).toBeInTheDocument();
    expect(container.textContent).not.toContain("받은 말씀 카드");
    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(screen.queryByRole("button", { name: /보내기/ })).toBeNull();

    fireEvent.change(screen.getByLabelText(/지금 마음 한 줄/), { target: { value: "고마웠어요" } });
    fireEvent.click(finish);

    expect(await screen.findByRole("heading", { name: "21일 정성을 다 채웠어요" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "나의 정원 › 정성에 남겨 두었어요" })).toHaveAttribute(
      "href",
      "/garden/jeongseong",
    );
    expect(screen.getByRole("link", { name: "홈으로" })).toHaveAttribute("href", "/");
    const put = lastPost("PUT");
    expect(put.url).toBe("/api/backend/hoondok/me/jeongseong/closings/p1");
    expect(put.body).toEqual({ note: "고마웠어요", way: "keep" });
    // 끝까지 채운 날은 기간을 그만두지 않는다
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === "DELETE")).toBe(false);
  });

  it("마지막 날 전이면 먼저 그만한(DELETE) 뒤 저장하고 '정성을 여기서 마쳤어요'", async () => {
    loggedIn();
    jeongseong({ period: PERIOD, last_ended: null });
    on("DELETE", "/hoondok/me/jeongseong", () => new Response(null, { status: 204 }));
    on("PUT", "/hoondok/me/jeongseong/closings/p1", () =>
      json({ period_id: "p1", closed_on: TODAY, card_id: null, note: "", way: "keep" }),
    );
    render(wrap(<JeongseongCloseScreen />));

    fireEvent.click(await screen.findByRole("button", { name: "정성 마치기" }));
    expect(await screen.findByRole("heading", { name: "정성을 여기서 마쳤어요" })).toBeInTheDocument();
    const methods = fetchMock.mock.calls.map(([, init]) => init?.method).filter((m) => m === "DELETE" || m === "PUT");
    expect(methods).toEqual(["DELETE", "PUT"]);
    expect(lastPost("PUT").body).toEqual({ note: "", way: "keep" });
  });

  it("그만하기는 됐는데 저장만 실패하면 기기에 남기고, 다시 누르면(그만하기 404) 그대로 마친다", async () => {
    localStorage.removeItem(CLOSINGS_KEY);
    loggedIn();
    jeongseong({ period: PERIOD, last_ended: null });
    on(
      "DELETE",
      "/hoondok/me/jeongseong",
      () => new Response(null, { status: 204 }),
      () => json({ message: "진행 중인 정성이 없습니다" }, 404),
    );
    on(
      "PUT",
      "/hoondok/me/jeongseong/closings/p1",
      () => json({ message: "잠시 뒤 다시" }, 503),
      () => json({ period_id: "p1", closed_on: TODAY, card_id: null, note: "고마웠어요", way: "keep" }),
    );
    render(wrap(<JeongseongCloseScreen />));

    const finish = await screen.findByRole("button", { name: "정성 마치기" });
    fireEvent.change(screen.getByLabelText(/지금 마음 한 줄/), { target: { value: "고마웠어요" } });
    fireEvent.click(finish);
    expect(await screen.findByText("저장하지 못했어요. 잠시 뒤 다시 시도해 주세요")).toBeInTheDocument();
    // 기기 기록은 책갈피 없이(cardId null) keep 으로 남고, 읽기 검증을 통과한다
    expect(parseClosings(localStorage.getItem(CLOSINGS_KEY) ?? "")).toEqual([
      expect.objectContaining({ periodId: "p1", cardId: null, note: "고마웠어요", way: "keep", closedOn: TODAY }),
    ]);

    fireEvent.click(screen.getByRole("button", { name: "정성 마치기" }));
    expect(await screen.findByRole("heading", { name: "정성을 여기서 마쳤어요" })).toBeInTheDocument();
    localStorage.removeItem(CLOSINGS_KEY);
  });

  it("마지막 날 오늘 훈독 전이면 '정성 마치기' 대신 안내와 '오늘 훈독 하기'만 보인다", async () => {
    loggedIn();
    jeongseong({ period: LAST_DAY, last_ended: null });
    todayHoondok(false);
    render(wrap(<JeongseongCloseScreen />));

    expect(await screen.findByRole("link", { name: "오늘 훈독 하기" })).toHaveAttribute("href", "/meditate");
    expect(screen.getByText("오늘 훈독을 마치면 정성을 마칠 수 있어요")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "정성 마치기" })).toBeNull();
    expect(screen.queryByText("오늘 훈독까지 함께했어요")).toBeNull();
  });

  it("마지막 날 오늘 훈독 조회가 실패하면 마치기를 열지 않는다", async () => {
    loggedIn();
    jeongseong({ period: LAST_DAY, last_ended: null });
    on("GET", "/hoondok/ai-daily/today", () => json({ message: "잠시 뒤 다시" }, 503));
    render(wrap(<JeongseongCloseScreen />));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "오늘 훈독 상태를 확인하지 못했어요. 잠시 뒤 다시 시도해 주세요.",
    );
    expect(screen.queryByRole("button", { name: "정성 마치기" })).toBeNull();
    expect(screen.queryByRole("link", { name: "오늘 훈독 하기" })).toBeNull();
  });
});
