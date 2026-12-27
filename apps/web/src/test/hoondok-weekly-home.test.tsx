import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import type { CardPublic } from "@truewords/api-client-ts/types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// 이번 주 말씀 카드 홈 한 줄 덧말 · 주일 아침 지난주 접기 카드 꽂기 (SCR-PWA-038·039, A.7·A.10)
const session = vi.hoisted(() => ({ user: null as { id: string; email: string; display_name: string } | null }));
vi.mock("@/features/identity/use-current-user", () => ({
  CURRENT_USER_KEY: ["hoondok", "me"],
  useCurrentUser: () => ({ user: session.user, isLoading: false, isError: false, refetch: vi.fn() }),
}));
const receipt = vi.hoisted(() => ({ isResolved: true, isReceived: true, markReceived: vi.fn() }));
vi.mock("@/features/hoondok/cards/use-cards", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/hoondok/cards/use-cards")>()),
  useCardReceipt: () => receipt,
}));
const weekly = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), pin: vi.fn(), list: vi.fn() }));
vi.mock("@/features/hoondok/weekly/api", () => ({ weeklyAPI: weekly }));
// 비로그인 엮인 줄: 오늘 마친 줄(guest.line)과 오늘 AI 훈독의 책 이름(guest.aiDaily). 기본은 둘 다 없음
const guest = vi.hoisted(() => ({
  line: null as string | null,
  aiDaily: undefined as { work_title: string | null } | undefined,
}));
vi.mock("@/features/hoondok/meditate/use-ai-daily", () => ({ useAiDailyToday: () => ({ data: guest.aiDaily }) }));
vi.mock("@/features/hoondok/weekly/use-weekly", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/hoondok/weekly/use-weekly")>()),
  useGuestTodayLine: (enabled: boolean) => (enabled ? guest.line : null),
}));

import { formatKstDate, weekStartOf } from "@/features/hoondok/today";
import type { WeeklyBookmarkResponse, WeeklyBookmarkWeek } from "@/features/hoondok/weekly/api";
import { SundayFold, WeeklyBookmarkHome } from "@/features/hoondok/weekly/components/week-home";
import {
  PINNED_TOAST,
  WeekOpen,
  WeekOpenProvider,
  weekOpenReason,
} from "@/features/hoondok/weekly/components/week-open";
import { WeekWovenLines } from "@/features/hoondok/weekly/components/week-woven";
import {
  lineDateLabel,
  lineShortLabel,
  pinnedLabel,
  weekLineNote,
  weekRangeLabel,
} from "@/features/hoondok/weekly/format";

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

function response(
  thisWeek: WeeklyBookmarkWeek,
  lastWeek: WeeklyBookmarkWeek,
  today: string,
  hasPinnedWeek = true,
): WeeklyBookmarkResponse {
  return { today, this_week: thisWeek, last_week: lastWeek, last_week_topics: [], has_pinned_week: hasPinnedWeek };
}

function renderHome() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <WeekOpenProvider>
        <SundayFold sendCard={CARD} />
        <WeeklyBookmarkHome card={CARD} />
      </WeekOpenProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  receipt.isReceived = true;
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
  session.user = null;
  guest.line = null;
  guest.aiDaily = undefined;
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe("주 경계(일요일 KST 05시)", () => {
  it.each([
    ["2026-12-18T19:59:00Z", "2026-12-13"], // 토 04:59 — 서비스 하루는 금
    ["2026-12-19T19:59:00Z", "2026-12-13"], // 일 04:59 — 아직 토요일 밤
    ["2026-12-19T20:00:00Z", "2026-12-20"], // 일 05:00 — 새 주
    ["2026-12-20T19:59:00Z", "2026-12-20"], // 월 04:59
    ["2026-12-20T20:00:00Z", "2026-12-20"], // 월 05:00
  ])("%s 는 %s 에 시작한 주", (now, start) => {
    expect(weekStartOf(formatKstDate(new Date(now)).iso)).toBe(start);
  });
});

describe("표기", () => {
  it("주 범위와 엮인 줄 날짜", () => {
    expect(weekRangeLabel("2026-12-13")).toBe("12월 13일 – 19일");
    expect(weekRangeLabel("2026-12-27")).toBe("12월 27일 – 1월 2일");
    expect(lineDateLabel("2026-12-17")).toBe("12월 17일 목요일");
    expect(lineShortLabel("2026-12-16")).toBe("12.16 수");
  });

  it("꽂은 직후 열린 말씀 카드 이유 줄 — 정성 주제 이름(칩 글자)을 넣고 '~위해'면 '드리는 정성'", () => {
    expect(weekOpenReason("jeongseong", ["가족을 위해"])).toBe("가정을 위해 드리는 정성에 맞춰 골랐어요");
    expect(weekOpenReason("jeongseong", ["건강", "가족을 위해"])).toBe(
      "건강 · 가정을 위해 드리는 정성에 맞춰 골랐어요",
    );
    expect(weekOpenReason("jeongseong", ["감사"])).toBe("감사 정성에 맞춰 골랐어요");
    expect(weekOpenReason("jeongseong", [])).toBe("정성 주제에 맞춰 골랐어요.");
    expect(weekOpenReason("woven", ["감사"])).toBe("지난주 엮은 주제에 맞춰 골랐어요.");
    expect(weekOpenReason("general", [])).toBe("이번 주에 고른 한 장이에요.");
  });

  it("홈 덧말은 오늘 줄이 있을 때만, 토요일은 '다 엮였어요'", () => {
    expect(weekLineNote(false, "2026-12-17")).toBeNull();
    expect(weekLineNote(true, "2026-12-17")).toBe("· 오늘 줄이 엮였어요");
    expect(weekLineNote(true, "2026-12-19")).toBe("· 다 엮였어요");
    expect(weekLineNote(true, "2026-12-20")).toBe("· 오늘 줄이 엮였어요");
  });

  it("엮인 줄이 없고 오늘 새 말씀 카드가 열렸으면 '새로 열렸어요', 엮인 줄이 먼저다", () => {
    expect(weekLineNote(false, "2026-12-20", true)).toBe("· 새로 열렸어요");
    expect(weekLineNote(true, "2026-12-20", true)).toBe("· 오늘 줄이 엮였어요");
    expect(weekLineNote(true, "2026-12-19", true)).toBe("· 다 엮였어요");
    expect(weekLineNote(false, "2026-12-20", false)).toBeNull();
  });

  it("정원 꽂힌 날: 오늘 · 지난 주일 · 그 밖은 날짜", () => {
    expect(pinnedLabel(null, "2026-12-20")).toBeNull();
    expect(pinnedLabel("2026-12-20", "2026-12-20")).toBe("오늘 꽂아 두었어요");
    expect(pinnedLabel("2026-12-13", "2026-12-17")).toBe("지난 주일에 꽂아 두었어요");
    expect(pinnedLabel("2026-12-13", "2026-12-20")).toBe("지난 주일에 꽂아 두었어요");
    expect(pinnedLabel("2026-12-06", "2026-12-17")).toBe("12월 6일에 꽂아 두었어요");
    expect(pinnedLabel("2026-12-14", "2026-12-17")).toBe("12월 14일에 꽂아 두었어요");
  });
});

describe("홈 한 줄", () => {
  it("미수령 카드의 내용은 숨기고 봉투로 상세에 진입한다", async () => {
    vi.setSystemTime(new Date("2026-12-17T03:00:00Z")); // KST 목 12:00
    session.user = { id: "u1", email: "a@b.c", display_name: "효진" };
    weekly.get.mockResolvedValue(
      response(
        week("2026-12-13", { lines: [{ open_date: "2026-12-17", text: "위하여 사는 삶", work_title: "천성경" }] }),
        week("2026-12-06", { pinned: true }),
        "2026-12-17",
      ),
    );
    receipt.isReceived = false;
    renderHome();
    expect(await screen.findByText("봉투 열기")).toBeInTheDocument();
    expect(screen.queryByText(CARD.text)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /봉투 열기/ })).toHaveAttribute("href", "/bookmark");
  });

  it("오늘 줄이 엮였으면 덧말을 붙이고 /bookmark 로 잇는다", async () => {
    vi.setSystemTime(new Date("2026-12-17T03:00:00Z")); // KST 목 12:00
    session.user = { id: "u1", email: "a@b.c", display_name: "효진" };
    weekly.get.mockResolvedValue(
      response(
        week("2026-12-13", { lines: [{ open_date: "2026-12-17", text: "위하여 사는 삶", work_title: "천성경" }] }),
        week("2026-12-06", { pinned: true }),
        "2026-12-17",
      ),
    );
    const { container } = renderHome();
    expect(await screen.findByText("· 오늘 줄이 엮였어요")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /이번 주 말씀 카드/ })).toHaveAttribute("href", "/bookmark");
    // 아이콘 대신 /bookmark 카드와 같은 기본 사진 썸네일
    expect(container.querySelector(".wk-line__img")?.getAttribute("src")).toMatch(/^\/hoondok\/photos\/.+\.webp$/);
  });

  it("로그인: 지난주가 오늘 꽂혀 새 말씀 카드가 열렸으면 '새로 열렸어요'", async () => {
    vi.setSystemTime(new Date("2026-12-20T01:00:00Z")); // KST 주일 10:00
    session.user = { id: "u1", email: "a@b.c", display_name: "효진" };
    weekly.get.mockResolvedValue(
      response(week("2026-12-20"), week("2026-12-13", { pinned: true, pinned_on: "2026-12-20" }), "2026-12-20"),
    );
    renderHome();
    expect(await screen.findByText("· 새로 열렸어요")).toBeInTheDocument();
  });

  it("오늘 줄이 엮였으면 새로 열렸어도 '오늘 줄이 엮였어요' 하나만", async () => {
    vi.setSystemTime(new Date("2026-12-20T03:00:00Z")); // KST 주일 12:00
    session.user = { id: "u1", email: "a@b.c", display_name: "효진" };
    weekly.get.mockResolvedValue(
      response(
        week("2026-12-20", { lines: [{ open_date: "2026-12-20", text: "위하여 사는 삶", work_title: "천성경" }] }),
        week("2026-12-13", { pinned: true, pinned_on: "2026-12-20" }),
        "2026-12-20",
      ),
    );
    renderHome();
    expect(await screen.findByText("· 오늘 줄이 엮였어요")).toBeInTheDocument();
    expect(screen.queryByText("· 새로 열렸어요")).not.toBeInTheDocument();
  });

  it("지난주가 어제 꽂혔거나 첫 주(지난주 기준 없음)면 '새로 열렸어요' 를 붙이지 않는다", async () => {
    vi.setSystemTime(new Date("2026-12-21T03:00:00Z")); // KST 월 12:00
    session.user = { id: "u1", email: "a@b.c", display_name: "효진" };
    weekly.get.mockResolvedValue(
      response(week("2026-12-20"), week("2026-12-13", { pinned: true, pinned_on: "2026-12-20" }), "2026-12-21"),
    );
    const view = renderHome();
    expect(await screen.findByText(CARD.text)).toBeInTheDocument();
    await vi.waitFor(() => expect(weekly.get).toHaveBeenCalled());
    expect(screen.queryByText(/새로 열렸어요/)).not.toBeInTheDocument();
    view.unmount();

    weekly.get.mockResolvedValue(
      response(
        week("2026-12-20"),
        week("2026-12-13", { card: null, basis: null, pinned: true, pinned_on: "2026-12-21" }),
        "2026-12-21",
      ),
    );
    renderHome();
    expect(await screen.findByText(CARD.text)).toBeInTheDocument();
    await vi.waitFor(() => expect(weekly.get).toHaveBeenCalledTimes(2));
    expect(screen.queryByText(/새로 열렸어요/)).not.toBeInTheDocument();
  });

  it("오늘 줄이 없으면 덧말 없이 문장만 둔다", async () => {
    vi.setSystemTime(new Date("2026-12-17T03:00:00Z"));
    session.user = { id: "u1", email: "a@b.c", display_name: "효진" };
    weekly.get.mockResolvedValue(
      response(
        week("2026-12-13", { lines: [{ open_date: "2026-12-15", text: "어제 줄", work_title: "천성경" }] }),
        week("2026-12-06", { pinned: true }),
        "2026-12-17",
      ),
    );
    renderHome();
    expect(await screen.findByText(CARD.text)).toBeInTheDocument();
    expect(screen.queryByText(/엮였어요/)).not.toBeInTheDocument();
  });
});

describe("주일 아침 지난주 접기 카드", () => {
  it("지난주가 안 꽂혔으면 접기 카드를 먼저 보이고, 꽂으면 토스트 뒤 새 말씀 카드 한 줄로 바뀐다", async () => {
    vi.setSystemTime(new Date("2026-12-20T01:00:00Z")); // KST 주일 10:00
    session.user = { id: "u1", email: "a@b.c", display_name: "효진" };
    const before = response(
      week("2026-12-20", { card: null, basis: null }),
      week("2026-12-13", {
        card: LAST_CARD,
        lines: [{ open_date: "2026-12-17", text: "위하여 사는 삶", work_title: "천성경" }],
        star_dates: ["2026-12-15", "2026-12-17"],
      }),
      "2026-12-20",
    );
    weekly.get.mockResolvedValue(before);
    weekly.pin.mockResolvedValue({ ...before, last_week: { ...before.last_week, pinned: true } });
    renderHome();
    fireEvent.click(await screen.findByRole("button", { name: /지난주 돌아보기/ }));
    const review = await screen.findByRole("dialog", { name: "지난주 말씀 카드" });
    const sheet = document.createElement("dialog");
    review.append(sheet);
    fireEvent(sheet, new Event("close", { bubbles: true }));
    sheet.remove();
    expect(screen.getByRole("heading", { name: "지난주 말씀 카드" })).toBeInTheDocument();
    expect(screen.getByRole("article", { name: "지난주 말씀 카드" })).toHaveTextContent(LAST_CARD.text);
    expect(screen.getByText("12월 13일 – 19일")).toBeInTheDocument();
    expect(screen.getByText("12.17 목")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "지난주 엮인 줄" })).toHaveTextContent("위하여 사는 삶");
    // 시안 07: 켜진 별만 이은 지난주 별자리와 엮은 책갈피 안내
    expect(screen.getByRole("img", { name: "지난주 별자리: 화·목요일" })).toBeInTheDocument();
    expect(screen.getByText("한 주 동안 엮은 말씀 카드예요")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "정원에 꽂아 두기" }));
    expect(await screen.findByText(PINNED_TOAST)).toBeInTheDocument();
    expect(weekly.pin).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("heading", { name: "지난주 말씀 카드" })).not.toBeInTheDocument();
    expect(screen.getByText(CARD.text)).toBeInTheDocument();
  });

  it("이번 주 카드를 이미 받았으면 재수령 안내 대신 정원 보관을 안내한다", async () => {
    vi.setSystemTime(new Date("2026-12-20T01:00:00Z")); // KST 주일 10:00
    session.user = { id: "u1", email: "a@b.c", display_name: "효진" };
    const first = response(
      week("2026-12-20", { card: null, basis: null }),
      week("2026-12-13", { card: LAST_CARD }),
      "2026-12-20",
      false,
    );
    receipt.isReceived = false;
    weekly.get.mockResolvedValue(first);
    const view = renderHome();
    fireEvent.click(await screen.findByRole("button", { name: /지난주 돌아보기/ }));
    expect(await screen.findByRole("button", { name: "정원에 꽂아 두기" })).toBeInTheDocument();
    expect(screen.getByText("정원에 꽂고 이번 주 말씀을 받아 보세요")).toBeInTheDocument();
    view.unmount();

    receipt.isReceived = true;
    weekly.get.mockResolvedValue({ ...first, has_pinned_week: true });
    renderHome();
    fireEvent.click(await screen.findByRole("button", { name: /지난주 돌아보기/ }));
    expect(await screen.findByRole("button", { name: "정원에 꽂아 두기" })).toBeInTheDocument();
    expect(screen.getByText("지난주 추억을 정원에 남겨 보세요")).toBeInTheDocument();
    expect(screen.queryByText("정원에 꽂고 이번 주 말씀을 받아 보세요")).not.toBeInTheDocument();
  });

  it("꽂기에 실패하면 다시 누르라고 알린다", async () => {
    vi.setSystemTime(new Date("2026-12-20T01:00:00Z"));
    session.user = { id: "u1", email: "a@b.c", display_name: "효진" };
    weekly.get.mockResolvedValue(
      response(week("2026-12-20", { card: null, basis: null }), week("2026-12-13", { card: LAST_CARD }), "2026-12-20"),
    );
    weekly.pin.mockRejectedValue(new Error("offline"));
    renderHome();
    fireEvent.click(await screen.findByRole("button", { name: /지난주 돌아보기/ }));
    fireEvent.click(await screen.findByRole("button", { name: "정원에 꽂아 두기" }));
    expect(await screen.findByText("꽂아 두지 못했어요. 잠시 뒤 다시 눌러 주세요.")).toBeInTheDocument();
  });

  it("비로그인은 접기 카드 없이 한 줄이다", () => {
    vi.setSystemTime(new Date("2026-12-20T01:00:00Z"));
    renderHome();
    expect(screen.getByText(CARD.text)).toBeInTheDocument();
    expect(weekly.get).not.toHaveBeenCalled();
    expect(screen.queryByText(/새로 열렸어요/)).toBeNull();
  });
});

describe("/bookmark 이번 주 엮인 줄", () => {
  function renderWoven() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={client}>
        <WeekWovenLines />
      </QueryClientProvider>,
    );
  }

  it("로그인: 날마다 엮인 줄을 최근 날부터 날짜와 함께 두고 오늘 줄에는 '오늘'을 단다", async () => {
    vi.setSystemTime(new Date("2026-12-17T03:00:00Z")); // KST 목 12:00
    session.user = { id: "u1", email: "a@b.c", display_name: "효진" };
    weekly.get.mockResolvedValue(
      response(
        week("2026-12-13", {
          lines: [
            { open_date: "2026-12-15", text: "어제 줄", work_title: "천성경" },
            { open_date: "2026-12-17", text: "위하여 사는 삶", work_title: "천성경" },
          ],
        }),
        week("2026-12-06", { pinned: true }),
        "2026-12-17",
      ),
    );
    renderWoven();
    expect(await screen.findByRole("heading", { name: "이번 주 엮인 줄" })).toBeInTheDocument();
    const items = screen.getAllByRole("listitem");
    expect(items.map((item) => item.textContent)).toEqual([
      "오늘 · 12월 17일위하여 사는 삶천성경",
      "12월 15일 화요일어제 줄천성경",
    ]);
  });

  it("로그인했는데 계정 줄을 못 받으면 자리를 비워 둔다", async () => {
    vi.setSystemTime(new Date("2026-12-17T03:00:00Z"));
    session.user = { id: "u1", email: "a@b.c", display_name: "효진" };
    weekly.get.mockRejectedValue(new Error("down"));
    const { container } = renderWoven();
    await vi.waitFor(() => expect(weekly.get).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it("비로그인: 오늘 마친 줄 아래에 오늘 AI 훈독의 책 이름(work_title)을 두고, 없으면 뺀다", () => {
    vi.setSystemTime(new Date("2026-12-17T03:00:00Z"));
    guest.line = "위하여 사는 삶";
    guest.aiDaily = { work_title: "천성경" };
    const first = renderWoven();
    expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "오늘 · 12월 17일위하여 사는 삶천성경",
    ]);
    first.unmount();
    guest.aiDaily = { work_title: null };
    renderWoven();
    expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual(["오늘 · 12월 17일위하여 사는 삶"]);
    expect(weekly.get).not.toHaveBeenCalled();
  });

  it("비로그인: 오늘 훈독을 마치지 않았으면 빈 안내만 두고 계정 API 를 부르지 않는다", () => {
    vi.setSystemTime(new Date("2026-12-17T03:00:00Z"));
    renderWoven();
    expect(screen.getByText("훈독을 마친 날마다 그날 마음에 남은 한 줄이 여기에 엮여요.")).toBeInTheDocument();
    expect(weekly.get).not.toHaveBeenCalled();
  });
});

it("정원에 꽂고 이번 주 장이 열리면 한 번만 수령 처리한다", async () => {
  session.user = { id: "u1", email: "a@b.c", display_name: "효진" };
  receipt.isReceived = false;
  receipt.markReceived.mockClear();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = (ready: boolean) => (
    <QueryClientProvider client={client}>
      <WeekOpenProvider>
        <WeekOpen card={ready ? CARD : undefined} labels={[]} />
      </WeekOpenProvider>
    </QueryClientProvider>
  );
  const page = render(view(false));
  expect(receipt.markReceived).not.toHaveBeenCalled();
  page.rerender(view(true));
  page.rerender(view(true));
  expect(receipt.markReceived).toHaveBeenCalledWith(CARD.id);
  expect(receipt.markReceived).toHaveBeenCalledTimes(1);
});
