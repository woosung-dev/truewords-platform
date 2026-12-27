import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { CardPublic } from "@truewords/api-client-ts/types";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// 보내기 인사(DEC-PWA-042, D25): 인사 복사 → 보내기 시트(주일 접기는 지난주 책갈피, 정성 마친 날은 이번 주 말씀 카드) → 보낸 뒤 인사 토스트.
// 시트 자체는 hoondok-cards·kakao-share 테스트가 맡는다. 여기서는 결과(onDone)를 바로 고를 수 있는 자리로 바꿔 끼운다.
const marked = vi.hoisted(() => ({ mutate: vi.fn() }));
vi.mock("@/features/hoondok/cards/use-cards", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/hoondok/cards/use-cards")>()),
  useMarkShared: () => marked,
  useMyCards: () => ({ data: { items: [] } }),
  useCardReceipt: () => ({ isResolved: true, isReceived: false }),
}));
vi.mock("@/features/hoondok/cards/components/share-sheet", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/hoondok/cards/components/share-sheet")>();
  const outcomes = ["file", "link", "kakao", "clipboard", "copied", "cancelled"] as const;
  return {
    ...actual,
    ShareSheet: ({
      card,
      onClose,
      onDone,
      toast,
    }: {
      card: CardPublic;
      onClose: () => void;
      onDone: (outcome: (typeof outcomes)[number]) => void;
      toast?: ReactNode;
    }) => (
      <div role="dialog" aria-label="보내기 시트">
        <p>시트 카드: {card.text}</p>
        {outcomes.map((outcome) => (
          <button key={outcome} type="button" onClick={() => onDone(outcome)}>
            결과 {outcome}
          </button>
        ))}
        <button type="button" onClick={onClose}>
          시트 닫기
        </button>
        {toast}
      </div>
    ),
  };
});
const session = vi.hoisted(() => ({ user: null as { id: string; email: string; display_name: string } | null }));
vi.mock("@/features/identity/use-current-user", () => ({
  CURRENT_USER_KEY: ["hoondok", "me"],
  useCurrentUser: () => ({ user: session.user, isLoading: false, isError: false, refetch: vi.fn() }),
}));
vi.mock("@/features/hoondok/cards/use-meditation-cards", () => ({
  useMeditationCards: () => ({ data: { items: [] } }),
}));
const weekly = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), pin: vi.fn(), list: vi.fn() }));
vi.mock("@/features/hoondok/weekly/api", () => ({ weeklyAPI: weekly }));
vi.mock("@/features/hoondok/meditate/use-ai-daily", () => ({ useAiDailyToday: () => ({ data: undefined }) }));
const theme = vi.hoisted(() => ({
  state: null as unknown,
  card: undefined as unknown,
  officialToClose: null as unknown,
}));
vi.mock("@/features/hoondok/jeongseong/use-theme", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/hoondok/jeongseong/use-theme")>()),
  useThemeJeongseong: () => ({
    state: theme.state,
    isError: false,
    isLoggedIn: true,
    official: theme.officialToClose,
    officialToClose: theme.officialToClose,
  }),
  useThemeHomeCard: () => ({ card: theme.card, active: null, picked: { status: "loading" } }),
}));

import {
  GREETING_TOAST,
  SUNDAY_GREETING,
  THANKS_GREETING,
  useGreetingShare,
} from "@/features/hoondok/cards/greeting-share";
import { JeongseongCloseScreen } from "@/features/hoondok/jeongseong/components/theme-screens";
import { formatKstDate, weekStartOf } from "@/features/hoondok/today";
import type { WeeklyBookmarkWeek } from "@/features/hoondok/weekly/api";
import { SundayFold } from "@/features/hoondok/weekly/components/week-home";

const CARD: CardPublic = {
  id: "c-week",
  text: "사랑은 주고 잊어버리는 것입니다.",
  volume: "천성경 제1편",
  chunk_id: "chunk-1",
  chunk_index: 1,
  work_title: "천성경",
  source_label: "천성경 제1편 1장 1",
  topic: "사랑",
  can_read_full_text: true,
};
const LAST_CARD: CardPublic = { ...CARD, id: "c-last", text: "참된 사랑은 위하여 사는 것입니다." };
const USER = { id: "u1", email: "a@b.c", display_name: "효진" };

function wrap(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function Harness({ userId }: { userId: string | null }) {
  const greeting = useGreetingShare(userId);
  return (
    <>
      <button type="button" onClick={() => greeting.send(CARD, SUNDAY_GREETING)}>
        인사와 함께 보내기
      </button>
      {greeting.sheet}
      <p data-testid="page-toast">{greeting.toast}</p>
    </>
  );
}

function stubClipboard(writeText: unknown) {
  Object.defineProperty(navigator, "clipboard", { value: writeText ? { writeText } : undefined, configurable: true });
}

beforeEach(() => {
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.open = true;
    },
  });

  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => {
  Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
  session.user = null;
  theme.state = null;
  theme.card = undefined;
  theme.officialToClose = null;
  vi.clearAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  stubClipboard(undefined);
});

describe("인사 복사와 시트", () => {
  it("누르면 인사 문장만 복사하고 이 카드로 시트를 연다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    stubClipboard(writeText);
    render(wrap(<Harness userId="u1" />));
    fireEvent.click(screen.getByRole("button", { name: "인사와 함께 보내기" }));
    expect(writeText).toHaveBeenCalledWith(SUNDAY_GREETING);
    expect(screen.getByRole("dialog", { name: "보내기 시트" })).toHaveTextContent(CARD.text);
  });

  it("복사가 됐고 카드가 나가면(다른 앱) 시트를 닫고 인사 토스트, 건넴 표시", async () => {
    stubClipboard(vi.fn().mockResolvedValue(undefined));
    render(wrap(<Harness userId="u1" />));
    fireEvent.click(screen.getByRole("button", { name: "인사와 함께 보내기" }));
    fireEvent.click(screen.getByRole("button", { name: "결과 file" }));
    await waitFor(() => expect(screen.getByTestId("page-toast")).toHaveTextContent(GREETING_TOAST));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(marked.mutate).toHaveBeenCalledWith(CARD.id);
    // 2.4초 뒤 사라진다. 토스트 효과(타이머 등록)가 늦게 돌 수 있어 밀린 일을 먼저 비운 뒤 시간을 넘긴다
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2500);
    });
    expect(screen.getByTestId("page-toast")).toBeEmptyDOMElement();
  });

  it("카카오는 시트를 열어 둔 채 시트 안에 인사 토스트를 띄운다", async () => {
    stubClipboard(vi.fn().mockResolvedValue(undefined));
    render(wrap(<Harness userId={null} />));
    fireEvent.click(screen.getByRole("button", { name: "인사와 함께 보내기" }));
    fireEvent.click(screen.getByRole("button", { name: "결과 kakao" }));
    const sheet = screen.getByRole("dialog", { name: "보내기 시트" });
    await waitFor(() => expect(sheet).toHaveTextContent(GREETING_TOAST));
    // 비로그인은 건넴 표시를 하지 않는다
    expect(marked.mutate).not.toHaveBeenCalled();
  });

  it.each([
    ["거절", () => vi.fn().mockRejectedValue(new Error("denied"))],
    ["클립보드 없음", () => undefined],
  ])("복사가 %s 이어도 오류 없이 시트를 열고, 보낸 뒤에는 평소 토스트", async (_name, make) => {
    const writeText = make();
    stubClipboard(writeText);
    render(wrap(<Harness userId="u1" />));
    fireEvent.click(screen.getByRole("button", { name: "인사와 함께 보내기" }));
    expect(screen.getByRole("dialog", { name: "보내기 시트" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "결과 link" }));
    await waitFor(() => expect(screen.getByTestId("page-toast")).toHaveTextContent("보냈어요"));
    expect(screen.getByTestId("page-toast")).not.toHaveTextContent(GREETING_TOAST);
  });

  it("글로 복사하면 인사가 덮이므로 그 뒤 카카오로 보내도 인사 토스트를 띄우지 않는다", async () => {
    stubClipboard(vi.fn().mockResolvedValue(undefined));
    render(wrap(<Harness userId="u1" />));
    fireEvent.click(screen.getByRole("button", { name: "인사와 함께 보내기" }));
    fireEvent.click(screen.getByRole("button", { name: "결과 copied" }));
    const sheet = screen.getByRole("dialog", { name: "보내기 시트" });
    await waitFor(() => expect(sheet).toHaveTextContent("말씀과 출처·링크를 글로 복사했어요"));
    fireEvent.click(screen.getByRole("button", { name: "결과 kakao" }));
    await waitFor(() => expect(sheet).toHaveTextContent("카카오톡 공유 창을 열었어요"));
    expect(sheet).not.toHaveTextContent(GREETING_TOAST);
  });

  it("닫거나 취소하면 토스트가 없다", async () => {
    stubClipboard(vi.fn().mockResolvedValue(undefined));
    render(wrap(<Harness userId="u1" />));
    fireEvent.click(screen.getByRole("button", { name: "인사와 함께 보내기" }));
    fireEvent.click(screen.getByRole("button", { name: "결과 cancelled" }));
    fireEvent.click(screen.getByRole("button", { name: "시트 닫기" }));
    await act(async () => {});
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByTestId("page-toast")).toBeEmptyDOMElement();
    expect(marked.mutate).not.toHaveBeenCalled();
  });
});

function week(start: string, patch: Partial<WeeklyBookmarkWeek> = {}): WeeklyBookmarkWeek {
  return {
    week_start: start,
    card: CARD,
    basis: "general",
    opened: true,
    pinned: false,
    pinned_on: null,
    lines: [],
    star_dates: [],
    ...patch,
  };
}

describe("주일 접기 (SCR-PWA-039)", () => {
  function sundayWith(lastCard: CardPublic | null) {
    vi.setSystemTime(new Date("2026-12-20T01:00:00Z")); // KST 일 10:00
    const today = formatKstDate().iso;
    session.user = USER;
    weekly.get.mockResolvedValue({
      today,
      this_week: week(weekStartOf(today)),
      last_week: week("2026-12-13", { card: lastCard }),
      last_week_topics: [],
      has_pinned_week: true,
    });
  }

  it("접기 카드 아래 인사 줄 — 보내기를 누르면 인사를 복사하고 화면에 보이는 지난주 말씀 카드로 시트를 연다", async () => {
    sundayWith(LAST_CARD);
    const writeText = vi.fn().mockResolvedValue(undefined);
    stubClipboard(writeText);
    render(wrap(<SundayFold sendCard={CARD} />));
    fireEvent.click(await screen.findByRole("button", { name: /지난주 돌아보기/ }));
    expect(
      await screen.findByText(`이 말씀이 필요한 사람이 떠오르나요? “${SUNDAY_GREETING}” 한 마디와 함께 보내 보세요.`),
    ).toBeInTheDocument();
    expect(screen.getByRole("article", { name: "지난주 말씀 카드" })).toHaveTextContent(LAST_CARD.text);
    fireEvent.click(screen.getByRole("button", { name: "보내기" }));
    expect(writeText).toHaveBeenCalledWith(SUNDAY_GREETING);
    const sheet = screen.getByRole("dialog", { name: "보내기 시트" });
    expect(sheet).toHaveTextContent(`시트 카드: ${LAST_CARD.text}`);
    expect(sheet).not.toHaveTextContent(CARD.text);
    fireEvent.click(screen.getByRole("button", { name: "결과 link" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(GREETING_TOAST));
    expect(marked.mutate).toHaveBeenCalledWith(LAST_CARD.id);
  });

  it("지난주 말씀 카드가 없으면 이번 주 말씀 카드로 시트를 연다", async () => {
    sundayWith(null);
    stubClipboard(vi.fn().mockResolvedValue(undefined));
    render(wrap(<SundayFold sendCard={CARD} />));
    fireEvent.click(await screen.findByRole("button", { name: /지난주 돌아보기/ }));
    fireEvent.click(await screen.findByRole("button", { name: "보내기" }));
    expect(screen.getByRole("dialog", { name: "보내기 시트" })).toHaveTextContent(`시트 카드: ${CARD.text}`);
  });
});

describe("정성 마친 날 (시안 13 ②)", () => {
  const STATE = {
    kind: "active",
    isClosed: false,
    isLastDay: true,
    day: 21,
    theme: [],
    period: {
      id: "p1",
      topic: "가족을 위해 · 감사",
      resolution: null,
      duration_days: 21,
      started_on: "2026-11-27",
      progress: { end_on: "2026-12-17" },
    },
  };

  async function finish() {
    session.user = USER;
    theme.state = STATE;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ period_id: "p1", closed_on: "2026-12-17", card_id: null, note: "", way: "keep" }),
            {
              status: 200,
              headers: { "Content-Type": "application/json" },
            },
          ),
      ),
    );
    render(wrap(<JeongseongCloseScreen />));
    fireEvent.click(await screen.findByRole("button", { name: "정성 마치기" }));
    await screen.findByRole("heading", { name: "21일 정성을 다 채웠어요" });
  }

  it("마친 뒤 감사 카드 — 이번 주 말씀 카드를 보이고, 말씀을 고르면 감사 인사를 복사하고 그 장으로 시트를 연다", async () => {
    theme.card = CARD;
    const writeText = vi.fn().mockResolvedValue(undefined);
    stubClipboard(writeText);
    await finish();
    expect(screen.getByText("함께 기도해 준 분이 떠오르나요?")).toBeInTheDocument();

    expect(screen.getByText("이번 주 말씀 카드")).toBeInTheDocument();
    weekly.get.mockResolvedValue({ this_week: week("2026-12-13"), last_week: week("2026-12-06") });
    weekly.list.mockResolvedValue({ items: [] });
    fireEvent.click(screen.getByRole("button", { name: "감사 인사 보내기" }));
    expect(writeText).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: "이 말씀으로 감사 인사 보내기" }));
    expect(writeText).toHaveBeenCalledWith(THANKS_GREETING);
    expect(screen.getByRole("dialog", { name: "보내기 시트" })).toHaveTextContent(`시트 카드: ${CARD.text}`);
  });

  it("이번 주 말씀 카드를 모르면 감사 카드만 뺀다", async () => {
    theme.card = null;
    await finish();
    expect(screen.getByRole("button", { name: "감사 인사 보내기" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "홈으로" })).toBeInTheDocument();
  });
});

describe("공식 정성 마친 날 (시안 13 — 공식 정성도 같은 화면)", () => {
  const OFFICIAL = {
    id: "p-official",
    official_id: "o1",
    name: "협회 40일 특별정성",
    intro: "",
    notice_url: null,
    started_on: "2026-11-08",
    duration_days: 40,
    joined_on: "2026-11-08",
    status: "active",
    today_day: 40,
    progress: { end_on: "2026-12-17", done_days: 30, missed_days: 9, remaining_days: 0, percent: 75, state: "active" },
  };

  function stubSave() {
    const fetchSpy = vi.fn(
      async (..._args: unknown[]) =>
        new Response(
          JSON.stringify({ period_id: OFFICIAL.id, closed_on: "2026-12-17", card_id: null, note: "", way: "keep" }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
    );
    // 마치기 화면이 읽는 오늘 편성(없음)·훈독 기록은 저장과 따로 답한다 — 오늘 편성이 없으면 마치기를 막지 않는다
    vi.stubGlobal("fetch", async (...args: unknown[]) => {
      const [input] = args as [RequestInfo | URL];
      const url = String(input instanceof Request ? input.url : input);
      if (url.endsWith("/hoondok/ai-daily/today")) return new Response("null", { status: 200 });
      if (url.endsWith("/hoondok/me/meditate/record"))
        return new Response(JSON.stringify({ record: null }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      return fetchSpy(...args);
    });
    return fetchSpy;
  }

  it("한 줄 칸 없이 이름으로 보이고, 마치면 그 참여 행에 한 번만 저장(그만하기 없음) — 마친 뒤 감사 카드", async () => {
    session.user = USER;
    // 내 정성도 오늘 끝나는 날이어도 official 화면은 공식 정성만 다룬다
    theme.state = { kind: "active", isClosed: false, isLastDay: false, day: 3, theme: [], period: { id: "p1" } };
    theme.officialToClose = OFFICIAL;
    theme.card = CARD;
    const writeText = vi.fn().mockResolvedValue(undefined);
    stubClipboard(writeText);
    const fetchSpy = stubSave();
    render(wrap(<JeongseongCloseScreen official />));

    expect(await screen.findByRole("heading", { name: "오늘이 마지막 날" })).toBeInTheDocument();
    // 공식 정성은 이름이 제목, 라벨은 '협회 정성 · N일', 나의 한 줄 칸이 없다
    expect(screen.getByRole("heading", { name: "협회 40일 특별정성" })).toBeInTheDocument();
    expect(screen.getByText("협회 정성 · 40일")).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByText("나의 한 줄")).toBeNull();
    await screen.findByRole("button", { name: "정성 마치기" });

    fireEvent.click(screen.getByRole("button", { name: "정성 마치기" }));
    await screen.findByRole("heading", { name: "40일 정성을 다 채웠어요" });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [input, init] = fetchSpy.mock.calls[0] as [RequestInfo | URL, RequestInit | undefined];
    expect(String(input instanceof Request ? input.url : input)).toMatch(
      /\/hoondok\/me\/jeongseong\/closings\/p-official$/,
    );
    expect(init?.method).toBe("PUT");
    expect(JSON.parse(String(init?.body))).toEqual({ note: "", way: "keep" });

    weekly.get.mockResolvedValue({ this_week: week("2026-12-13"), last_week: week("2026-12-06") });
    weekly.list.mockResolvedValue({ items: [] });
    fireEvent.click(screen.getByRole("button", { name: "감사 인사 보내기" }));
    expect(writeText).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: "이 말씀으로 감사 인사 보내기" }));
    expect(writeText).toHaveBeenCalledWith(THANKS_GREETING);
    expect(screen.getByRole("dialog", { name: "보내기 시트" })).toHaveTextContent(`시트 카드: ${CARD.text}`);
  });

  it("마지막 날이 아니거나 이미 마쳤으면(officialToClose 없음) 마칠 정성이 없다 — 내 정성으로 돌아가지 않는다", async () => {
    session.user = USER;
    theme.state = {
      kind: "active",
      isClosed: false,
      isLastDay: true,
      day: 21,
      theme: [],
      period: {
        id: "p1",
        topic: "가족을 위해",
        resolution: null,
        duration_days: 21,
        started_on: "2026-11-27",
        progress: { end_on: "2026-12-17" },
      },
    };
    const fetchSpy = stubSave();
    render(wrap(<JeongseongCloseScreen official />));
    expect(await screen.findByRole("heading", { name: "마칠 정성이 없어요" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "정성 마치기" })).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
