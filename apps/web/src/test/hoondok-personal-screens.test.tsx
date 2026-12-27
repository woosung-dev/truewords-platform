import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { CardPublic } from "@truewords/api-client-ts/types";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

// 맞춤 말씀 앱 안 화면 — 홈 이번 주 말씀 카드 한 줄 · 받기 화면 카드 · 관심사와 마음 바꾸기 · 마음 한 장.
const cards = vi.hoisted(() => ({ list: vi.fn(), today: vi.fn(), mine: vi.fn(), receive: vi.fn(), shared: vi.fn() }));
// 수령한 상태에서 선택한 카드의 문구를 검증한다.
vi.mock("@/features/hoondok/cards/use-cards", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/hoondok/cards/use-cards")>()),
  useCardReceipt: () => ({ isResolved: true, isReceived: true }),
}));
vi.mock("@/features/hoondok/cards/api", () => ({ cardsAPI: cards }));
// 홈 책갈피 판의 "나의 책갈피" 줄은 로그인 사용자에게만 장 수를 보인다 — 그 묶음에서만 로그인으로 바꾼다
const session = vi.hoisted(() => ({ user: null as { id: string; email: string; display_name: string } | null }));
vi.mock("@/features/identity/use-current-user", () => ({
  CURRENT_USER_KEY: ["hoondok", "me"],
  useCurrentUser: () => ({ user: session.user, isLoading: false, isError: false, refetch: vi.fn() }),
}));
// 마음 한 장 한 줄은 로그인하면 계정에 보낸다 (API-HD-115)
const notes = vi.hoisted(() => ({ addPray: vi.fn(), saveDaily: vi.fn(), list: vi.fn(), remove: vi.fn() }));
vi.mock("@/features/hoondok/note/notes-api", () => ({ notesAPI: notes }));
// 이번 주 말씀 카드 계정 원본(API-HD-134). 조회 실패면 기기에서 고른 장으로 이어 간다
const weekly = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), pin: vi.fn(), list: vi.fn() }));
vi.mock("@/features/hoondok/weekly/api", () => ({ weeklyAPI: weekly }));
// 받기 화면은 모션·FLIP 을 쓰므로 어떤 카드로 열렸는지만 본다
const bookmarkScreen = vi.hoisted(() => vi.fn());
vi.mock("@/features/hoondok/cards/components/bookmark-screen", () => ({
  BookmarkScreen: (props: { card: CardPublic }) => {
    bookmarkScreen(props.card.id);
    return <p>받기 화면 {props.card.id}</p>;
  },
}));

import { ThemeBookmarkHome } from "@/features/hoondok/jeongseong/components/theme-home";
import { InterestsScreen } from "@/features/hoondok/personal/components/interests-screen";
import { PersonalBookmarkScreen } from "@/features/hoondok/personal/components/personal-bookmark-screen";
import { PrayScreen } from "@/features/hoondok/personal/components/pray-screen";
import { ANSWERS_KEY, NOTE_KEY } from "@/features/hoondok/personal/storage";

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
  text: "고난을 넘는 길에 하나님이 함께하십니다.",
  volume: "천성경 제5편",
  source_label: "천성경 제5편 2장 4",
  topic: "위로, 고난·인내",
};
const TODAY_CARD: CardPublic = {
  ...FAMILY_CARD,
  id: "today-card",
  text: "사랑은 주고 잊어버리는 것입니다.",
  volume: "천성경 제1편",
  topic: "사랑",
  source_label: "천성경 제1편 3장 2",
};

function wrap(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{children}</QueryClientProvider>);
}

function storeAnswers(value: Record<string, unknown>) {
  localStorage.setItem(
    ANSWERS_KEY,
    JSON.stringify({ interests: [], moods: [], readingTime: null, readingLength: null, ...value }),
  );
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, "");
  vi.stubEnv("NEXT_PUBLIC_HOONDOK_CARDS", "1");
  cards.list.mockResolvedValue({ items: [FAMILY_CARD, COMFORT_CARD, TODAY_CARD] });
  cards.today.mockResolvedValue({ date: "2026-10-23", card: TODAY_CARD });
  weekly.get.mockRejectedValue(new Error("offline"));
  window.scrollTo = vi.fn();
});

afterEach(() => {
  session.user = null;
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

describe("홈 이번 주 말씀 카드 한 줄", () => {
  beforeEach(() => {
    session.user = { id: "u1", email: "a@b.c", display_name: "효진" };
    cards.mine.mockResolvedValue({ items: [], shelves: [] });
  });

  it("답이 없으면 오늘의 카드가 이번 주 장으로 한 줄에 놓이고 /bookmark 에 이어진다", async () => {
    wrap(<ThemeBookmarkHome todayCard={TODAY_CARD} serverSlot="day" />);
    expect(await screen.findByText(TODAY_CARD.text)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /이번 주 말씀 카드/ })).toHaveAttribute("href", "/bookmark");
  });

  it("답이 있으면 맞춘 카드가 한 줄에 놓인다", async () => {
    storeAnswers({ interests: ["family"], moods: ["tired"] });
    wrap(<ThemeBookmarkHome todayCard={TODAY_CARD} serverSlot="day" />);
    // 관심 주제가 장을 고른다 — 마음만 겹친 위로 카드보다 주제가 겹친 가정 카드가 앞선다
    expect(await screen.findByText(FAMILY_CARD.text)).toBeInTheDocument();
    // 선택값은 요청에 실리지 않는다(쿼리 없는 목록 하나)
    expect(cards.list).toHaveBeenCalledWith();
  });

  it("겹치는 카드가 없으면 오늘의 카드로 돌아간다", async () => {
    storeAnswers({ interests: ["principle"] });
    wrap(<ThemeBookmarkHome todayCard={TODAY_CARD} serverSlot="day" />);
    expect(await screen.findByText(TODAY_CARD.text)).toBeInTheDocument();
  });
});

describe("받기 화면은 홈과 같은 카드를 받는다", () => {
  it("답이 있으면 고르기가 끝난 뒤 맞춘 카드로만 열린다(오늘 카드로 먼저 열지 않는다)", async () => {
    storeAnswers({ moods: ["tired"] });
    wrap(<PersonalBookmarkScreen todayCard={TODAY_CARD} today="2026-10-23" empty={<p>빈 상태</p>} />);
    expect(await screen.findByText(`받기 화면 ${COMFORT_CARD.id}`)).toBeInTheDocument();
    expect(bookmarkScreen).not.toHaveBeenCalledWith(TODAY_CARD.id);
  });

  it("고를 카드도 오늘 카드도 없으면 빈 상태다", async () => {
    cards.list.mockResolvedValue({ items: [] });
    cards.today.mockResolvedValue({ date: "2026-10-23", card: null });
    wrap(<PersonalBookmarkScreen todayCard={null} today="2026-10-23" empty={<p>빈 상태</p>} />);
    // 답이 없어도 이번 주 장을 고르느라 목록을 받은 뒤에 정한다
    expect(await screen.findByText("빈 상태")).toBeInTheDocument();
  });
});

describe("관심사와 마음 바꾸기", () => {
  it("'많이 힘들어요'와 상담 연락처가 없고, 마음은 두 개까지만 켜진다", () => {
    wrap(<InterestsScreen />);
    expect(screen.queryByRole("button", { name: /많이 힘들어요/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /109|1577/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "지쳤어요" }));
    fireEvent.click(screen.getByRole("button", { name: "감사해요" }));
    const third = screen.getByRole("button", { name: "외로워요" });
    expect(third).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(third);
    expect(third).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByText(/두 개까지 고를 수 있어요/)).toBeInTheDocument();
  });

  it("비로그인: 저장은 바뀐 것이 있을 때만 되고 이 기기에 쓰며, 로그인하면 계정에 남는다고 알린다", () => {
    storeAnswers({ interests: ["family"] });
    wrap(<InterestsScreen />);
    const save = screen.getByRole("button", { name: "저장" });
    expect(save).toBeDisabled();
    expect(screen.getByText("고른 답은 로그인하면 계정에 남아요")).toBeInTheDocument();
    expect(screen.queryByText(/이 기기에만/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "기도와 정성" }));
    expect(screen.getByRole("status")).toHaveTextContent("바뀐 내용이 있어요");
    fireEvent.click(save);
    const stored = JSON.parse(localStorage.getItem(ANSWERS_KEY) ?? "{}");
    expect(stored.interests).toEqual(["family", "prayer"]);
    expect(screen.getByRole("status")).toHaveTextContent("저장했어요");
  });

  it("관심 주제는 묶음마다 세 개 먼저 보이고, '더 보기'를 누르면 나머지가 펴지며 버튼이 사라진다", () => {
    wrap(<InterestsScreen />);
    const family = screen.getByRole("group", { name: "가정과 관계" });
    expect(within(family).getAllByRole("button", { pressed: false })).toHaveLength(3);
    expect(screen.queryByRole("button", { name: "효정" })).not.toBeInTheDocument();
    fireEvent.click(within(family).getByRole("button", { name: "가정과 관계 더 보기" }));
    expect(within(family).queryByRole("button", { name: "가정과 관계 더 보기" })).not.toBeInTheDocument();
    // 새로 나온 첫 선택지로 포커스가 간다
    expect(within(family).getByRole("button", { name: "축복과 결혼 준비" })).toHaveFocus();
    expect(within(family).getByRole("button", { name: "효정" })).toHaveAttribute("aria-pressed", "false");
    // 다른 묶음은 그대로 접혀 있다
    expect(screen.queryByRole("button", { name: "참사랑" })).not.toBeInTheDocument();
  });

  it("숨은 선택지를 이미 골랐으면 그 묶음은 처음부터 펴져 있다", () => {
    storeAnswers({ interests: ["true_love"] });
    wrap(<InterestsScreen />);
    expect(screen.getByRole("button", { name: "참사랑" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("button", { name: "하늘과 참부모님 더 보기" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "가정과 관계 더 보기" })).toBeInTheDocument();
  });

  it("모두 지우기는 확인 카드를 거쳐 저장값을 지운다", () => {
    storeAnswers({ interests: ["family"], moods: ["tired"] });
    wrap(<InterestsScreen />);
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
    fireEvent.click(screen.getByRole("button", { name: "모두 지우기" }));
    const confirm = screen.getByRole("group", { name: "고른 답 모두 지우기 확인" });
    // 화면 아래 고정 저장 줄에 가리지 않게 카드를 가운데로 올린다
    expect(scroll).toHaveBeenCalledWith({ block: "center" });
    expect(scroll.mock.contexts[0]).toBe(confirm);
    scroll.mockRestore();
    expect(within(confirm).getByRole("button", { name: "취소" })).toHaveFocus();
    fireEvent.click(within(confirm).getByRole("button", { name: "지우기" }));
    expect(localStorage.getItem(ANSWERS_KEY)).toBeNull();
    expect(screen.getByRole("button", { name: "가정과 부부" })).toHaveAttribute("aria-pressed", "false");
  });
});

describe("마음 한 장", () => {
  it("마음 하나 → 맞춘 말씀 → 한 줄(비로그인은 탭에만) → 보내기 → 마침, 단계마다 새 제목으로 포커스", async () => {
    wrap(<PrayScreen />);
    expect(screen.getByRole("button", { name: "말씀 받기" })).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: "지쳤어요" }));
    expect(screen.getByRole("radio", { name: "지쳤어요" })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("button", { name: "말씀 받기" }));
    expect(screen.getByRole("heading", { level: 2, name: "지금 마음에 맞춘 말씀이에요" })).toHaveFocus();
    expect(await screen.findByText(COMFORT_CARD.source_label)).toBeInTheDocument();
    expect(screen.getByText("앱이 고른 원문 단락이에요. 공식 해설이나 지금 하신 말씀은 아니에요.")).toBeInTheDocument();

    // 고른 장이 화면에 보인 뒤 부모로 올라오는 데(onCard) 한 박자가 더 걸린다 — 버튼이 켜질 때까지 기다린다
    await waitFor(() => expect(screen.getByRole("button", { name: "한 줄 적기" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "한 줄 적기" }));
    fireEvent.change(screen.getByLabelText("내 메모"), { target: { value: "  먼저 고맙다고 말하기  " } });
    expect(
      screen.getByText(
        "적은 한 줄은 지금 연 창에만 있어요. 새로 가입하거나 이 기기에서 쓰던 계정으로 로그인할 때만 옮겨져요.",
      ),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "다음" }));
    // 비로그인은 탭 임시본에만 두고 기기 저장소에는 쓰지 않는다 — 로그인하면 계정으로 넘긴다
    const guest = JSON.parse(sessionStorage.getItem("hoondok:guest:pray") ?? "[]");
    expect(guest).toEqual([expect.objectContaining({ card_id: COMFORT_CARD.id, text: "먼저 고맙다고 말하기" })]);
    expect(localStorage.getItem(NOTE_KEY)).toBeNull();

    expect(screen.getByRole("heading", { level: 2, name: "이 말씀을 보낼까요?" })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "보내지 않고 마치기" }));
    expect(screen.getByRole("heading", { level: 2, name: "오늘 마음 한 장을 마쳤어요" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "오늘 훈독으로" })).toHaveAttribute("href", "/");
    // 마음 한 장의 마음은 저장된 답을 바꾸지 않는다
    expect(localStorage.getItem(ANSWERS_KEY)).toBeNull();
    // 마치면 적던 글의 임시본은 남기지 않는다
    expect(sessionStorage.getItem("hoondok:guest:flow:pray")).toBeNull();
  });

  it("뒤로 가기는 앞 단계로 가고, 같은 글을 다시 넘겨도 한 줄은 한 번만 남는다", async () => {
    wrap(<PrayScreen />);
    fireEvent.click(screen.getByRole("radio", { name: "지쳤어요" }));
    fireEvent.click(screen.getByRole("button", { name: "말씀 받기" }));
    await screen.findByText(COMFORT_CARD.source_label);
    fireEvent.click(screen.getByRole("button", { name: "한 줄 적기" }));
    fireEvent.change(screen.getByLabelText("내 메모"), { target: { value: "먼저 듣기" } });
    fireEvent.click(screen.getByRole("button", { name: "다음" }));
    expect(screen.getByRole("heading", { level: 2, name: "이 말씀을 보낼까요?" })).toBeInTheDocument();

    act(() => window.history.back());
    expect(await screen.findByLabelText("내 메모")).toHaveValue("먼저 듣기");
    fireEvent.click(screen.getByRole("button", { name: "다음" }));
    expect(JSON.parse(sessionStorage.getItem("hoondok:guest:pray") ?? "[]")).toHaveLength(1);

    // 돌아와 고친 글은 앞 글을 바꾼다
    act(() => window.history.back());
    fireEvent.change(await screen.findByLabelText("내 메모"), { target: { value: "먼저 끝까지 듣기" } });
    fireEvent.click(screen.getByRole("button", { name: "다음" }));
    expect(JSON.parse(sessionStorage.getItem("hoondok:guest:pray") ?? "[]")).toEqual([
      expect.objectContaining({ text: "먼저 끝까지 듣기" }),
    ]);
  });

  it("새로고침해도 보던 단계와 적던 글이 남는다", async () => {
    const first = wrap(<PrayScreen />);
    fireEvent.click(screen.getByRole("radio", { name: "지쳤어요" }));
    fireEvent.click(screen.getByRole("button", { name: "말씀 받기" }));
    await screen.findByText(COMFORT_CARD.source_label);
    fireEvent.click(screen.getByRole("button", { name: "한 줄 적기" }));
    fireEvent.change(screen.getByLabelText("내 메모"), { target: { value: "먼저 듣기" } });
    first.unmount();

    wrap(<PrayScreen />);
    expect(screen.getByLabelText("내 메모")).toHaveValue("먼저 듣기");
    await waitFor(() => expect(screen.getByRole("button", { name: "다음" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "다음" }));
    expect(screen.getByText(COMFORT_CARD.text)).toBeInTheDocument();
  });

  it("로그인하면 적은 한 줄을 계정에 보내고 마침 화면에서 알린다", async () => {
    session.user = { id: "user-1", email: "a@example.com", display_name: "가" };
    notes.addPray.mockResolvedValue({});
    wrap(<PrayScreen />);
    fireEvent.click(screen.getByRole("radio", { name: "지쳤어요" }));
    fireEvent.click(screen.getByRole("button", { name: "말씀 받기" }));
    await screen.findByText(COMFORT_CARD.source_label);
    fireEvent.click(screen.getByRole("button", { name: "한 줄 적기" }));
    // 부하가 걸리면 단계 전환이 한 박자 늦게 그려져 간헐 실패했다 — 메모 칸이 그려질 때까지 기다린다
    fireEvent.change(await screen.findByLabelText("내 메모"), { target: { value: "먼저 듣기" } });
    expect(screen.getByText("적은 한 줄은 내 계정에 남아요")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "다음" }));
    fireEvent.click(screen.getByRole("button", { name: "보내지 않고 마치기" }));
    expect(await screen.findByText("적은 한 줄은 내 계정에 남았어요.")).toBeInTheDocument();
    expect(notes.addPray).toHaveBeenCalledWith(
      expect.objectContaining({ card_id: COMFORT_CARD.id, text: "먼저 듣기" }),
    );
    expect(localStorage.getItem(NOTE_KEY)).toBeNull();
  });

  it("보내기 시트에서 글로 복사하면 결과를 시트 안에 알리고 잠시 뒤 지운다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    onTestFinished(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
      Reflect.deleteProperty(navigator, "clipboard");
    });
    wrap(<PrayScreen />);
    fireEvent.click(screen.getByRole("radio", { name: "지쳤어요" }));
    fireEvent.click(screen.getByRole("button", { name: "말씀 받기" }));
    await screen.findByText(COMFORT_CARD.source_label);
    await waitFor(() => expect(screen.getByRole("button", { name: "한 줄 적기" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "한 줄 적기" }));
    fireEvent.click(await screen.findByRole("button", { name: "적지 않고 넘어가기" }));
    fireEvent.click(await screen.findByRole("button", { name: "보내기" }));
    // 시트는 모달이라 바깥 본문의 글은 가려지고 읽히지 않는다 — 시트 안에서만 찾는다
    const sheet = screen.getByRole("dialog", { name: "사진 카드로 보내기" });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fireEvent.click(within(sheet).getByRole("button", { name: "글로 복사" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledOnce());
    expect(await within(sheet).findByText("말씀과 출처·링크를 글로 복사했어요")).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(2400));
    expect(within(sheet).queryByText("말씀과 출처·링크를 글로 복사했어요")).not.toBeInTheDocument();
  });
});
