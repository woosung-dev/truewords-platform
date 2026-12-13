import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { CardPublic } from "@truewords/api-client-ts/types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// 맞춤 첫 말씀 질문 흐름 (/start) — 로그인 안내·단계 이동·포커스·두 개 제한·계정 저장·첫 말씀 상태.
const cards = vi.hoisted(() => ({ list: vi.fn(), today: vi.fn() }));
vi.mock("@/features/hoondok/cards/api", () => ({ cardsAPI: { list: cards.list, today: cards.today } }));
const currentUser = vi.hoisted(() => ({ value: { user: null as { id: string; display_name: string } | null } }));
vi.mock("@/features/identity/use-current-user", () => ({
  CURRENT_USER_KEY: ["hoondok", "me"],
  useCurrentUser: () => ({ ...currentUser.value, isLoading: false, isError: false, refetch: vi.fn() }),
}));
const personalization = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }));
vi.mock("@/features/hoondok/personal/api", () => ({ personalizationAPI: personalization }));

import { StartFlow } from "@/features/hoondok/personal/components/start-flow";
import { afterSignupHref, START_PATH } from "@/features/hoondok/personal/start";

const FAMILY_CARD: CardPublic = {
  id: "00000000-0000-4000-8000-0000000c0002",
  text: "역사는 남성과 여성을 접촉시켜 나왔습니다.",
  volume: "천성경 제1편",
  chunk_id: "chunk-10",
  chunk_index: 9,
  work_title: "천성경",
  source_label: "천성경 제1편 3장 10",
  topic: "부부, 가정",
  can_read_full_text: true,
};
const TODAY_CARD: CardPublic = { ...FAMILY_CARD, id: "today-card", topic: "사랑", source_label: "천성경 제1편 3장 2" };

function renderFlow() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <StartFlow />
    </QueryClientProvider>,
  );
}

/** 계정 값을 읽은 뒤 환영 화면에서 시작하기를 누른다 */
async function begin() {
  fireEvent.click(await screen.findByRole("button", { name: "시작하기" }));
}

function next() {
  fireEvent.click(screen.getByRole("button", { name: "다음" }));
}

beforeEach(() => {
  localStorage.clear();
  currentUser.value = { user: { id: "u1", display_name: "은혜" } };
  personalization.get.mockResolvedValue({ interests: [], moods: [], updated_at: null });
  personalization.put.mockImplementation(async (body: { interests: string[]; moods: string[] }) => ({
    ...body,
    updated_at: "2026-12-14T00:00:00Z",
  }));
  cards.list.mockResolvedValue({ items: [FAMILY_CARD, TODAY_CARD] });
  cards.today.mockResolvedValue({ date: "2026-10-23", card: TODAY_CARD });
  window.scrollTo = vi.fn();
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

describe("비로그인", () => {
  it("질문 대신 로그인 안내를 보이고 로그인 뒤 /start 로 돌아온다", () => {
    currentUser.value = { user: null };
    renderFlow();
    expect(
      screen.getByRole("heading", { level: 2, name: "로그인하면 나에게 맞춘 첫 말씀을 골라 드려요" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "로그인하고 시작하기" })).toHaveAttribute(
      "href",
      "/onboarding?returnTo=%2Fstart",
    );
    expect(screen.getByRole("link", { name: "질문 없이 시작하기" })).toHaveAttribute("href", "/");
    expect(screen.queryByRole("button", { name: "시작하기" })).not.toBeInTheDocument();
    expect(personalization.get).not.toHaveBeenCalled();
  });
});

describe("맞춤 첫 말씀 질문 흐름", () => {
  it("계정 값을 읽기 전에는 환영도 질문도 그리지 않는다", () => {
    personalization.get.mockReturnValue(new Promise(() => {}));
    renderFlow();
    expect(screen.getByRole("status", { name: "불러오는 중" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "시작하기" })).not.toBeInTheDocument();
  });

  it("환영 → 질문 1: 두 가지만 묻고(읽는 때 없음) 새 제목으로 포커스가 옮겨 가며 문서 제목이 바뀐다", async () => {
    renderFlow();
    expect(await screen.findByRole("heading", { level: 2, name: "먼저 두 가지만 여쭐게요" })).toBeInTheDocument();
    expect(screen.queryByText("읽는 때")).not.toBeInTheDocument();
    expect(screen.getByText("고른 답은 계정에 저장돼요")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "질문 없이 시작하기" })).toHaveAttribute("href", "/");
    await begin();
    const title = screen.getByRole("heading", { level: 2, name: "어떤 말씀을 자주 펼치고 싶으세요?" });
    expect(title).toHaveFocus();
    expect(document.title).toBe("질문 1 / 2 · 훈독");
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuetext", "질문 2개 중 1번째");
  });

  it("질문 1은 하나 이상 골라야 넘어가고, 행이 checkbox 로 상태를 말한다", async () => {
    renderFlow();
    await begin();
    expect(screen.getByRole("button", { name: "다음" })).toBeDisabled();
    expect(screen.getByText("하나 이상 고르면 넘어갈 수 있어요")).toBeInTheDocument();
    const row = screen.getByRole("checkbox", { name: /가정과 부부/ });
    fireEvent.click(row);
    expect(row).toHaveAttribute("aria-checked", "true");
    expect(screen.getByText("1개 골랐어요")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "다음" })).toBeEnabled();
  });

  it("질문 2: 두 개를 고르면 나머지가 꺼지고, '많이 힘들어요'·위기 안내는 없다", async () => {
    renderFlow();
    await begin();
    fireEvent.click(screen.getByRole("checkbox", { name: /가정과 부부/ }));
    next();
    fireEvent.click(screen.getByRole("checkbox", { name: "지쳤어요" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "고민이 있어요" }));
    const thankful = screen.getByRole("checkbox", { name: "감사해요" });
    expect(thankful).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(thankful);
    expect(thankful).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText("두 개까지 고를 수 있어요")).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: "많이 힘들어요" })).not.toBeInTheDocument();
    expect(screen.queryByText(/자살예방상담|혼자 견디지/)).not.toBeInTheDocument();
  });

  it("질문 2 → 첫 말씀: 답을 계정에 저장하고, 겹치는 실제 카드와 이름 제목·까닭·공식성 안내를 보인다", async () => {
    renderFlow();
    await begin();
    fireEvent.click(screen.getByRole("checkbox", { name: /가정과 부부/ }));
    next();
    fireEvent.click(screen.getByRole("checkbox", { name: "감사해요" }));
    fireEvent.click(screen.getByRole("button", { name: "첫 말씀 보기" }));

    expect(await screen.findByText(FAMILY_CARD.text)).toBeInTheDocument();
    expect(personalization.put).toHaveBeenCalledWith({ interests: ["family"], moods: ["thankful"] });
    expect(localStorage.length).toBe(0);
    expect(screen.getByRole("heading", { level: 2, name: "은혜님을 위해 고른 첫 말씀" })).toHaveFocus();
    expect(screen.getByText(/고르셔서 그 주제와 겹치는 단락을 먼저 골랐어요/)).toBeInTheDocument();
    expect(screen.getByText("앱이 고른 원문 단락이에요. 공식 해설이나 지금 하신 말씀은 아니에요.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "이 단락 읽기" }).getAttribute("href")).toContain(`card=${FAMILY_CARD.id}`);
    expect(screen.getByRole("link", { name: "오늘 훈독으로" })).toHaveAttribute("href", "/");
    expect(screen.queryByText(/예시 구절|공식 원문/)).not.toBeInTheDocument();
    // 카드 목록 요청에는 선택값을 싣지 않는다 — 목록 API 는 인자 없이 부른다
    expect(cards.list).toHaveBeenCalledWith();
  });

  it("저장하지 못하면 질문 2에 머물고 다시 누르라고 알린다", async () => {
    personalization.put.mockRejectedValueOnce(new Error("offline"));
    renderFlow();
    await begin();
    fireEvent.click(screen.getByRole("checkbox", { name: /가정과 부부/ }));
    next();
    fireEvent.click(screen.getByRole("button", { name: "첫 말씀 보기" }));
    expect(await screen.findByText(/저장하지 못했어요/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "요즘 마음은 어떠세요?" })).toBeInTheDocument();
  });

  it("건너뛰기: 마음 없이 저장하고, 겹치는 장이 없으면 오늘 편성 카드로 돌아가 '고른' 말씀이라 부르지 않는다", async () => {
    cards.list.mockResolvedValue({ items: [TODAY_CARD] });
    renderFlow();
    await begin();
    fireEvent.click(screen.getByRole("checkbox", { name: /평화와 통일/ }));
    next();
    fireEvent.click(screen.getByRole("checkbox", { name: "지쳤어요" }));
    fireEvent.click(screen.getByRole("button", { name: "건너뛰기" }));
    expect(await screen.findByText(TODAY_CARD.text)).toBeInTheDocument();
    expect(personalization.put).toHaveBeenCalledWith({ interests: ["peace"], moods: [] });
    expect(screen.getByRole("heading", { level: 2, name: "오늘 말씀부터 드릴게요" })).toBeInTheDocument();
    expect(
      screen.getByText("고르신 주제에 맞는 장을 아직 준비하고 있어요. 오늘의 한 장을 먼저 드려요."),
    ).toBeInTheDocument();
  });

  it("카드를 못 받으면 고른 답을 지키고 다시 받기를 준다", async () => {
    // 목록 훅은 한 번 다시 시도한다(retry 1) — 두 번 모두 실패시킨다
    cards.list.mockRejectedValue(new Error("offline"));
    renderFlow();
    await begin();
    fireEvent.click(screen.getByRole("checkbox", { name: /가정과 부부/ }));
    next();
    fireEvent.click(screen.getByRole("button", { name: "첫 말씀 보기" }));
    expect(await screen.findByText("말씀을 받지 못했어요", {}, { timeout: 3000 })).toBeInTheDocument();

    cards.list.mockResolvedValue({ items: [FAMILY_CARD, TODAY_CARD] });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "다시 받기" }));
    });
    expect(await screen.findByText(FAMILY_CARD.text)).toBeInTheDocument();
  });

  it("계정에 고른 답이 있으면 이어서 고치고, 답 바꾸기는 질문 1로 돌아간다", async () => {
    personalization.get.mockResolvedValue({
      interests: ["children"],
      moods: ["joy"],
      updated_at: "2026-12-01T00:00:00Z",
    });
    renderFlow();
    await begin();
    expect(screen.getByRole("checkbox", { name: /자녀와 부모/ })).toHaveAttribute("aria-checked", "true");
    next();
    expect(screen.getByRole("checkbox", { name: "기쁜 일이 있어요" })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("button", { name: "첫 말씀 보기" }));
    await screen.findByText(TODAY_CARD.text);
    fireEvent.click(screen.getAllByRole("button", { name: "답 바꾸기" })[0]);
    expect(screen.getByRole("checkbox", { name: /자녀와 부모/ })).toHaveAttribute("aria-checked", "true");
  });
});

describe("부엉이 마스코트(B 길잡이)", () => {
  it("플래그를 켜면 첫 화면에만 인사하는 부엉이와 바꾸기 안내가 있고, 질문 단계에는 부엉이가 없다", async () => {
    vi.stubEnv("NEXT_PUBLIC_HOONDOK_MASCOT", "1");
    const { container } = renderFlow();
    await screen.findByRole("button", { name: "시작하기" });
    expect(container.querySelector('img.owl[data-pose="welcome"]')).not.toBeNull();
    expect(screen.getByText("고른 답은 나의 정원에서 언제든 바꿀 수 있어요.")).toBeInTheDocument();
    await begin();
    expect(container.querySelector(".owl")).toBeNull();
  });

  it("플래그가 없으면 첫 화면에 부엉이도 바꾸기 안내도 없다", async () => {
    const { container } = renderFlow();
    await screen.findByRole("button", { name: "시작하기" });
    expect(container.querySelector(".owl")).toBeNull();
    expect(screen.queryByText("고른 답은 나의 정원에서 언제든 바꿀 수 있어요.")).toBeNull();
  });
});

describe("첫 말씀 제목", () => {
  it("이름이 없으면 대체 호칭 없이 '오늘의 첫 말씀' 이다", async () => {
    currentUser.value = { user: { id: "u1", display_name: "" } };
    renderFlow();
    await begin();
    fireEvent.click(screen.getByRole("checkbox", { name: /가정과 부부/ }));
    next();
    fireEvent.click(screen.getByRole("button", { name: "첫 말씀 보기" }));
    expect(await screen.findByRole("heading", { level: 2, name: "오늘의 첫 말씀" })).toBeInTheDocument();
  });
});

describe("가입 직후 이동", () => {
  it("돌아갈 곳이 기본값(홈)이고 책갈피가 켜진 빌드일 때만 질문 흐름으로 보낸다", () => {
    vi.stubEnv("NEXT_PUBLIC_HOONDOK_CARDS", "1");
    expect(afterSignupHref("/")).toBe(START_PATH);
    expect(afterSignupHref("/read?d=2026-11-04")).toBe("/read?d=2026-11-04");
    expect(afterSignupHref("/read")).toBe("/read");
    vi.stubEnv("NEXT_PUBLIC_HOONDOK_CARDS", "0");
    expect(afterSignupHref("/")).toBe("/");
  });
});
