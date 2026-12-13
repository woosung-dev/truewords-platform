import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { AiDailyToday } from "@truewords/api-client-ts/types";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/meditate",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/features/hoondok/api-client", () => ({ hoondokRequest: vi.fn() }));

import { hoondokRequest } from "@/features/hoondok/api-client";
import { MeditateFlow } from "@/features/hoondok/meditate/components/meditate-flow";
import { MeditateHomeItem } from "@/features/hoondok/meditate/components/meditate-home-item";
import { freshProgress, parseProgress, progressKey } from "@/features/hoondok/meditate/progress";
import { formatKstDate } from "@/features/hoondok/today";

const CONTENT: AiDailyToday = {
  id: "c1",
  open_date: "2026-12-02",
  location_label: "천성경 1권 1장 1절",
  paragraph_from: 1,
  paragraph_to: 2,
  source_paragraphs: ["1 하나님은 사랑이시다. 사랑은 주는 것이다. (1-1, 59.01.01)", "2 참사랑은 위하여 사는 것이다."],
  images: [
    {
      id: "i2",
      placement: "s2",
      sort_order: 0,
      url: "/api/backend/img/2",
      width: 10,
      height: 10,
      kind: "scene",
      caption: "발견 그림",
    },
    {
      id: "i3",
      placement: "s3",
      sort_order: 0,
      url: "/api/backend/img/3",
      width: 10,
      height: 10,
      kind: "scene",
      caption: "적용 그림",
    },
  ],
  content: {
    title: "사랑은 주는 것",
    opening: "오늘은 주는 사랑을 생각해요.",
    key_paragraph: 1,
    key_sentence: "사랑은 주는 것이다.",
    discover_explanation: "해설 본문",
    discover_question: "하나님이 바라시는 것은?",
    discover_options: ["주는 사랑", "받는 사랑", "모르겠다"],
    apply_explanation: "적용 본문",
    apply_missions: ["전화하기", "편지 쓰기", "안아 주기"],
    prayer: "하늘부모님, 감사합니다.",
  },
} as AiDailyToday;

function wrap(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function seed(partial: Partial<ReturnType<typeof freshProgress>>) {
  localStorage.setItem(progressKey(CONTENT.id, CONTENT.open_date), JSON.stringify({ ...freshProgress(), ...partial }));
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
});

describe("홈 네 단계 훈독 항목", () => {
  it("오늘 공개분이 없으면(null) 그리지 않는다", async () => {
    vi.mocked(hoondokRequest).mockResolvedValue(null);
    const { container } = render(wrap(<MeditateHomeItem />));
    await waitFor(() => expect(hoondokRequest).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it("네트워크 오류여도 그리지 않는다", async () => {
    vi.mocked(hoondokRequest).mockRejectedValue(new TypeError("Failed to fetch"));
    const { container } = render(wrap(<MeditateHomeItem />));
    await waitFor(() => expect(hoondokRequest).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it("공개분이 있으면 저장된 진행을 문구로 보인다", async () => {
    vi.mocked(hoondokRequest).mockResolvedValue(CONTENT);
    seed({ at: 3, completed: [1, 2] });
    render(wrap(<MeditateHomeItem />));
    expect(await screen.findByText("사랑은 주는 것")).toBeInTheDocument();
    const meta = document.querySelector(".mission__meta");
    expect(meta?.textContent).toBe("2단계까지 했어요 · 적용부터 이어하기");
    expect(screen.getByRole("link", { name: /네 단계 훈독/ })).toHaveAttribute("href", "/meditate");
  });
  it("시작 전에는 시작하기, 마친 날에는 색이 바뀐 기록 보기를 보인다", async () => {
    vi.mocked(hoondokRequest).mockResolvedValue(CONTENT);
    seed({ at: 0, completed: [1, 2, 3, 4], finished: true });
    render(wrap(<MeditateHomeItem />));
    const cta = await screen.findByText("기록 보기");
    expect(cta).toHaveAttribute("data-state", "done");
  });

  it("시작 전에는 시작하기를 보인다", async () => {
    vi.mocked(hoondokRequest).mockResolvedValue(CONTENT);
    render(wrap(<MeditateHomeItem />));
    expect(await screen.findByText("시작하기")).not.toHaveAttribute("data-state");
  });
});

describe("/meditate", () => {
  it("공개분이 없으면(null) 쉬는 날 화면이다", async () => {
    vi.mocked(hoondokRequest).mockResolvedValue(null);
    render(wrap(<MeditateFlow serverSlot="day" />));
    expect(await screen.findByRole("heading", { name: "오늘은 쉬는 날이에요" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "홈으로" })).toHaveAttribute("href", "/");
  });

  it("저장된 진행에서 이어하면 멈춘 단계와 고른 답·적은 글이 돌아온다", async () => {
    vi.mocked(hoondokRequest).mockResolvedValue(CONTENT);
    seed({ at: 2, completed: [1], choice: { find: 1, act: null }, lines: { find: "나는 오늘", act: "" } });
    render(wrap(<MeditateFlow serverSlot="day" />));
    fireEvent.click(await screen.findByRole("button", { name: "발견부터 이어하기" }));
    expect(screen.getByRole("heading", { name: "하늘부모님의 뜻을 찾아요" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "받는 사랑" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("textbox")).toHaveValue("나는 오늘");
  });

  it("고르고 다음으로 가면 진행이 저장된다", async () => {
    vi.mocked(hoondokRequest).mockResolvedValue(CONTENT);
    render(wrap(<MeditateFlow serverSlot="day" />));
    fireEvent.click(await screen.findByRole("button", { name: /네 단계로 시작/ }));
    fireEvent.click(screen.getByRole("button", { name: "다음 · 발견" }));
    fireEvent.click(screen.getByRole("radio", { name: "주는 사랑" }));
    fireEvent.click(screen.getByRole("button", { name: "다음 · 적용" }));
    const saved = parseProgress(localStorage.getItem(progressKey(CONTENT.id, CONTENT.open_date)));
    expect(saved.at).toBe(3);
    expect(saved.completed).toEqual([1, 2]);
    expect(saved.choice.find).toBe(0);
  });

  it("같은 글이 다른 날 다시 나오면 지난 날 진행과 상관없이 처음부터 한다", async () => {
    seed({ at: 4, completed: [1, 2, 3, 4], finished: true });
    vi.mocked(hoondokRequest).mockResolvedValue({ ...CONTENT, open_date: "2026-12-09" });
    render(wrap(<MeditateFlow serverSlot="day" />));
    expect(await screen.findByRole("button", { name: /네 단계로 시작/ })).toBeInTheDocument();
  });

  it("깨진 저장값은 처음 상태로 본다", async () => {
    vi.mocked(hoondokRequest).mockResolvedValue(CONTENT);
    localStorage.setItem(progressKey(CONTENT.id, CONTENT.open_date), "{not json");
    render(wrap(<MeditateFlow serverSlot="day" />));
    expect(await screen.findByRole("button", { name: /네 단계로 시작/ })).toBeInTheDocument();
    expect(parseProgress(JSON.stringify({ v: 99, at: 3 }))).toEqual(freshProgress());
  });

  it("밑줄이 없던 예전 저장본은 빈 밑줄로 읽고, 잘못된 밑줄 키는 버린다", () => {
    const old = { ...freshProgress(), at: 2, completed: [1] } as Record<string, unknown>;
    delete old.marks;
    expect(parseProgress(JSON.stringify(old)).marks).toEqual([]);
    expect(parseProgress(JSON.stringify({ ...old, marks: ["0-1", "x", 3, "0-1", "1-0"] })).marks).toEqual([
      "0-1",
      "1-0",
    ]);
  });

  it("그림은 자기 단계(s2 발견 · s3 적용)에만 나온다", async () => {
    vi.mocked(hoondokRequest).mockResolvedValue(CONTENT);
    seed({ at: 2, completed: [1] });
    render(wrap(<MeditateFlow serverSlot="day" />));
    fireEvent.click(await screen.findByRole("button", { name: "발견부터 이어하기" }));
    expect(screen.getByRole("img", { name: "발견 그림" })).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "적용 그림" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "다음 · 적용" }));
    expect(screen.getByRole("img", { name: "적용 그림" })).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "발견 그림" })).not.toBeInTheDocument();
  });

  it("짧게 하기는 새김 다음에 기도로 간다", async () => {
    vi.mocked(hoondokRequest).mockResolvedValue(CONTENT);
    render(wrap(<MeditateFlow serverSlot="day" />));
    fireEvent.click(await screen.findByRole("button", { name: /짧게 하기/ }));
    fireEvent.click(screen.getByRole("button", { name: "다음 · 기도" }));
    expect(screen.getByRole("heading", { name: "기도로 마무리해요" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "훈독 마치기" }));
    fireEvent.click(screen.getByRole("button", { name: "이번엔 그냥 마칠게요" }));
    expect(screen.getByRole("heading", { name: "네 단계 중 두 단계를 걸었어요" })).toBeInTheDocument();
  });

  it("로그인: 묻지 않고 마칠 때 한 번만 meditate 완료를 보낸다", async () => {
    vi.mocked(hoondokRequest).mockImplementation(async (path: string) => {
      if (path === "/hoondok/auth/me") return { user: { id: "u1", email: "a@b.c", display_name: "효진" } };
      if (path === "/hoondok/missions/meditate/complete") return { kind: "meditate" };
      if (path === "/hoondok/me/summary") return null;
      return CONTENT;
    });
    render(wrap(<MeditateFlow serverSlot="day" />));
    const completeCalls = () =>
      vi.mocked(hoondokRequest).mock.calls.filter(([path]) => String(path).includes("/missions/"));
    await waitFor(() => expect(hoondokRequest).toHaveBeenCalledWith("/hoondok/auth/me"));
    fireEvent.click(await screen.findByRole("button", { name: /짧게 하기/ }));
    fireEvent.click(screen.getByRole("button", { name: "다음 · 기도" }));
    expect(completeCalls()).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "훈독 마치기" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("heading", { name: "네 단계 중 두 단계를 걸었어요" })).toBeInTheDocument();
    await waitFor(() => expect(completeCalls()).toHaveLength(1));
    expect(completeCalls()[0][0]).toBe("/hoondok/missions/meditate/complete");
  });

  it("비로그인: 오늘 이미 남겼으면 다시 할 때 묻지 않는다", async () => {
    vi.mocked(hoondokRequest).mockResolvedValue(CONTENT);
    localStorage.setItem("hoondok:pending:meditate", formatKstDate().iso);
    render(wrap(<MeditateFlow serverSlot="day" />));
    fireEvent.click(await screen.findByRole("button", { name: /짧게 하기/ }));
    fireEvent.click(screen.getByRole("button", { name: "다음 · 기도" }));
    fireEvent.click(screen.getByRole("button", { name: "훈독 마치기" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("heading", { name: "네 단계 중 두 단계를 걸었어요" })).toBeInTheDocument();
  });
});
