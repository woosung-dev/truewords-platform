import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Page from "@/app/(dashboard)/hoondok/ai-daily/page";
import { LeaveGuardProvider } from "@/components/leave-guard";
import { AiDailyBatch } from "@/features/hoondok/ai-daily/ai-daily-batch";
import { AiDailyBatchExternal } from "@/features/hoondok/ai-daily/ai-daily-batch-external";
import { AiDailyCalendar } from "@/features/hoondok/ai-daily/ai-daily-calendar";
import { AiDailyLibrary } from "@/features/hoondok/ai-daily/ai-daily-library";
import {
  type AiDailyDraft,
  type AiDailyListItem,
  type AiDailyScheduleDay,
  type AiDailyTocItem,
  addDays,
  aiDailyAPI,
} from "@/features/hoondok/ai-daily/api";
import { todayStatsKey } from "@/features/hoondok/stats-api";
import { pickOption } from "./select-helpers";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => {
  const router = { push };
  return { usePathname: () => window.location.pathname, useRouter: () => router };
});
vi.mock("@/features/hoondok/ai-daily/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/hoondok/ai-daily/api")>();
  return {
    ...actual,
    aiDailyAPI: {
      list: vi.fn(),
      toc: vi.fn(),
      schedule: vi.fn(),
      setSchedule: vi.fn(),
      clearSchedule: vi.fn(),
      setScheduleTopic: vi.fn(),
      fillSuggestions: vi.fn(),
      promptBatch: vi.fn(),
      checkExternalBatch: vi.fn(),
      importExternalBatch: vi.fn(),
    },
  };
});

const TODAY = "2026-12-09";
const content = (id: string, title: string) => ({
  id,
  title,
  location_label: `천성경 ${title}`,
  quote_ok: true,
  status: "ready" as const,
});
const day = (iso: string, id: string, title: string): AiDailyScheduleDay => ({ day: iso, content: content(id, title) });

const row = (over: Partial<AiDailyListItem>): AiDailyListItem => ({
  id: "x",
  title: "글",
  location_label: "천성경",
  toc_slug: "s-1-1-1",
  paragraph_from: 1,
  paragraph_to: 3,
  quote_ok: true,
  status: "ready",
  air_count: 0,
  updated_at: "2026-12-01T00:00:00Z",
  ...over,
});

function renderWith(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(ui, {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  return { ...view, client };
}

/** 달 조회와 이번 주 조회 모두 같은 편성표에서 기간만 잘라 돌려준다. */
function mockSchedule(rows: AiDailyScheduleDay[]) {
  vi.mocked(aiDailyAPI.schedule).mockImplementation(async (start, end) =>
    rows.filter((r) => r.day >= start && r.day <= end),
  );
}

beforeEach(() => {
  // 실제 오늘을 쓰면 고정 날짜와 겹치는 날 깨진다. Date 만 고정하고 타이머는 그대로 둔다
  vi.setSystemTime(`${TODAY}T12:00:00+09:00`);
  vi.clearAllMocks();
  vi.mocked(aiDailyAPI.list).mockResolvedValue([]);
  vi.mocked(aiDailyAPI.setSchedule).mockResolvedValue([]);
  vi.mocked(aiDailyAPI.clearSchedule).mockResolvedValue(undefined);
});

describe("편성 달력", () => {
  it("날짜 링크는 해당 월·일을 열고 같은 경로의 다음 날짜로 바뀐다", async () => {
    mockSchedule([]);
    const { rerender } = renderWith(await Page({ searchParams: Promise.resolve({ date: "2027-01-02" }) }));
    expect(await screen.findByRole("heading", { name: "1월 2일" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "2027년 1월" })).toBeVisible();
    expect(screen.getByRole("button", { name: "1월 2일 빈 날" })).toHaveAttribute("aria-pressed", "true");
    rerender(await Page({ searchParams: Promise.resolve({ date: "2027-02-05" }) }));
    expect(await screen.findByRole("heading", { name: "2월 5일" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "2027년 2월" })).toBeVisible();
  });

  it.each([{ date: "2027-02-29" }, { date: "2026-13-01" }, { date: ["2027-01-03", "2027-01-04"] }])(
    "잘못된 날짜나 중복된 날짜는 미선택 달력으로 연다",
    async (searchParams) => {
      const route = await Page({ searchParams: Promise.resolve(searchParams) });
      expect(route.props.initialDate).toBeUndefined();
    },
  );

  it("오늘부터 7일 중 빈 날 수를 경고하고, 다 차면 경고를 숨긴다", async () => {
    mockSchedule([day("2026-12-08", "p", "어제 글"), day(TODAY, "a", "가"), day("2026-12-11", "b", "나")]);
    renderWith(<AiDailyCalendar today={TODAY} />);
    // 어제 칸은 세지 않는다: 9·11일만 차 있으니 7일 중 5일이 빈 날
    expect(await screen.findByText("앞으로 7일 중 빈 날 5일")).toBeInTheDocument();
  });

  it("빈 날짜 안내에서 다음 달로 이동해도 직접 원고를 고르기 전에는 저장하지 않는다", async () => {
    mockSchedule([]);
    renderWith(<AiDailyCalendar today="2026-12-30" />);
    fireEvent.click(await screen.findByRole("button", { name: "2027-01-02 빈 날짜 선택" }));
    expect(await screen.findByRole("heading", { name: "2027년 1월" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "1월 2일 빈 날" })).toHaveAttribute("aria-pressed", "true");
    expect(aiDailyAPI.setSchedule).not.toHaveBeenCalled();
  });

  it("여러 날짜는 선택한 채 원고 검토를 열고 다시 날짜 선택으로 돌아온다", async () => {
    mockSchedule([]);
    renderWith(<AiDailyCalendar today={TODAY} />);
    fireEvent.click(await screen.findByRole("button", { name: "여러 날 고르기" }));
    const dates = ["12월 10일 빈 날", "12월 11일 빈 날"].map((name) => screen.getByRole("button", { name }));
    for (const date of dates) fireEvent.click(date);
    const review = screen.getByRole("button", { name: "선택한 날짜 편성" });
    expect(review).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(review);
    expect(screen.getByRole("button", { name: "날짜 선택으로" })).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(review);
    expect(review).toHaveAttribute("aria-expanded", "false");
    for (const date of dates) expect(date).toHaveAttribute("aria-pressed", "true");
    expect(aiDailyAPI.setSchedule).not.toHaveBeenCalled();
  });

  it("앞으로 7일이 다 차 있으면 경고가 없다", async () => {
    mockSchedule(Array.from({ length: 7 }, (_, i) => day(addDays(TODAY, i), `c${i}`, `글${i}`)));
    renderWith(<AiDailyCalendar today={TODAY} />);
    await screen.findByRole("button", { name: "12월 15일 글6" });
    expect(screen.queryByText(/앞으로 7일 중 빈 날/)).not.toBeInTheDocument();
  });

  it("지난 칸은 편집 화면 링크만 있고 바꾸거나 비울 수 없다", async () => {
    mockSchedule([day("2026-12-01", "p", "지난 글")]);
    renderWith(<AiDailyCalendar today={TODAY} />);
    fireEvent.click(await screen.findByRole("button", { name: "12월 1일 지난 글" }));
    expect(screen.getByRole("link", { name: "편집 화면으로" })).toHaveAttribute("href", "/hoondok/ai-daily/p");
    expect(screen.queryByRole("button", { name: "비우기" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "다른 글로 바꾸기" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("제목으로 찾기")).not.toBeInTheDocument();
  });

  it("오늘 칸을 비우려면 확인 대화상자를 거친다", async () => {
    mockSchedule([day(TODAY, "a", "오늘 글")]);
    renderWith(<AiDailyCalendar today={TODAY} />);
    fireEvent.click(await screen.findByRole("button", { name: "12월 9일 오늘 글" }));
    fireEvent.click(screen.getByRole("button", { name: "비우기" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("오늘 글을 비울까요?")).toBeInTheDocument();
    expect(aiDailyAPI.clearSchedule).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "비우기" }));
    await waitFor(() => expect(aiDailyAPI.clearSchedule).toHaveBeenCalledWith([TODAY]));
  });

  it("앞으로의 빈 칸은 바로 고르기 목록이 나오고, 고르면 확인 없이 편성한다", async () => {
    mockSchedule([]);
    vi.mocked(aiDailyAPI.list).mockResolvedValue([
      row({ id: "old", title: "나간 글", air_count: 2 }),
      row({ id: "bad", title: "불일치 글", quote_ok: false }),
      row({ id: "new", title: "새 글", air_count: 0 }),
    ]);
    const { client } = renderWith(<AiDailyCalendar today={TODAY} />);
    client.setQueryData(todayStatsKey, {});
    fireEvent.click(await screen.findByRole("button", { name: "12월 10일 빈 날" }));
    const items = await screen.findAllByRole("button", { name: /글/ });
    const names = items.map((b) => b.textContent);
    // 문장 불일치 글은 빠지고, 안 나간 글이 위
    expect(names.findIndex((n) => n?.includes("새 글"))).toBeLessThan(names.findIndex((n) => n?.includes("나간 글")));
    expect(names.some((n) => n?.includes("불일치 글"))).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: /새 글/ }));
    await waitFor(() => expect(aiDailyAPI.setSchedule).toHaveBeenCalledWith(["2026-12-10"], "new"));
    await waitFor(() => expect(client.getQueryState(todayStatsKey)?.isInvalidated).toBe(true));
  });

  it("빈 날 채우기는 미리 본 뒤 같은 글끼리 묶어 저장한다", async () => {
    mockSchedule([]);
    vi.mocked(aiDailyAPI.fillSuggestions).mockResolvedValue([
      day("2026-12-10", "a", "가"),
      day("2026-12-11", "b", "나"),
      day("2026-12-12", "a", "가"),
    ]);
    renderWith(<AiDailyCalendar today={TODAY} />);
    fireEvent.click(await screen.findByRole("button", { name: "빈 날 채우기" }));
    fireEvent.click(await screen.findByRole("button", { name: "저장" }));
    expect(aiDailyAPI.fillSuggestions).toHaveBeenCalledWith(14);
    await waitFor(() => expect(aiDailyAPI.setSchedule).toHaveBeenCalledTimes(2));
    expect(aiDailyAPI.setSchedule).toHaveBeenCalledWith(["2026-12-10", "2026-12-12"], "a");
    expect(aiDailyAPI.setSchedule).toHaveBeenCalledWith(["2026-12-11"], "b");
  });

  it("편성된 날에 주제 칩을 눌러 정하고, 같은 칩을 다시 누르면 비운다", async () => {
    mockSchedule([{ ...day("2026-12-10", "a", "내일 글"), topic: "감사" }]);
    vi.mocked(aiDailyAPI.setScheduleTopic).mockResolvedValue([]);
    renderWith(<AiDailyCalendar today={TODAY} />);
    fireEvent.click(await screen.findByRole("button", { name: "12월 10일 내일 글" }));
    const chips = screen.getByRole("group", { name: "주제" });
    expect(within(chips).getByRole("button", { name: "감사" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(within(chips).getByRole("button", { name: "기쁨" }));
    await waitFor(() => expect(aiDailyAPI.setScheduleTopic).toHaveBeenCalledWith(["2026-12-10"], "기쁨"));
    fireEvent.click(within(chips).getByRole("button", { name: "감사" }));
    await waitFor(() => expect(aiDailyAPI.setScheduleTopic).toHaveBeenLastCalledWith(["2026-12-10"], null));
  });

  it("빈 날에는 주제 칩이 없고, 지난 날은 주제를 글로만 보인다", async () => {
    mockSchedule([{ ...day("2026-12-01", "p", "지난 글"), topic: "평화" }]);
    renderWith(<AiDailyCalendar today={TODAY} />);
    fireEvent.click(await screen.findByRole("button", { name: "12월 1일 지난 글" }));
    expect(screen.getByText("주제 · 평화")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "주제" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "12월 10일 빈 날" }));
    expect(screen.queryByRole("group", { name: "주제" })).not.toBeInTheDocument();
  });
});

describe("보관함", () => {
  const toc: AiDailyTocItem[] = [
    {
      slug: "s-1-1-1",
      pyeon_no: 1,
      pyeon_title: "하늘",
      jang_no: 1,
      jang_title: "첫 장",
      jeol_no: 1,
      jeol_title: "절",
      paragraph_count: 9,
    },
    {
      slug: "s-2-1-1",
      pyeon_no: 2,
      pyeon_title: "참부모",
      jang_no: 1,
      jang_title: "첫 장",
      jeol_no: 1,
      jeol_title: "절",
      paragraph_count: 9,
    },
  ];

  it("편성 여부·편·제목으로 거른다", async () => {
    vi.mocked(aiDailyAPI.toc).mockResolvedValue(toc);
    vi.mocked(aiDailyAPI.list).mockResolvedValue([
      row({ id: "1", title: "앞으로 나갈 글", next_aired: "2026-12-20", air_count: 1 }),
      row({ id: "2", title: "지난 글", last_aired: "2026-12-01", air_count: 1 }),
      row({ id: "3", title: "다른 편 글", toc_slug: "s-2-1-1" }),
    ]);
    renderWith(<AiDailyLibrary today={TODAY} />);
    expect(await screen.findByRole("link", { name: "지난 글" })).toBeInTheDocument();

    await pickOption(screen.getByLabelText("편성"), "yes");
    expect(screen.getByRole("link", { name: "앞으로 나갈 글" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "지난 글" })).not.toBeInTheDocument();

    await pickOption(screen.getByLabelText("편성"), "");
    await pickOption(screen.getByLabelText("편"), "2");
    expect(screen.getAllByRole("link").map((a) => a.textContent)).toEqual(["다른 편 글"]);

    await pickOption(screen.getByLabelText("편"), "");
    fireEvent.change(screen.getByLabelText("제목으로 찾기"), { target: { value: "지난" } });
    expect(screen.getAllByRole("link").map((a) => a.textContent)).toEqual(["지난 글"]);
  });
});

describe("내 AI로 여러 개 만들기", () => {
  async function pickFirstRange(ui: ReactNode) {
    vi.mocked(aiDailyAPI.toc).mockResolvedValue([
      {
        slug: "s-1-1-1",
        pyeon_no: 1,
        pyeon_title: "하나님",
        jang_no: 1,
        jang_title: "첫 장",
        jeol_no: 1,
        jeol_title: "첫 절",
        paragraph_count: 10,
      },
    ]);
    renderWith(ui);
    await screen.findByRole("combobox", { name: "편" });
    await pickOption(screen.getByLabelText("편"), "1");
    fireEvent.click(screen.getByRole("checkbox", { name: "첫 절 1–3" }));
  }

  it("붙여넣은 뒤 체크나 말씀 수를 바꾸면 묻고, 버리면 고른 대로 바뀐다", async () => {
    window.history.pushState(null, "", "/hoondok/ai-daily/batch");
    await pickFirstRange(
      <LeaveGuardProvider>
        <AiDailyBatch />
      </LeaveGuardProvider>,
    );
    const raw = () => screen.getByLabelText("AI 결과(JSON 배열)");
    const answer = async (name: string) => {
      expect(await screen.findByRole("alertdialog", { name: "저장하지 않은 내용이 있습니다." })).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name }));
      await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    };
    const second = screen.getByRole("checkbox", { name: "첫 절 4–6" });

    fireEvent.change(raw(), { target: { value: "[{}]" } });
    fireEvent.click(second);
    await answer("계속 고치기");
    expect(second).not.toBeChecked();
    expect(raw()).toHaveValue("[{}]");
    fireEvent.click(second);
    await answer("저장하지 않기");
    await waitFor(() => expect(second).toBeChecked());
    expect(raw()).toHaveValue("");

    fireEvent.change(raw(), { target: { value: "[{}]" } });
    await userEvent.type(screen.getByLabelText("한 글당 말씀 수"), "{Backspace}5");
    await answer("저장하지 않기");
    expect(await screen.findByRole("checkbox", { name: "첫 절 1–5" })).not.toBeChecked();
    expect(screen.getByLabelText("한 글당 말씀 수")).toHaveValue(5);
  });

  it("한 글당 말씀 수를 고치는 도중에는 고른 범위가 남고, 값이 바뀌면 풀린다", async () => {
    await pickFirstRange(<AiDailyBatch />);

    const size = screen.getByLabelText("한 글당 말씀 수");
    await userEvent.type(size, "{Backspace}3");
    await userEvent.tab();
    expect(size).toHaveValue(3);
    expect(screen.getByRole("checkbox", { name: "첫 절 1–3" })).toBeChecked();

    await userEvent.type(size, "{Backspace}5");
    expect(size).toHaveValue(5);
    expect(screen.getByRole("checkbox", { name: "첫 절 1–5" })).not.toBeChecked();
    expect(screen.getByText("0건 골랐어요")).toBeInTheDocument();
  });

  it("배열 검사 결과를 원소별로 보여 주고 통과한 것만 저장한다", async () => {
    const items = [
      { slug: "s-1-1-1", from: 1, to: 3 },
      { slug: "s-1-1-1", from: 4, to: 6 },
    ];
    const draft = {
      title: "통과한 글",
      opening: "o",
      key_sentence: "k",
      key_paragraph: 1,
      discover_explanation: "d",
      discover_question: "q",
      discover_options: ["a", "b", "c"],
      apply_explanation: "e",
      apply_missions: ["1", "2", "3"],
      prayer: "p",
      grounds: [1],
    } satisfies AiDailyDraft;
    vi.mocked(aiDailyAPI.checkExternalBatch).mockResolvedValue({
      items: [
        {
          index: 0,
          ok: true,
          preview: {
            draft,
            slug: "s-1-1-1",
            paragraph_from: 1,
            paragraph_to: 3,
            location_label: "천성경 1–3",
            quote_ok: false,
            source_paragraphs: [],
          },
        },
        { index: 1, ok: false, error: "2번째 글: 기도문이 비어 있어요" },
      ],
    });
    vi.mocked(aiDailyAPI.importExternalBatch).mockResolvedValue([]);
    renderWith(<AiDailyBatchExternal items={items} />);

    fireEvent.change(screen.getByLabelText("AI 결과(JSON 배열)"), { target: { value: "[{}, {}]" } });
    fireEvent.click(screen.getByRole("button", { name: "결과 검사" }));
    const list = await screen.findByRole("list", { name: "검사 결과" });
    expect(within(list).getByText("통과한 글")).toBeInTheDocument();
    expect(within(list).getByText("오늘의 문장 원문 불일치")).toBeInTheDocument();
    expect(within(list).getByText("2번째 글: 기도문이 비어 있어요")).toBeInTheDocument();
    expect(aiDailyAPI.checkExternalBatch).toHaveBeenCalledWith(items, "[{}, {}]");

    fireEvent.click(screen.getByRole("button", { name: "통과한 1건 등록" }));
    await waitFor(() =>
      expect(aiDailyAPI.importExternalBatch).toHaveBeenCalledWith([
        { slug: "s-1-1-1", from: 1, to: 3, draft, source_label: "ChatGPT" },
      ]),
    );
  });
});
