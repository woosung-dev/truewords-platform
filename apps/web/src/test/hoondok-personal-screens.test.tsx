import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { CardPublic } from "@truewords/api-client-ts/types";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// 맞춤 말씀 앱 안 화면 — 홈 책갈피 까닭 줄 · 받기 화면 카드 · 관심사와 마음 바꾸기 · 정원 입구.
// 관심 주제·요즘 마음은 계정 값(API-HD-093)이다 — 비로그인은 고르기 대신 로그인 안내를 본다.
const cards = vi.hoisted(() => ({ list: vi.fn(), today: vi.fn(), mine: vi.fn(), receive: vi.fn(), shared: vi.fn() }));
vi.mock("@/features/hoondok/cards/api", () => ({ cardsAPI: cards }));
const session = vi.hoisted(() => ({ user: null as { id: string; email: string; display_name: string } | null }));
// 계정 저장소 흉내 — GET 은 지금 값, PUT 은 전체 교체
const account = vi.hoisted(() => ({
  value: { interests: [] as string[], moods: [] as string[], updated_at: null as string | null },
}));
const personalization = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }));
vi.mock("@/features/hoondok/personal/api", () => ({ personalizationAPI: personalization }));
vi.mock("@/features/identity/use-current-user", () => ({
  CURRENT_USER_KEY: ["hoondok", "me"],
  useCurrentUser: () => ({ user: session.user, isLoading: false, isError: false, refetch: vi.fn() }),
}));
// 받기 화면은 모션·FLIP 을 쓰므로 어떤 카드로 열렸는지만 본다
const bookmarkScreen = vi.hoisted(() => vi.fn());
vi.mock("@/features/hoondok/cards/components/bookmark-screen", () => ({
  BookmarkScreen: (props: { card: CardPublic }) => {
    bookmarkScreen(props.card.id);
    return <p>받기 화면 {props.card.id}</p>;
  },
}));

import { PersonalGardenEntry } from "@/features/hoondok/personal/components/garden-entry";
import { PersonalBookmarkHome } from "@/features/hoondok/personal/components/home-bookmark";
import { InterestsScreen } from "@/features/hoondok/personal/components/interests-screen";
import { PersonalBookmarkScreen } from "@/features/hoondok/personal/components/personal-bookmark-screen";
import { FALLBACK_REASON, homeReason, scoreCard } from "@/features/hoondok/personal/pick";

const FAMILY_CARD: CardPublic = {
  id: "00000000-0000-4000-8000-0000000c0002",
  text: "역사는 남성과 여성을 접촉시켜 나왔습니다.",
  volume: "천성경 제3편",
  chunk_id: "chunk-10",
  chunk_index: 9,
  work_title: "천성경",
  source_label: "천성경 제3편 1장 10",
  topic: "부부, 가정",
  can_read_full_text: true,
};
const COMFORT_CARD: CardPublic = {
  ...FAMILY_CARD,
  id: "00000000-0000-4000-8000-0000000c0003",
  volume: "천성경 제5편",
  source_label: "천성경 제5편 2장 4",
  topic: "위로, 고난·인내",
};
const TODAY_CARD: CardPublic = {
  ...FAMILY_CARD,
  id: "today-card",
  volume: "천성경 제1편",
  topic: "사랑",
  source_label: "천성경 제1편 3장 2",
};

function wrap(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{children}</QueryClientProvider>);
}

const ME = { id: "u1", email: "a@b.c", display_name: "효진" };

/** 로그인하고 계정에 답을 둔다 */
function storeAnswers(value: { interests?: string[]; moods?: string[] }) {
  session.user = ME;
  account.value = { interests: [], moods: [], ...value, updated_at: "2026-12-01T00:00:00Z" };
}

beforeEach(() => {
  localStorage.clear();
  account.value = { interests: [], moods: [], updated_at: null };
  personalization.get.mockImplementation(async () => account.value);
  personalization.put.mockImplementation(async (body: { interests: string[]; moods: string[] }) => {
    account.value = { ...body, updated_at: "2026-12-14T00:00:00Z" };
    return account.value;
  });
  vi.stubEnv("NEXT_PUBLIC_HOONDOK_CARDS", "1");
  cards.list.mockResolvedValue({ items: [FAMILY_CARD, COMFORT_CARD, TODAY_CARD] });
  cards.today.mockResolvedValue({ date: "2026-10-23", card: TODAY_CARD });
  window.scrollTo = vi.fn();
});

afterEach(() => {
  session.user = null;
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

describe("홈 책갈피 까닭 한 줄", () => {
  beforeEach(() => {
    session.user = ME;
    cards.mine.mockResolvedValue({ items: [], shelves: [] });
  });

  it("homeReason: 겹친 이름을 두 개까지 인용한다", () => {
    const both = scoreCard(FAMILY_CARD, { interests: ["family", "blessing", "prayer"], moods: [] });
    expect(homeReason(both)).toBe("‘가정과 부부’와 ‘축복과 결혼 준비’를 고르셔서 꽂아 둔 장이에요");
    const mood = scoreCard(COMFORT_CARD, { interests: [], moods: ["tired"] });
    expect(homeReason(mood)).toBe("‘지쳤어요’를 고르셔서 꽂아 둔 장이에요");
    expect(homeReason(null)).toBe(FALLBACK_REASON);
    for (const text of [homeReason(both), homeReason(mood)]) expect(text).not.toMatch(/[—–!]/);
  });

  it("비로그인은 오늘의 공통 카드 한 장 + 로그인 안내 한 줄이고 계정 값·카드 목록을 받지 않는다", async () => {
    session.user = null;
    wrap(<PersonalBookmarkHome todayCard={TODAY_CARD} dateLabel="10월 23일" serverSlot="day" />);
    expect(await screen.findByText("천성경 제1편에서 고른 한 장")).toBeInTheDocument();
    expect(screen.getByText("로그인하면 나에게 맞춘 책갈피를 받아요")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "로그인하고 나에게 맞춘 책갈피 받기" })).toHaveAttribute(
      "href",
      "/onboarding?returnTo=%2F",
    );
    expect(screen.queryByRole("link", { name: "관심 주제 고르기" })).not.toBeInTheDocument();
    expect(personalization.get).not.toHaveBeenCalled();
    expect(cards.list).not.toHaveBeenCalled();
  });

  it("답이 없으면 오늘의 카드 그대로에 '고르기' 줄이 질문 흐름으로 이어지고, 카드 목록을 받지 않는다", async () => {
    wrap(<PersonalBookmarkHome todayCard={TODAY_CARD} dateLabel="10월 23일" serverSlot="day" />);
    expect(await screen.findByText("천성경 제1편에서 고른 한 장")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "오늘의 책갈피" })).toBeInTheDocument();
    expect(screen.getByText("관심 주제를 고르면 맞춘 장이 꽂혀요")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "관심 주제 고르기" })).toHaveAttribute("href", "/start");
    expect(cards.list).not.toHaveBeenCalled();
  });

  it("답이 있으면 맞춘 카드로 바뀌고 까닭 줄과 '바꾸기'(관심사 화면)가 붙는다", async () => {
    storeAnswers({ interests: ["family"], moods: ["tired"] });
    wrap(<PersonalBookmarkHome todayCard={TODAY_CARD} dateLabel="10월 23일" serverSlot="day" />);
    // 마음 일치 2점(위로 카드)이 주제 일치 1점(가정 카드)보다 앞선다
    expect(await screen.findByText("천성경 제5편에서 고른 한 장")).toBeInTheDocument();
    expect(screen.getByText("‘지쳤어요’")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "관심사와 마음 바꾸기" })).toHaveAttribute("href", "/garden/interests");
    // 선택값은 요청에 실리지 않는다(쿼리 없는 목록 하나)
    expect(cards.list).toHaveBeenCalledWith();
  });

  it("겹치는 카드가 없으면 오늘의 카드와 준비 중 문장으로 돌아간다", async () => {
    storeAnswers({ interests: ["principle"] });
    wrap(<PersonalBookmarkHome todayCard={TODAY_CARD} dateLabel="10월 23일" serverSlot="day" />);
    expect(await screen.findByText(FALLBACK_REASON)).toBeInTheDocument();
    expect(await screen.findByText("천성경 제1편에서 고른 한 장")).toBeInTheDocument();
  });
});

describe("받기 화면은 홈과 같은 카드를 받는다", () => {
  it("답이 있으면 고르기가 끝난 뒤 맞춘 카드로만 열린다(오늘 카드로 먼저 열지 않는다)", async () => {
    storeAnswers({ moods: ["tired"] });
    wrap(<PersonalBookmarkScreen todayCard={TODAY_CARD} today="2026-10-23" empty={<p>빈 상태</p>} />);
    expect(await screen.findByText(`받기 화면 ${COMFORT_CARD.id}`)).toBeInTheDocument();
    expect(bookmarkScreen).not.toHaveBeenCalledWith(TODAY_CARD.id);
  });

  it("답이 없고 오늘 카드도 없으면 빈 상태다", async () => {
    session.user = ME;
    wrap(<PersonalBookmarkScreen todayCard={null} today="2026-10-23" empty={<p>빈 상태</p>} />);
    expect(await screen.findByText("빈 상태")).toBeInTheDocument();
  });
});

describe("관심사와 마음 바꾸기", () => {
  it("비로그인은 고르기 대신 로그인 안내이고, 로그인 뒤 이 화면으로 돌아온다", () => {
    wrap(<InterestsScreen />);
    expect(
      screen.getByRole("heading", { name: "로그인하면 관심 주제와 요즘 마음을 고를 수 있어요" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "로그인하고 고르기" })).toHaveAttribute(
      "href",
      "/onboarding?returnTo=%2Fgarden%2Finterests",
    );
    expect(screen.queryByRole("button", { name: "가정과 부부" })).not.toBeInTheDocument();
    expect(personalization.get).not.toHaveBeenCalled();
  });

  it("'많이 힘들어요' 칩·읽는 때 묶음이 없고, 마음은 두 개까지만 켜진다", async () => {
    session.user = ME;
    wrap(<InterestsScreen />);
    fireEvent.click(await screen.findByRole("button", { name: "지쳤어요" }));
    fireEvent.click(screen.getByRole("button", { name: "감사해요" }));
    expect(screen.queryByRole("button", { name: /많이 힘들어요/ })).not.toBeInTheDocument();
    expect(screen.queryByText("읽는 때와 길이")).not.toBeInTheDocument();
    const third = screen.getByRole("button", { name: "외로워요" });
    expect(third).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(third);
    expect(third).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByText(/두 개까지 고를 수 있어요/)).toBeInTheDocument();
  });

  it("저장은 바뀐 것이 있을 때만 되고, 계정에 전체 교체로 쓴다", async () => {
    storeAnswers({ interests: ["family"], moods: ["tired"] });
    wrap(<InterestsScreen />);
    const save = await screen.findByRole("button", { name: "저장" });
    expect(save).toBeDisabled();
    expect(screen.getByText("고른 답은 계정에 저장돼요")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "기도와 정성" }));
    expect(screen.getByRole("status")).toHaveTextContent("바뀐 내용이 있어요");
    fireEvent.click(save);
    expect(await screen.findByText(/저장했어요/)).toBeInTheDocument();
    expect(personalization.put).toHaveBeenCalledWith({ interests: ["family", "prayer"], moods: ["tired"] });
    expect(localStorage.length).toBe(0);
  });

  it("저장이 실패하면 고른 답을 그대로 두고 다시 누르라고 알린다", async () => {
    storeAnswers({ interests: ["family"] });
    personalization.put.mockRejectedValueOnce(new Error("network"));
    wrap(<InterestsScreen />);
    fireEvent.click(await screen.findByRole("button", { name: "기도와 정성" }));
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    expect(await screen.findByText(/저장하지 못했어요/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "기도와 정성" })).toHaveAttribute("aria-pressed", "true");
  });

  it("모두 지우기는 확인 카드를 거쳐 계정 값을 비운다", async () => {
    storeAnswers({ interests: ["family"], moods: ["tired"] });
    wrap(<InterestsScreen />);
    fireEvent.click(await screen.findByRole("button", { name: "모두 지우기" }));
    const confirm = screen.getByRole("group", { name: "고른 답 모두 지우기 확인" });
    expect(within(confirm).getByRole("button", { name: "취소" })).toHaveFocus();
    fireEvent.click(within(confirm).getByRole("button", { name: "지우기" }));
    await waitFor(() => expect(personalization.put).toHaveBeenCalledWith({ interests: [], moods: [] }));
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "가정과 부부" })).toHaveAttribute("aria-pressed", "false"),
    );
  });
});

describe("나의 정원 '나에게 맞추기'", () => {
  it("비로그인은 로그인 안내 줄 하나이고 '마음 한 장'은 없다", () => {
    wrap(<PersonalGardenEntry />);
    const row = screen.getByRole("link", { name: /관심사와 마음/ });
    expect(row).toHaveAttribute("href", "/onboarding?returnTo=%2Fgarden%2Finterests");
    expect(row).toHaveTextContent("로그인하면 고를 수 있어요");
    expect(screen.queryByText("마음 한 장")).not.toBeInTheDocument();
  });

  it("로그인하면 고른 이름을 줄여 보이고 관심사 화면으로 간다", async () => {
    storeAnswers({ interests: ["family"], moods: ["tired"] });
    wrap(<PersonalGardenEntry />);
    const row = await screen.findByRole("link", { name: /관심사와 마음/ });
    expect(row).toHaveAttribute("href", "/garden/interests");
    expect(row).toHaveTextContent("가정과 부부 외 1개");
  });
});
