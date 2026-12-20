import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { ApiError } from "@truewords/api-client-ts";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/features/identity/api", () => ({ identityAPI: { me: vi.fn() } }));
vi.mock("@/features/hoondok/meditate/api", async (original) => ({
  ...(await original<object>()),
  meditateAPI: { today: vi.fn() },
}));

import { wordsAtHref, wordsHref } from "@/features/hoondok/library/api";
import { LibraryToday, libraryTodayState } from "@/features/hoondok/library/components/library-today";
import { type AiDailyToday, meditateAPI } from "@/features/hoondok/meditate/api";
import { freshProgress, type Progress } from "@/features/hoondok/meditate/progress";
import { isDawnFor } from "@/features/hoondok/today";
import { identityAPI } from "@/features/identity/api";

// 서고 오늘 훈독 칸 — 홈과 같은 오늘 편성·같은 진행으로 네 상태(시작 전·진행·마침·새벽)를 고른다
const CONTENT = {
  id: "c1",
  open_date: "2026-12-18",
  volume: "천성경.txt",
  work_title: "천성경",
  location_label: "천성경 1권 1장 1절",
  paragraph_from: 11,
  paragraph_to: 14,
  paragraph_count: 30,
  prev_range: { paragraph_from: 7, paragraph_to: 10 },
  next_range: { paragraph_from: 15, paragraph_to: 18 },
  source_paragraphs: ["11 하나님은 사랑이시다."],
  images: [],
  content: { title: "사랑은 주는 것", key_sentence: "사랑은 주는 것이다." },
} as unknown as AiDailyToday;

// KST 2026-12-18 12:00 = 03:00Z, KST 2026-12-19 03:00(아직 12-18 훈독일) = 2026-12-18T18:00Z
const NOON = new Date("2026-12-18T03:00:00Z");
const DAWN = new Date("2026-12-18T18:00:00Z");

function seedDraft(partial: Partial<Progress>) {
  sessionStorage.setItem(
    "hoondok:guest:meditate",
    JSON.stringify({
      content_id: CONTENT.id,
      open_date: CONTENT.open_date,
      progress: { ...freshProgress(), ...partial },
      saved_at: Date.now(),
    }),
  );
}

function show(readable = true): ReturnType<typeof render> {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrap = (children: ReactNode) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return render(wrap(<LibraryToday readable={() => readable} />));
}

beforeEach(() => {
  sessionStorage.clear();
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOON);
  vi.mocked(identityAPI.me).mockRejectedValue(new ApiError(401, { message: "unauthorized" }));
  vi.mocked(meditateAPI.today).mockResolvedValue(CONTENT);
});
afterEach(() => {
  vi.useRealTimers();
});

describe("새벽 판정 (KST, 훈독일이 같을 때만)", () => {
  it("04:59 는 새벽, 05:00 은 아니다", () => {
    // KST 12-17 04:59 → 훈독일 12-16
    expect(isDawnFor("2026-12-16", new Date("2026-12-16T19:59:00Z"))).toBe(true);
    expect(isDawnFor("2026-12-16", new Date("2026-12-16T20:00:00Z"))).toBe(false);
  });

  it("23:59 는 아니고 00:00 부터 새벽이다", () => {
    expect(isDawnFor("2026-12-16", new Date("2026-12-16T14:59:00Z"))).toBe(false);
    expect(isDawnFor("2026-12-16", new Date("2026-12-16T15:00:00Z"))).toBe(true);
  });

  it("새벽이어도 편성 날짜가 훈독일과 다르면(기기 시계가 틀림) 새벽으로 보지 않는다", () => {
    expect(isDawnFor("2026-12-17", new Date("2026-12-16T15:00:00Z"))).toBe(false);
  });

  it("상태는 새벽이 먼저이고, 그다음 마침·진행·시작 전 순이다", () => {
    const done = { ...freshProgress(), at: 4 as const, completed: [1, 4] as Progress["completed"], finished: true };
    expect(libraryTodayState(done, true)).toBe("dawn");
    expect(libraryTodayState(done, false)).toBe("done");
    expect(libraryTodayState({ ...freshProgress(), at: 2 }, false)).toBe("doing");
    expect(libraryTodayState(freshProgress(), false)).toBe("before");
  });
});

describe("서고 오늘 훈독 칸", () => {
  it("시작 전: 날짜·제목·핵심 문장과 앞·뒤 구간 번호만 보이고 시작하기로 간다", async () => {
    const { container } = show();
    expect(await screen.findByRole("heading", { name: "사랑은 주는 것" })).toBeInTheDocument();
    expect(container.querySelector(".lib-td")).toHaveAttribute("data-state", "before");
    expect(screen.getByText(/12월 18일/)).toBeInTheDocument();
    expect(screen.getByText("사랑은 주는 것이다.")).toBeInTheDocument();
    expect(screen.getByText("말씀 11–14")).toBeInTheDocument();
    expect(screen.getByText("앞 7–10")).toBeInTheDocument();
    expect(screen.getByText("뒤 15–18")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "네 단계 중 시작 전" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "시작하기" })).toHaveAttribute("href", "/meditate");
    // 눈금은 그 절 말씀 수만큼, 오늘 구간 4개·앞뒤 8개
    expect(container.querySelectorAll(".lib-td__ticks i")).toHaveLength(30);
    expect(container.querySelectorAll('.lib-td__ticks i[data-k="today"]')).toHaveLength(4);
    expect(container.querySelectorAll('.lib-td__ticks i[data-k="near"]')).toHaveLength(8);
  });

  it("앞 구간이 없으면 앞 번호를 만들지 않는다", async () => {
    vi.mocked(meditateAPI.today).mockResolvedValue({ ...CONTENT, prev_range: null });
    show();
    expect(await screen.findByText("뒤 15–18")).toBeInTheDocument();
    expect(screen.queryByText(/^앞 /)).not.toBeInTheDocument();
  });

  it("진행 중: 이 탭 임시본의 진행을 보이고 이어 하기로 간다", async () => {
    seedDraft({ at: 2, completed: [1] });
    const { container } = show();
    expect(await screen.findByRole("link", { name: "이어 하기" })).toHaveAttribute("href", "/meditate");
    expect(container.querySelector(".lib-td")).toHaveAttribute("data-state", "doing");
    expect(screen.getByRole("img", { name: "네 단계 중 새김 마침" })).toBeInTheDocument();
  });

  it("마침: 책에서 앞뒤로 읽기와 기록 보기를 보인다", async () => {
    seedDraft({ at: 4, completed: [1, 2, 3, 4], finished: true });
    const { container } = show();
    expect(await screen.findByRole("link", { name: /책에서 앞뒤로 읽기/ })).toHaveAttribute(
      "href",
      wordsHref(CONTENT.volume),
    );
    expect(container.querySelector(".lib-td")).toHaveAttribute("data-state", "done");
    expect(screen.getByText("새김·기도")).toBeInTheDocument();
    // 비로그인은 이 탭의 마침 화면으로
    expect(screen.getByRole("link", { name: "오늘 훈독 기록 보기" })).toHaveAttribute("href", "/meditate");
    expect(screen.queryByRole("link", { name: /시작하기|이어 하기/ })).not.toBeInTheDocument();
  });

  it("오늘 구간 위치가 오면 책에서 읽기가 그 구간으로 바로 간다(없으면 위 테스트처럼 권 처음)", async () => {
    vi.mocked(meditateAPI.today).mockResolvedValue({ ...CONTENT, start_chunk_index: 42 });
    seedDraft({ at: 4, completed: [1, 2, 3, 4], finished: true });
    show();
    expect(await screen.findByRole("link", { name: /책에서 앞뒤로 읽기/ })).toHaveAttribute(
      "href",
      wordsAtHref(CONTENT.volume, 42),
    );
  });

  it("원문 읽기가 허용되지 않은 권이면 책으로 가는 버튼을 두지 않는다", async () => {
    seedDraft({ at: 4, completed: [1, 2, 3, 4], finished: true });
    show(false);
    expect(await screen.findByRole("link", { name: "오늘 훈독 기록 보기" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /책에서/ })).not.toBeInTheDocument();
  });

  it("새벽(KST 0~5시): 진행과 상관없이 어제 말씀 안내만 보인다", async () => {
    vi.setSystemTime(DAWN);
    seedDraft({ at: 4, completed: [1, 2, 3, 4], finished: true });
    const { container } = show();
    expect(await screen.findByText("새 말씀은 새벽 5시에 열려요")).toBeInTheDocument();
    expect(screen.getByText("어제 말씀 · 천성경 말씀 11–14")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /책에서 읽기/ })).toHaveAttribute("href", wordsHref(CONTENT.volume));
    expect(container.querySelector(".lib-td")).toBeNull();
  });

  it("오늘 공개분이 없거나 불러오지 못하면 칸을 그리지 않는다", async () => {
    vi.mocked(meditateAPI.today).mockResolvedValue(null);
    const empty = show();
    await vi.waitFor(() => expect(meditateAPI.today).toHaveBeenCalled());
    expect(empty.container).toBeEmptyDOMElement();
    empty.unmount();

    vi.mocked(meditateAPI.today).mockRejectedValue(new ApiError(500, { message: "x" }));
    const failed = show();
    await vi.waitFor(() => expect(meditateAPI.today).toHaveBeenCalledTimes(2));
    expect(failed.container).toBeEmptyDOMElement();
  });
});
