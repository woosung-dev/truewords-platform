import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// 앱바 햄버거 → 전체 메뉴 드로어 + 즐겨찾기 (밀리의 서재 즐겨찾기 패널 벤치마크, 2026-09-29).
// 메뉴 즐겨찾기는 이 기기 localStorage 에만 둔다 — 서버 요청 없이 동작해야 하고, 저장소가 깨져도 메뉴는 열린다.
// 말씀(책) 핀은 로그인해야 켠다(결정 11차) — 기본은 로그인 상태로 두고, 비로그인은 따로 확인한다.

let pathname = "/garden";
vi.mock("next/navigation", () => ({
  usePathname: () => pathname,
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn() }),
}));
let me: { user: { id: string; email: string; display_name: string } | null; isLoading: boolean } = {
  user: { id: "u1", email: "a@b.c", display_name: "효진" },
  isLoading: false,
};
vi.mock("@/features/identity/use-current-user", () => ({ useCurrentUser: () => me }));
vi.mock("@/features/hoondok/library/api", async (original) => ({
  ...(await original<object>()),
  libraryAPI: { list: vi.fn() },
}));

import { HoondokAppShell } from "@/components/hoondok";
import { libraryAPI } from "@/features/hoondok/library/api";
import { parseFavorites, readFavorites, toggleWorkFavorite } from "@/features/hoondok/menu/favorites";

const KEY = "hoondok:favorites";
const WORK = {
  series: "천성경",
  title: "천성경",
  volume_count: 3,
  allowed_count: 3,
  authority_grade: "O1" as const,
  scope_search: true,
  scope_full_text: true,
};

function show(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{children}</QueryClientProvider>);
}

// 매번 새 엘리먼트를 만든다 — 같은 객체로 rerender 하면 React 가 셸을 다시 그리지 않아 바뀐 경로를 읽지 않는다
const shell = () => (
  <HoondokAppShell>
    <p>본문</p>
  </HoondokAppShell>
);

function openMenu() {
  const view = show(shell());
  // 폰 앱바 버튼과 PC 헤더 버튼이 같은 이름이다 — 폭 전환은 CSS 가 맡는다
  const opener = screen.getAllByRole("button", { name: "전체 메뉴" })[0];
  opener.focus();
  fireEvent.click(opener);
  return Object.assign(screen.getByRole("dialog", { name: "전체 메뉴" }), { view });
}

function favBand(dialog: HTMLElement, title: string) {
  const heading = within(dialog).getByRole("heading", { name: title });
  return heading.closest(".mn-fav") as HTMLElement;
}

beforeEach(() => {
  pathname = "/garden";
  me = { user: { id: "u1", email: "a@b.c", display_name: "효진" }, isLoading: false };
  window.localStorage.clear();
  vi.mocked(libraryAPI.list).mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("즐겨찾기 저장값", () => {
  it("깨진 JSON·모양이 틀린 항목은 버리고 나머지는 살린다", () => {
    expect(parseFavorites("{not json")).toEqual({ menu: [], works: [] });
    expect(
      parseFavorites(
        JSON.stringify({
          menu: ["ask", 3, "ask", "garden"],
          works: [{ series: "천성경", title: "천성경" }, { series: "" }, { series: "천성경", title: "중복" }],
        }),
      ),
    ).toEqual({ menu: ["ask", "garden"], works: [{ series: "천성경", title: "천성경" }] });
  });
});

describe("즐겨찾기 저작물 상한(60권)", () => {
  const pins = (prefix: string, count: number) =>
    Array.from({ length: count }, (_, i) => ({ series: `${prefix}${i}`, title: `책 ${i}` }));
  const save = (works: { series: string; title: string }[]) =>
    window.localStorage.setItem(KEY, JSON.stringify({ menu: [], works }));
  const NEW = { series: "new", title: "새 책" };

  it("서고에서 빠진 옛 핀은 세지 않고, 새 핀을 켤 때 함께 정리한다", () => {
    save([...pins("old", 59), { series: "s0", title: "책 0" }]);
    expect(toggleWorkFavorite(NEW, new Set(["s0", "new"]))).toBe(true);
    expect(readFavorites().works).toEqual([{ series: "s0", title: "책 0" }, NEW]);
  });

  it("서고에 있는 책만으로 60권이면 켜지 않고 저장값도 그대로다", () => {
    const saved = pins("s", 60);
    save(saved);
    expect(toggleWorkFavorite(NEW, new Set([...saved.map((work) => work.series), "new"]))).toBe(false);
    expect(readFavorites().works).toEqual(saved);
  });

  it("서고 목록이 없으면(받기 전·실패) 정리하지 않고 저장된 핀을 모두 센다", () => {
    save(pins("old", 60));
    expect(toggleWorkFavorite(NEW)).toBe(false);
    expect(readFavorites().works).toHaveLength(60);
    save(pins("old", 59));
    expect(toggleWorkFavorite(NEW)).toBe(true);
    expect(readFavorites().works).toEqual([...pins("old", 59), NEW]);
  });
});

describe("전체 메뉴 드로어", () => {
  it("햄버거로 열고, 닫으면 여는 버튼으로 포커스가 돌아온다", async () => {
    const dialog = openMenu();
    expect(dialog).toHaveAttribute("open");
    // 목록은 하단 4탭과 같은 묶음 순서다
    const groups = within(dialog)
      .getAllByRole("heading", { level: 3 })
      .map((heading) => heading.textContent);
    expect(groups).toEqual(["즐겨찾는 메뉴", "즐겨찾는 말씀", "오늘 훈독", "AI 질문", "말씀", "나의 정원"]);

    // 읽기는 제목에서 시작한다
    expect(document.activeElement).toBe(within(dialog).getByRole("heading", { name: "전체 메뉴" }));

    fireEvent.click(within(dialog).getByRole("button", { name: "전체 메뉴 닫기" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(screen.getAllByRole("button", { name: "전체 메뉴" })[0]);
  });

  it("드로어 밖에서 경로가 바뀌면(뒤로 가기) 새 화면 위에 남지 않고 닫힌다", () => {
    const { view } = openMenu();
    pathname = "/ask";
    view.rerender(<QueryClientProvider client={new QueryClient()}>{shell()}</QueryClientProvider>);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("로그인 전에도 전체 메뉴 첫 줄에서 설정·훈독 알림·공지를 각각 바로 열 수 있다", () => {
    me = { user: null, isLoading: false };
    const dialog = openMenu();
    const quick = within(dialog).getByRole("navigation", { name: "바로가기" });
    expect(
      within(quick)
        .getAllByRole("link")
        .map((link) => [link.textContent, link.getAttribute("href")]),
    ).toEqual([
      ["설정", "/settings"],
      ["훈독 알림", "/notifications"],
      ["공지", "/notifications?tab=notices"],
    ]);
    expect(within(dialog).getByRole("link", { name: /^로그인/ })).toHaveAttribute(
      "href",
      "/onboarding?returnTo=%2Fgarden",
    );
    fireEvent.click(within(quick).getByRole("link", { name: "공지" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("로그인 후 표시 이름은 메뉴 안에만 두고 이메일은 표시하지 않는다", () => {
    const dialog = openMenu();
    expect(within(dialog).getByText(/효진/)).toBeInTheDocument();
    expect(within(dialog).queryByText(/a@b.c/)).toBeNull();
    expect(within(dialog).queryByRole("link", { name: /^로그인/ })).toBeNull();
  });

  it("5분 설교 묶음은 메뉴에 없다", () => {
    const dialog = openMenu();
    expect(within(dialog).queryByRole("heading", { level: 3, name: "5분 설교" })).toBeNull();
    expect(within(dialog).queryByText("5분 설교")).toBeNull();
  });

  it("모임 만들기·모임 참여·가족·친구는 메뉴에 없다", () => {
    const dialog = openMenu();
    for (const label of ["모임 만들기", "모임 참여", "가족·친구"]) {
      expect(within(dialog).queryByText(label)).toBeNull();
    }
  });

  it("지운 메뉴의 예전 즐겨찾기 id 는 칩 없이 조용히 빠지고 나머지 칩은 남는다", () => {
    window.localStorage.setItem(KEY, JSON.stringify({ menu: ["group-new", "ask", "group-join", "family"], works: [] }));
    const dialog = openMenu();
    const band = favBand(dialog, "즐겨찾는 메뉴");
    expect(
      within(band)
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual(["질문하기"]);
  });

  it("핀을 누르면 위 띠에 칩이 생기고 기기에 남는다. 초기화 뒤 되돌리기로 복구된다", () => {
    const dialog = openMenu();
    const band = favBand(dialog, "즐겨찾는 메뉴");
    expect(within(band).getByRole("button", { name: "즐겨찾는 메뉴 초기화" })).toBeDisabled();

    const star = within(dialog).getByRole("button", { name: "질문하기 즐겨찾기" });
    fireEvent.click(star);
    expect(star).toHaveAttribute("aria-pressed", "true");
    expect(within(band).getByRole("link", { name: "질문하기" })).toHaveAttribute("href", "/ask/new");
    expect(JSON.parse(window.localStorage.getItem(KEY) ?? "{}")).toEqual({ menu: ["ask"], works: [] });

    fireEvent.click(within(band).getByRole("button", { name: "즐겨찾는 메뉴 초기화" }));
    expect(within(band).queryByRole("link")).toBeNull();
    expect(window.localStorage.getItem(KEY)).toBeNull();
    expect(within(dialog).getByRole("status")).toHaveTextContent("즐겨찾는 메뉴를 비웠어요");
    // 누른 초기화가 막히므로 포커스는 되돌리기로, 되돌린 뒤에는 다시 초기화로 온다 — 패널 밖으로 새지 않는다
    const undo = within(dialog).getByRole("button", { name: "되돌리기" });
    expect(document.activeElement).toBe(undo);

    fireEvent.click(undo);
    expect(within(band).getByRole("link", { name: "질문하기" })).toBeInTheDocument();
    expect(document.activeElement).toBe(within(band).getByRole("button", { name: "즐겨찾는 메뉴 초기화" }));
  });

  it("메뉴 탭만 볼 때는 서고를 요청하지 않고, 말씀 탭에서 저작물을 즐겨찾기한다", async () => {
    vi.mocked(libraryAPI.list).mockResolvedValue({ items: [], works: [WORK] });
    const dialog = openMenu();
    expect(libraryAPI.list).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole("tab", { name: "말씀" }));
    fireEvent.click(await within(dialog).findByRole("button", { name: "천성경 즐겨찾기" }));
    const band = favBand(dialog, "즐겨찾는 말씀");
    expect(within(band).getByRole("link", { name: "천성경" })).toHaveAttribute(
      "href",
      `/library/${encodeURIComponent("천성경")}`,
    );
  });

  it("서고에 있는 즐겨찾는 말씀이 60권이면 말씀 탭의 새 핀은 켜지 않고 안내한다", async () => {
    const saved = Array.from({ length: 60 }, (_, i) => ({ series: `s${i}`, title: `책 ${i}` }));
    window.localStorage.setItem(KEY, JSON.stringify({ menu: [], works: saved }));
    vi.mocked(libraryAPI.list).mockResolvedValue({
      items: [],
      works: [...saved.map((work) => ({ ...WORK, ...work })), WORK],
    });
    const dialog = openMenu();
    fireEvent.click(within(dialog).getByRole("tab", { name: "말씀" }));

    const pin = await within(dialog).findByRole("button", { name: "천성경 즐겨찾기" });
    fireEvent.click(pin);
    expect(pin).toHaveAttribute("aria-pressed", "false");
    expect(JSON.parse(window.localStorage.getItem(KEY) ?? "{}").works).toHaveLength(60);
    // 핀은 스크롤한 목록에서 누르므로 위 띠 알림 줄이 아니라 서랍 안 토스트로 알린다
    expect(within(dialog).getByText("즐겨찾기는 60권까지 둘 수 있어요").closest("[role=status]")).toHaveClass(
      "rd-toast",
    );
  });

  it("서고에서 빠진 옛 핀이 60권이어도 말씀 탭의 새 핀은 켜지고 옛 핀은 정리된다", async () => {
    const saved = Array.from({ length: 60 }, (_, i) => ({ series: `old${i}`, title: `옛 책 ${i}` }));
    window.localStorage.setItem(KEY, JSON.stringify({ menu: [], works: saved }));
    vi.mocked(libraryAPI.list).mockResolvedValue({ items: [], works: [WORK] });
    const dialog = openMenu();
    fireEvent.click(within(dialog).getByRole("tab", { name: "말씀" }));

    const pin = await within(dialog).findByRole("button", { name: "천성경 즐겨찾기" });
    fireEvent.click(pin);
    expect(pin).toHaveAttribute("aria-pressed", "true");
    expect(JSON.parse(window.localStorage.getItem(KEY) ?? "{}").works).toEqual([{ series: "천성경", title: "천성경" }]);
  });

  it("비로그인은 말씀 핀을 누르면 로그인 시트가 뜨고 저장하지 않으며, 기기에 남은 옛 책 핀도 보이지 않는다", async () => {
    me = { user: null, isLoading: false };
    window.localStorage.setItem(KEY, JSON.stringify({ menu: [], works: [{ series: "옛책", title: "옛 책" }] }));
    vi.mocked(libraryAPI.list).mockResolvedValue({ items: [], works: [WORK] });
    const dialog = openMenu();
    expect(within(favBand(dialog, "즐겨찾는 말씀")).queryByRole("link", { name: "옛 책" })).not.toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("tab", { name: "말씀" }));
    const pin = await within(dialog).findByRole("button", { name: "천성경 즐겨찾기" });
    fireEvent.click(pin);
    expect(await screen.findByRole("dialog", { name: "즐겨찾기에 담을까요?" })).toBeInTheDocument();
    expect(pin).toHaveAttribute("aria-pressed", "false");
    expect(JSON.parse(window.localStorage.getItem(KEY) ?? "{}").works).toEqual([{ series: "옛책", title: "옛 책" }]);
  });

  it("서고 목록을 받지 못하면 이유와 다시 시도를 보인다", async () => {
    vi.mocked(libraryAPI.list).mockRejectedValue(new Error("offline"));
    const dialog = openMenu();
    fireEvent.click(within(dialog).getByRole("tab", { name: "말씀" }));
    expect(await within(dialog).findByText(/저작물 목록을 불러오지 못했어요/)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "다시 시도" })).toBeInTheDocument();
  });

  it("저장소 접근이 막혀도 메뉴는 열리고 비어 있는 안내를 보인다", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    const dialog = openMenu();
    expect(within(dialog).getByText("핀을 누르면 자주 여는 메뉴가 여기에 모여요")).toBeInTheDocument();
  });
});
