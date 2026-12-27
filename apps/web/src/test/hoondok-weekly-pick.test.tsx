import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { PersonalAnswers as AccountAnswers, CardPublic } from "@truewords/api-client-ts/types";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// DEC-PWA-035·036 — 나의 책갈피는 한 주(일요일 KST 05시 경계) 한 장으로 고정한다. 같은 주에 요즘 마음·관심을 바꿔도 카드와 까닭은 그대로다.
const cards = vi.hoisted(() => ({ list: vi.fn(), today: vi.fn(), mine: vi.fn(), receive: vi.fn(), shared: vi.fn() }));
// 수령한 상태에서 선택한 카드의 문구를 검증한다.
vi.mock("@/features/hoondok/cards/use-cards", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/hoondok/cards/use-cards")>()),
  useCardReceipt: () => ({ isResolved: true, isReceived: true }),
}));
vi.mock("@/features/hoondok/cards/api", () => ({ cardsAPI: cards }));
const session = vi.hoisted(() => ({
  user: null as { id: string; email: string; display_name: string } | null,
  isLoading: false,
  isError: false,
}));
vi.mock("@/features/identity/use-current-user", () => ({
  CURRENT_USER_KEY: ["hoondok", "me"],
  useCurrentUser: () => ({
    user: session.user,
    isLoading: session.isLoading,
    isError: session.isError,
    refetch: vi.fn(),
  }),
}));
// 정성 조회는 로그인 사용자에게만 돈다 — 오류 경우를 만들 수 있게 결과만 바꿔 끼운다
const jeong = vi.hoisted(() => ({
  current: { data: undefined, isError: false, isPending: false } as Record<string, unknown>,
}));
vi.mock("@/features/hoondok/use-jeongseong", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useJeongseongCurrent: () => jeong.current,
}));
vi.mock("@/features/hoondok/jeongseong/use-closings", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useJeongseongClosings: () => ({ data: [], isPending: false }),
}));
// 이번 주 말씀 카드 계정 원본(API-HD-134·135). 기본은 조회 실패 — 기기 고정으로 이어 가는 경우
const weekly = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), pin: vi.fn(), list: vi.fn() }));
vi.mock("@/features/hoondok/weekly/api", () => ({ weeklyAPI: weekly }));
vi.mock("@/features/hoondok/personal/personal-api", () => ({
  personalAPI: { get: vi.fn(), put: vi.fn(), clear: vi.fn() },
}));
// 받기 화면(/bookmark)은 모션을 쓰므로 어떤 카드로 열렸는지만 본다
vi.mock("@/features/hoondok/cards/components/bookmark-screen", () => ({
  BookmarkScreen: (props: { card: CardPublic }) => <p>받기 화면 {props.card.id}</p>,
}));

import { ThemeBookmarkHome } from "@/features/hoondok/jeongseong/components/theme-home";
import { useThemedCard, useThemeHomeCard } from "@/features/hoondok/jeongseong/use-theme";
import { clearPersonalCache, flushPersonal, setPersonalUser } from "@/features/hoondok/personal/account-personal";
import { PersonalBookmarkScreen } from "@/features/hoondok/personal/components/personal-bookmark-screen";
import { personalAPI } from "@/features/hoondok/personal/personal-api";
import { ANSWERS_KEY, writeAnswers } from "@/features/hoondok/personal/storage";
import { usePersonalCard, WEEK_REASON_GENERAL, WEEK_REASON_WOVEN } from "@/features/hoondok/personal/use-personal";
import { clearHoondokStorage } from "@/features/identity/clear-hoondok-storage";

// 고정 키는 문자열로 적는다 — 모듈 이름에 기대지 않고 저장 모양을 그대로 본다
const PICK_KEY = "hoondok:card:weekly-pick";
const WEEK = "2026-12-13";

function card(id: string, topic: string, volume: string): CardPublic {
  return {
    id,
    text: `본문 ${id}`,
    volume,
    chunk_id: `chunk-${id}`,
    chunk_index: 1,
    work_title: "천성경",
    source_label: `${volume} 1장 1`,
    topic,
    can_read_full_text: true,
  };
}
const COMFORT = card("c-comfort", "위로, 고난·인내", "천성경 제5편");
const THANK = card("c-thank", "감사", "천성경 제7편");
const TODAY = card("c-today", "사랑", "천성경 제1편");
const ALL = [COMFORT, THANK, TODAY];

const EMPTY_ACCOUNT = {
  interests: [],
  moods: [],
  reading_time: null,
  reading_length: null,
  updated_at: null,
} as unknown as AccountAnswers;

function wrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

function storeMoods(moods: string[]) {
  localStorage.setItem(ANSWERS_KEY, JSON.stringify({ interests: [], moods, readingTime: null, readingLength: null }));
}

function readyCard(state: { status: string; card?: CardPublic | null }) {
  return state.status === "ready" ? (state.card?.id ?? null) : undefined;
}

// 2026-12-17(목) 10:00 KST — 12월 13일(일)에 시작한 주
const DAY1 = new Date("2026-12-17T01:00:00Z");
// 2026-12-19(토) 23:00 KST — 같은 주 마지막 날
const SAT_NIGHT = new Date("2026-12-19T14:00:00Z");
// 2026-12-20(일) 04:59 KST — 아직 지난주
const SUN_0459 = new Date("2026-12-19T19:59:00Z");
// 2026-12-20(일) 05:00 KST — 다음 주가 시작된다
const DAY2 = new Date("2026-12-19T20:00:00Z");

type WeekPart = { card: CardPublic | null; basis: string | null; pinned: boolean };
function weekResponse(
  thisWeek: WeekPart,
  lastWeek: WeekPart = { card: null, basis: null, pinned: false },
  lastWeekTopics: string[] = [],
) {
  const part = (start: string, w: WeekPart) => ({
    week_start: start,
    ...w,
    pinned_on: null,
    lines: [],
    star_dates: [],
  });
  return {
    today: "2026-12-17",
    this_week: part(WEEK, thisWeek),
    last_week: part("2026-12-06", lastWeek),
    last_week_topics: lastWeekTopics,
    has_pinned_week: false,
  };
}
const EMPTY_WEEK = { card: null, basis: null, pinned: false };

beforeEach(() => {
  localStorage.clear();
  clearPersonalCache();
  session.user = null;
  session.isLoading = false;
  session.isError = false;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(DAY1);
  cards.list.mockResolvedValue({ items: ALL });
  cards.today.mockResolvedValue({ date: "2026-12-17", card: TODAY });
  vi.mocked(personalAPI.get).mockResolvedValue(EMPTY_ACCOUNT);
  weekly.get.mockRejectedValue(new Error("offline"));
  weekly.put.mockImplementation(async (pick: { card_id: string; basis: string }) =>
    weekResponse({ card: ALL.find((c) => c.id === pick.card_id) ?? null, basis: pick.basis, pinned: false }),
  );
  window.scrollTo = vi.fn();
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe("a) 같은 주에 마음을 바꿔도 이번 주 말씀 카드는 그대로", () => {
  it("useThemedCard — 카드와 고른 당시의 까닭을 유지한다", async () => {
    storeMoods(["tired"]);
    const { result } = renderHook(() => useThemedCard(null), { wrapper: wrapper() });
    await waitFor(() => expect(readyCard(result.current)).toBe(COMFORT.id));
    const reason = result.current.status === "ready" ? result.current.reason : "";
    act(() => writeAnswers({ moods: ["thankful"] }));
    expect(readyCard(result.current)).toBe(COMFORT.id);
    expect(result.current.status === "ready" && result.current.reason).toBe(reason);
  });

  it("홈 한 줄 — 마음을 바꿔도 이번 주 같은 장을 그린다", async () => {
    vi.stubEnv("NEXT_PUBLIC_HOONDOK_CARDS", "1");
    storeMoods(["tired"]);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <ThemeBookmarkHome todayCard={TODAY} serverSlot="day" />
      </QueryClientProvider>,
    );
    expect(await screen.findByText(COMFORT.text)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /이번 주 말씀 카드/ })).toHaveAttribute("href", "/bookmark");
    act(() => writeAnswers({ moods: ["thankful"] }));
    expect(screen.getByText(COMFORT.text)).toBeInTheDocument();
    expect(screen.queryByText(THANK.text)).not.toBeInTheDocument();
    vi.unstubAllEnvs();
  });
});

describe("a') 정성 홈", () => {
  it("고정한 뒤 마음을 모두 풀어도 같은 장을 그린다", async () => {
    storeMoods(["tired"]);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <ThemeBookmarkHome todayCard={TODAY} serverSlot="day" />
      </QueryClientProvider>,
    );
    expect(await screen.findByText(COMFORT.text)).toBeInTheDocument();
    await waitFor(() => expect(localStorage.getItem(PICK_KEY)).toContain(COMFORT.id));
    act(() => writeAnswers({ moods: [] }));
    expect(screen.getByText(COMFORT.text)).toBeInTheDocument();
    expect(
      screen.queryByText("요즘 마음을 고르면 내일 말씀 카드부터 그 마음에 맞춘 장이 꽂혀요"),
    ).not.toBeInTheDocument();
  });

  it("정성 조회가 실패하면 고정을 쓰지 않는다", async () => {
    session.user = { id: "u1", email: "a@b.c", display_name: "효진" };
    jeong.current = { data: undefined, isError: true, isPending: false };
    vi.mocked(personalAPI.get).mockResolvedValue({ ...EMPTY_ACCOUNT, moods: ["tired"] } as AccountAnswers);
    setPersonalUser("u1");
    await act(async () => {
      await flushPersonal("u1");
    });
    const { result } = renderHook(() => useThemeHomeCard(TODAY), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.card?.id).toBe(COMFORT.id));
    await act(async () => {
      await Promise.resolve();
    });
    expect(localStorage.getItem(`${PICK_KEY}:u1`)).toBeNull();
    jeong.current = { data: undefined, isError: false, isPending: false };
  });
});

describe("a'') 답이 하나도 없던 주", () => {
  it("오늘 편성 카드(0점 폴백)도 고정해, 처음 마음을 골라도 오늘 카드는 그대로다", async () => {
    const { result, rerender } = renderHook(() => useThemedCard(null), { wrapper: wrapper() });
    await waitFor(() => expect(readyCard(result.current)).toBe(TODAY.id));
    await waitFor(() => expect(localStorage.getItem(PICK_KEY)).toContain(TODAY.id));
    act(() => writeAnswers({ moods: ["tired"] }));
    expect(readyCard(result.current)).toBe(TODAY.id);
    vi.setSystemTime(DAY2);
    rerender();
    await waitFor(() => expect(readyCard(result.current)).toBe(COMFORT.id));
  });
});

describe("b) 다음 주(일요일 KST 05시 경계)", () => {
  it("토요일 밤·일요일 04:59 까지는 같은 장, 일요일 05:00 부터 새 답으로 다시 고른다", async () => {
    storeMoods(["tired"]);
    const { result, rerender } = renderHook(() => useThemedCard(null), { wrapper: wrapper() });
    await waitFor(() => expect(readyCard(result.current)).toBe(COMFORT.id));
    await waitFor(() => expect(JSON.parse(localStorage.getItem(PICK_KEY) ?? "{}").weekStart).toBe(WEEK));
    act(() => writeAnswers({ moods: ["thankful"] }));
    expect(readyCard(result.current)).toBe(COMFORT.id);
    vi.setSystemTime(SAT_NIGHT);
    rerender();
    expect(readyCard(result.current)).toBe(COMFORT.id);
    vi.setSystemTime(SUN_0459);
    rerender();
    expect(readyCard(result.current)).toBe(COMFORT.id);
    vi.setSystemTime(DAY2);
    rerender();
    await waitFor(() => expect(readyCard(result.current)).toBe(THANK.id));
  });
});

describe("c) 로그인 계정 답이 늦게 올 때", () => {
  it("계정 답이 오기 전 카드로 고정하지 않고, 온 뒤 고른 장을 고정한다", async () => {
    session.user = { id: "u1", email: "a@b.c", display_name: "효진" };
    // 이 기기의 예전 계정 캐시(감사해요)가 먼저 보이고, 서버의 지금 답(지쳤어요)은 늦게 온다
    localStorage.setItem(
      "hoondok:personal:account:u1",
      JSON.stringify({ interests: [], moods: ["thankful"], readingTime: null, readingLength: null }),
    );
    let resolve: (value: AccountAnswers) => void = () => {};
    vi.mocked(personalAPI.get).mockReturnValue(new Promise((r) => (resolve = r)));
    setPersonalUser("u1");
    const flushing = flushPersonal("u1");
    const { result } = renderHook(() => useThemedCard(null), { wrapper: wrapper() });
    await waitFor(() => expect(readyCard(result.current)).toBe(THANK.id));
    expect(localStorage.getItem(`${PICK_KEY}:u1`)).toBeNull();
    await act(async () => {
      resolve({ ...EMPTY_ACCOUNT, moods: ["tired"] } as AccountAnswers);
      await flushing;
    });
    await waitFor(() => expect(readyCard(result.current)).toBe(COMFORT.id));
    await waitFor(() => expect(localStorage.getItem(`${PICK_KEY}:u1`)).toContain(COMFORT.id));
  });

  it("로그인 확인 중(/me 로딩)에는 고정을 쓰지 않는다", async () => {
    session.isLoading = true;
    storeMoods(["tired"]);
    renderHook(() => useThemedCard(null), { wrapper: wrapper() });
    await act(async () => {
      await Promise.resolve();
    });
    expect(Object.keys(localStorage).filter((k) => k.startsWith(PICK_KEY))).toEqual([]);
  });

  it("로그인 확인이 실패하면(/me 오류) 비로그인 고정을 읽지도 쓰지도 않는다", async () => {
    session.isError = true;
    localStorage.setItem(PICK_KEY, JSON.stringify({ weekStart: WEEK, cardId: COMFORT.id, reason: "비로그인 까닭" }));
    storeMoods(["thankful"]);
    const { result } = renderHook(() => useThemedCard(null), { wrapper: wrapper() });
    await waitFor(() => expect(readyCard(result.current)).toBe(THANK.id));
    await act(async () => {
      await Promise.resolve();
    });
    expect(JSON.parse(localStorage.getItem(PICK_KEY) ?? "{}").reason).toBe("비로그인 까닭");
  });

  it("정성 조회 중(theme undefined)에는 useThemedCard 가 고정을 쓰지 않는다", async () => {
    storeMoods(["tired"]);
    const { result } = renderHook(() => useThemedCard(undefined), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.status).not.toBe("loading"));
    await act(async () => {
      await Promise.resolve();
    });
    expect(localStorage.getItem(PICK_KEY)).toBeNull();
  });
});

describe("d) 답 미리보기(input)", () => {
  it("고정을 읽지도 쓰지도 않고 답을 따라 바뀐다", async () => {
    localStorage.setItem(PICK_KEY, JSON.stringify({ weekStart: WEEK, cardId: COMFORT.id, reason: "예전 까닭" }));
    const { result, rerender } = renderHook(({ moods }) => usePersonalCard({ interests: [], moods }), {
      wrapper: wrapper(),
      initialProps: { moods: ["thankful"] },
    });
    await waitFor(() => expect(readyCard(result.current)).toBe(THANK.id));
    rerender({ moods: ["tired"] });
    await waitFor(() => expect(readyCard(result.current)).toBe(COMFORT.id));
    expect(JSON.parse(localStorage.getItem(PICK_KEY) ?? "{}").reason).toBe("예전 까닭");
  });

  it("고정이 없어도 미리보기는 고정을 남기지 않는다", async () => {
    const { result } = renderHook(() => usePersonalCard({ interests: [], moods: ["tired"] }), { wrapper: wrapper() });
    await waitFor(() => expect(readyCard(result.current)).toBe(COMFORT.id));
    await act(async () => {
      await Promise.resolve();
    });
    expect(localStorage.getItem(PICK_KEY)).toBeNull();
  });
});

describe("e) 고정된 카드가 목록에서 빠지면", () => {
  it("다시 고르고 새로 고정한다", async () => {
    localStorage.setItem(PICK_KEY, JSON.stringify({ weekStart: WEEK, cardId: "gone", reason: "빠진 장" }));
    storeMoods(["thankful"]);
    const { result } = renderHook(() => useThemedCard(null), { wrapper: wrapper() });
    await waitFor(() => expect(readyCard(result.current)).toBe(THANK.id));
    await waitFor(() => expect(localStorage.getItem(PICK_KEY)).toContain(THANK.id));
  });
});

describe("f) 저장소가 던져도", () => {
  it("훅이 깨지지 않고 카드를 낸다", async () => {
    vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    const personal = renderHook(() => useThemedCard(null), { wrapper: wrapper() });
    const themed = renderHook(() => useThemedCard(null), { wrapper: wrapper() });
    await waitFor(() => expect(personal.result.current.status).toBe("ready"));
    await waitFor(() => expect(themed.result.current.status).toBe("ready"));
  });
});

describe("g) 계정마다 따로", () => {
  it("A 계정의 고정을 B 계정·비로그인이 쓰지 않는다", async () => {
    localStorage.setItem(
      `${PICK_KEY}:uA`,
      JSON.stringify({ weekStart: WEEK, cardId: COMFORT.id, reason: "A 의 까닭" }),
    );
    // 비로그인
    storeMoods(["thankful"]);
    const guest = renderHook(() => useThemedCard(null), { wrapper: wrapper() });
    await waitFor(() => expect(readyCard(guest.result.current)).toBe(THANK.id));
    guest.unmount();
    // B 계정
    session.user = { id: "uB", email: "b@b.c", display_name: "B" };
    vi.mocked(personalAPI.get).mockResolvedValue({ ...EMPTY_ACCOUNT, moods: ["thankful"] } as AccountAnswers);
    setPersonalUser("uB");
    await act(async () => {
      await flushPersonal("uB");
    });
    const b = renderHook(() => useThemedCard(null), { wrapper: wrapper() });
    await waitFor(() => expect(readyCard(b.result.current)).toBe(THANK.id));
    await waitFor(() => expect(localStorage.getItem(`${PICK_KEY}:uB`)).toContain(THANK.id));
    expect(localStorage.getItem(`${PICK_KEY}:uA`)).toContain(COMFORT.id);
  });

  it("로그아웃·세션 만료는 지우기 설정과 상관없이 계정 고정 키를 지우고 비로그인 키는 둔다", () => {
    localStorage.setItem(PICK_KEY, JSON.stringify({ weekStart: WEEK, cardId: COMFORT.id, reason: "r" }));
    localStorage.setItem(
      `${PICK_KEY}:uA`,
      JSON.stringify({ weekStart: WEEK, cardId: COMFORT.id, reason: "‘지쳤어요’" }),
    );
    clearPersonalCache();
    expect(localStorage.getItem(`${PICK_KEY}:uA`)).toBeNull();
    expect(localStorage.getItem(PICK_KEY)).not.toBeNull();
  });

  it("하루 고정 시절의 계정 키(hoondok:card:daily-pick:*)도 로그아웃 때 지운다", () => {
    localStorage.setItem(
      "hoondok:card:daily-pick:uA",
      JSON.stringify({ date: "2026-12-17", cardId: COMFORT.id, reason: "r" }),
    );
    clearPersonalCache();
    expect(localStorage.getItem("hoondok:card:daily-pick:uA")).toBeNull();
  });

  it("로그아웃 '기기 기록 지우기'가 고정 키를 지운다", () => {
    localStorage.setItem(PICK_KEY, JSON.stringify({ weekStart: WEEK, cardId: COMFORT.id, reason: "r" }));
    localStorage.setItem(`${PICK_KEY}:uA`, JSON.stringify({ weekStart: WEEK, cardId: COMFORT.id, reason: "r" }));
    clearHoondokStorage();
    expect(Object.keys(localStorage).filter((k) => k.startsWith(PICK_KEY))).toEqual([]);
  });
});

describe("h) 정성 빌드에서 홈과 /bookmark 는 같은 장", () => {
  // 감사(정성 전용 주제) → THANK. 21일 중 7일째 진행 중
  const PERIOD = {
    id: "p1",
    topic: "감사",
    resolution: null,
    duration_days: 21,
    started_on: "2026-12-11",
    reminder_time: "05:30:00",
    status: "active",
    progress: { end_on: "2026-12-31", done_days: 5, missed_days: 1, remaining_days: 14, percent: 24, state: "active" },
  };

  async function loginWith(moods: string[]) {
    vi.stubEnv("NEXT_PUBLIC_HOONDOK_CARDS", "1");
    session.user = { id: "u1", email: "a@b.c", display_name: "효진" };
    jeong.current = { data: { period: PERIOD, last_ended: null }, isError: false, isPending: false };
    vi.mocked(personalAPI.get).mockResolvedValue({ ...EMPTY_ACCOUNT, moods } as AccountAnswers);
    setPersonalUser("u1");
    await act(async () => {
      await flushPersonal("u1");
    });
  }

  function renderBookmark() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={client}>
        <PersonalBookmarkScreen todayCard={TODAY} today="2026-12-17" empty={<p>빈 상태</p>} />
      </QueryClientProvider>,
    );
  }

  afterEach(() => {
    jeong.current = { data: undefined, isError: false, isPending: false };
    vi.unstubAllEnvs();
  });

  it("답 없이 정성 주제만 있으면 /bookmark 도 홈처럼 주제로 고른 장을 받는다", async () => {
    await loginWith([]);
    weekly.get.mockResolvedValue(weekResponse(EMPTY_WEEK));
    const home = renderHook(() => useThemeHomeCard(TODAY), { wrapper: wrapper() });
    await waitFor(() => expect(home.result.current.card?.id).toBe(THANK.id));
    // 개인 정성 주제로 고른 장은 jeongseong 으로 넣는다
    await waitFor(() => expect(weekly.put).toHaveBeenCalledWith({ card_id: THANK.id, basis: "jeongseong" }));
    home.unmount();
    renderBookmark();
    expect(await screen.findByText(`받기 화면 ${THANK.id}`)).toBeInTheDocument();
  });

  it("주일에 지난주를 꽂은 뒤 늦게 넣어도 고를 때의 종류(jeongseong)로 넣는다", async () => {
    await loginWith([]);
    const lastWeek = { card: COMFORT, basis: "general", pinned: false };
    weekly.get.mockResolvedValue(weekResponse(EMPTY_WEEK, lastWeek));
    const before = renderHook(() => useThemeHomeCard(TODAY), { wrapper: wrapper() });
    await waitFor(() => expect(localStorage.getItem(`${PICK_KEY}:u1`)).toContain(THANK.id));
    expect(weekly.put).not.toHaveBeenCalled();
    before.unmount();
    // 꽂은 뒤 다시 들어오면 기기 고정에서 읽은 장이라 고른 결과(pick)는 없다
    weekly.get.mockResolvedValue(weekResponse(EMPTY_WEEK, { ...lastWeek, pinned: true }));
    renderHook(() => useThemeHomeCard(TODAY), { wrapper: wrapper() });
    await waitFor(() => expect(weekly.put).toHaveBeenCalledWith({ card_id: THANK.id, basis: "jeongseong" }));
  });

  it("/bookmark 를 먼저 열어도(아침 알림) 홈과 같은 장이다", async () => {
    await loginWith(["tired"]);
    renderBookmark();
    expect(await screen.findByText(`받기 화면 ${THANK.id}`)).toBeInTheDocument();
    const home = renderHook(() => useThemeHomeCard(TODAY), { wrapper: wrapper() });
    await waitFor(() => expect(home.result.current.card?.id).toBe(THANK.id));
  });
});

describe("i) 로그인 계정의 이번 주 말씀 카드(API-HD-134·135)", () => {
  async function login(moods: string[]) {
    session.user = { id: "u1", email: "a@b.c", display_name: "효진" };
    vi.mocked(personalAPI.get).mockResolvedValue({ ...EMPTY_ACCOUNT, moods } as AccountAnswers);
    setPersonalUser("u1");
    await act(async () => {
      await flushPersonal("u1");
    });
  }

  it("계정에 이번 주 장이 있으면 기기 답과 상관없이 그 장을 쓰고 다시 넣지 않는다", async () => {
    await login(["tired"]);
    weekly.get.mockResolvedValue(weekResponse({ card: TODAY, basis: "general", pinned: false }));
    const { result } = renderHook(() => useThemedCard(null), { wrapper: wrapper() });
    await waitFor(() => expect(readyCard(result.current)).toBe(TODAY.id));
    expect(result.current.status === "ready" && result.current.reason).toBe(WEEK_REASON_GENERAL);
    await waitFor(() => expect(localStorage.getItem(`${PICK_KEY}:u1`)).toContain(TODAY.id));
    expect(weekly.put).not.toHaveBeenCalled();
  });

  it("이번 주 행이 없으면 기기가 고른 장을 종류(basis)만 붙여 한 번 넣는다", async () => {
    await login(["tired"]);
    weekly.get.mockResolvedValue(weekResponse(EMPTY_WEEK));
    const { result, rerender } = renderHook(() => useThemedCard(null), { wrapper: wrapper() });
    await waitFor(() => expect(readyCard(result.current)).toBe(COMFORT.id));
    await waitFor(() => expect(weekly.put).toHaveBeenCalledTimes(1));
    expect(weekly.put).toHaveBeenCalledWith({ card_id: COMFORT.id, basis: "general" });
    rerender();
    await act(async () => {
      await Promise.resolve();
    });
    expect(weekly.put).toHaveBeenCalledTimes(1);
  });

  it("지난주가 아직 정원에 안 꽂혔으면(주일 아침) 이번 주 장을 넣지 않는다", async () => {
    await login(["tired"]);
    weekly.get.mockResolvedValue(weekResponse(EMPTY_WEEK, { card: THANK, basis: "general", pinned: false }));
    const { result } = renderHook(() => useThemedCard(null), { wrapper: wrapper() });
    await waitFor(() => expect(readyCard(result.current)).toBe(COMFORT.id));
    await act(async () => {
      await Promise.resolve();
    });
    expect(weekly.put).not.toHaveBeenCalled();
  });

  it("A.4 2단계 — 정성 주제가 없으면 지난주 엮은 주제가 요즘 마음보다 먼저이고 woven 으로 넣는다", async () => {
    await login(["tired"]);
    weekly.get.mockResolvedValue(weekResponse(EMPTY_WEEK, EMPTY_WEEK, ["감사"]));
    const { result } = renderHook(() => useThemedCard(null), { wrapper: wrapper() });
    await waitFor(() => expect(readyCard(result.current)).toBe(THANK.id));
    expect(result.current.status === "ready" && result.current.reason).toBe("지난주 엮은 ‘감사’에 맞춘 한 장");
    await waitFor(() => expect(weekly.put).toHaveBeenCalledWith({ card_id: THANK.id, basis: "woven" }));
  });

  it("A.4 2단계 — 엮은 주제와 맞는 장이 없으면 요즘 마음으로 고른다", async () => {
    await login(["tired"]);
    weekly.get.mockResolvedValue(weekResponse(EMPTY_WEEK, EMPTY_WEEK, ["없는 주제"]));
    const { result } = renderHook(() => useThemedCard(null), { wrapper: wrapper() });
    await waitFor(() => expect(readyCard(result.current)).toBe(COMFORT.id));
    await waitFor(() => expect(weekly.put).toHaveBeenCalledWith({ card_id: COMFORT.id, basis: "general" }));
  });

  it("다른 기기가 woven 으로 넣은 장은 엮은 주제 까닭 문장으로 보인다", async () => {
    await login(["tired"]);
    weekly.get.mockResolvedValue(weekResponse({ card: TODAY, basis: "woven", pinned: false }));
    const { result } = renderHook(() => useThemedCard(null), { wrapper: wrapper() });
    await waitFor(() => expect(readyCard(result.current)).toBe(TODAY.id));
    expect(result.current.status === "ready" && result.current.reason).toBe(WEEK_REASON_WOVEN);
  });

  it("비로그인은 계정을 부르지 않는다", async () => {
    storeMoods(["tired"]);
    const { result } = renderHook(() => useThemedCard(null), { wrapper: wrapper() });
    await waitFor(() => expect(readyCard(result.current)).toBe(COMFORT.id));
    expect(weekly.get).not.toHaveBeenCalled();
    expect(weekly.put).not.toHaveBeenCalled();
  });
});
