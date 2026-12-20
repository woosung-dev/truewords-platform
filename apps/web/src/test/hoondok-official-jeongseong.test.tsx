import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockPush = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/",
  useSearchParams: () => ({ get: () => null }),
}));

import { OfficialJeongseongLine, officialChipText } from "@/features/hoondok/jeongseong/components/official-home";
import {
  CLOSE_HREF,
  OFFICIAL_CLOSE_HREF,
  ThemeBookmarkHome,
  ThemeJeongseongChip,
} from "@/features/hoondok/jeongseong/components/theme-home";
import { useThemeJeongseong } from "@/features/hoondok/jeongseong/use-theme";
import type {
  JeongseongOfficialPeriod,
  JeongseongPeriodResponse,
  OfficialJeongseongPublic,
} from "@/features/hoondok/jeongseong-api";
import { onboardingHref } from "@/features/identity/gate";
import type { HoondokUser } from "@/features/identity/types";

// API 모듈을 mock 하지 않고 fetch 만 바꿔 끼운다 — 경로·본문·CSRF 헤더까지 실제 경로로 검증한다.
const fetchMock = vi.fn<typeof fetch>();
const routes = new Map<string, Array<() => Response>>();

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}
/** 응답이 여러 개면 호출 순서대로, 하나면 계속 같은 값. 먼저 등록한 경로가 먼저 맞는다(접두가 겹치면 긴 경로를 먼저). */
function on(method: string, path: string, ...makers: Array<() => Response>) {
  routes.set(`${method} ${path}`, makers);
}
function calls(method: string, path: string) {
  return fetchMock.mock.calls.filter(([input, init]) => {
    const url = String(input instanceof Request ? input.url : input);
    return (init?.method ?? "GET").toUpperCase() === method && url.endsWith(path);
  });
}

const USER: HoondokUser = { id: "u1", email: "a@b.c", display_name: "효진" };

const PUBLIC: OfficialJeongseongPublic = {
  id: "o1",
  name: "협회 40일 특별정성",
  intro: "새해를 맞는 마음으로 날마다 말씀 앞에 앉아요",
  started_on: "2026-12-06",
  duration_days: 40,
  end_on: "2027-01-14",
  notice_url: null,
  state: "ongoing",
  today_day: 12,
  participants: 1284,
};

const JOINED: JeongseongOfficialPeriod = {
  id: "p-official",
  official_id: "o1",
  name: "협회 40일 특별정성",
  intro: "새해를 맞는 마음으로 날마다 말씀 앞에 앉아요",
  notice_url: null,
  started_on: "2026-12-06",
  duration_days: 40,
  joined_on: "2026-12-17",
  status: "active",
  today_day: 12,
  progress: { end_on: "2027-01-14", done_days: 1, missed_days: 0, remaining_days: 28, percent: 3, state: "active" },
};

const PERSONAL: JeongseongPeriodResponse = {
  id: "p1",
  topic: "가족을 위해",
  resolution: null,
  duration_days: 21,
  started_on: "2026-12-13",
  reminder_time: "05:30:00",
  status: "active",
  progress: { end_on: "2027-01-02", done_days: 3, missed_days: 0, remaining_days: 16, percent: 14, state: "active" },
};

function wrap(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
function loggedIn() {
  on("GET", "/hoondok/auth/me", () => json({ user: USER }));
}
function loggedOut() {
  on("GET", "/hoondok/auth/me", () => json({ message: "로그인이 필요합니다" }, 401));
}
/** 내 정성(API-HD-009) — 마친 목록은 접두가 같아 먼저 등록한다 */
function mine(...currents: unknown[]) {
  on("GET", "/hoondok/me/jeongseong/closings", () => json({ items: [] }));
  on("GET", "/hoondok/me/jeongseong", ...currents.map((c) => () => json(c)));
}
function publicOfficial(official: OfficialJeongseongPublic | null) {
  on("GET", "/hoondok/official-jeongseong", () => json({ official }));
}

beforeEach(() => {
  routes.clear();
  vi.clearAllMocks();
  fetchMock.mockImplementation(async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    const method = (init?.method ?? "GET").toUpperCase();
    for (const [key, makers] of routes) {
      const [routeMethod, routePath] = key.split(" ");
      if (routeMethod !== method || !url.includes(routePath)) continue;
      const maker = makers.length > 1 ? makers.shift() : makers[0];
      if (maker) return maker();
    }
    return json({ message: `핸들러 없음: ${method} ${url}` }, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("공식 정성 홈 한 줄 (시안 12)", () => {
  it("진행 중이고 아직 함께하지 않으면 한 줄과 함께하기 — 누르면 POST 본문·CSRF 헤더, 함께한 뒤 줄이 사라진다", async () => {
    loggedIn();
    mine({ period: null, last_ended: null, official: null }, { period: null, last_ended: null, official: JOINED });
    publicOfficial(PUBLIC);
    on("POST", "/hoondok/me/official-jeongseong", () => json(JOINED, 201));
    render(wrap(<OfficialJeongseongLine />));

    expect(await screen.findByText("협회 40일 특별정성이 진행 중이에요")).toBeInTheDocument();
    expect(screen.getByText("식구 1,284명이 함께해요")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "함께하기" }));

    await waitFor(() => expect(calls("POST", "/hoondok/me/official-jeongseong")).toHaveLength(1));
    const [, init] = calls("POST", "/hoondok/me/official-jeongseong")[0];
    expect(JSON.parse(String(init?.body))).toEqual({ official_id: "o1" });
    expect(new Headers(init?.headers).get("X-Requested-With")).toBe("XMLHttpRequest");
    await waitFor(() => expect(screen.queryByText("협회 40일 특별정성이 진행 중이에요")).toBeNull());
  });

  it("참여 인원이 비공개이면 초대만 보이고 인원은 생략한다", async () => {
    loggedOut();
    publicOfficial({ ...PUBLIC, participants: null });
    render(wrap(<OfficialJeongseongLine />));
    expect(await screen.findByRole("link", { name: "함께하기" })).toBeInTheDocument();
    expect(screen.queryByText(/명이 함께해요/)).toBeNull();
  });

  it("이미 함께하면 줄을 그리지 않는다", async () => {
    loggedIn();
    mine({ period: null, last_ended: null, official: JOINED });
    publicOfficial(PUBLIC);
    const { container } = render(wrap(<OfficialJeongseongLine />));
    await waitFor(() => expect(calls("GET", "/hoondok/me/jeongseong")).toHaveLength(1));
    await waitFor(() => expect(calls("GET", "/hoondok/official-jeongseong")).toHaveLength(1));
    expect(container.querySelector(".oj-line")).toBeNull();
  });

  it("지금 공식 정성이 없으면 줄이 없다", async () => {
    loggedIn();
    mine({ period: null, last_ended: null, official: null });
    publicOfficial(null);
    const { container } = render(wrap(<OfficialJeongseongLine />));
    await waitFor(() => expect(calls("GET", "/hoondok/official-jeongseong")).toHaveLength(1));
    expect(container.querySelector(".oj-line")).toBeNull();
  });

  it("예정이면 시작일을 말하고, 비로그인의 함께하기는 로그인으로 간다", async () => {
    loggedOut();
    publicOfficial({ ...PUBLIC, state: "upcoming", today_day: null, started_on: "2026-12-25" });
    render(wrap(<OfficialJeongseongLine />));
    expect(await screen.findByText("협회 40일 특별정성이 12월 25일부터 시작해요")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "함께하기" })).toHaveAttribute("href", onboardingHref("/"));
  });

  it("409 면 함께할 수 없다고 말하고, 401 이면 로그인으로 보낸다", async () => {
    loggedIn();
    mine({ period: null, last_ended: null, official: null });
    publicOfficial(PUBLIC);
    on(
      "POST",
      "/hoondok/me/official-jeongseong",
      () => json({ message: "지금 함께할 수 있는 공식 정성이 아니에요" }, 409),
      () => json({ message: "로그인이 필요합니다" }, 401),
    );
    render(wrap(<OfficialJeongseongLine />));
    fireEvent.click(await screen.findByRole("button", { name: "함께하기" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("지금 함께할 수 있는 정성이 아니에요");

    fireEvent.click(screen.getByRole("button", { name: "함께하기" }));
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith(onboardingHref("/")));
  });
});

describe("공식 정성 하늘 칩 — 공식 정성이 먼저", () => {
  it("함께하면 칩은 '협회 40일 특별정성 12일째', 누르면 공식 정성(소개·식구 수)과 내 정성이 함께 보인다", async () => {
    loggedIn();
    mine({ period: PERSONAL, last_ended: null, official: JOINED });
    publicOfficial(PUBLIC);
    render(wrap(<ThemeJeongseongChip />));

    const chip = await screen.findByRole("button", { name: "협회 40일 특별정성 12일째" });
    expect(chip).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("link", { name: /^정성 \d+일째/ })).toBeNull();
    fireEvent.click(chip);

    expect(chip).toHaveAttribute("aria-expanded", "true");
    const pop = screen.getByRole("dialog", { name: "협회 40일 특별정성" });
    expect(pop).toHaveTextContent("12일째 · 12월 6일 ~ 1월 14일");
    expect(screen.getByText("협회 40일 특별정성")).toHaveFocus();
    expect(screen.getByText(PUBLIC.intro)).toBeInTheDocument();
    expect(await screen.findByText("식구 1,284명이 함께해요")).toBeInTheDocument();
    const personal = screen.getByRole("link", { name: /내 정성/ });
    expect(personal).toHaveAttribute("href", "/jeongseong");
    expect(personal).toHaveTextContent("가정을 위해5일째 · 21일 정성");
  });

  it("작은 창은 Esc 나 바깥(배경)을 누르면 닫히고, 초점은 칩으로 돌아간다", async () => {
    loggedIn();
    mine({ period: PERSONAL, last_ended: null, official: JOINED });
    publicOfficial(PUBLIC);
    render(wrap(<ThemeJeongseongChip />));

    const chip = await screen.findByRole("button", { name: "협회 40일 특별정성 12일째" });
    fireEvent.click(chip);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(chip).toHaveAttribute("aria-expanded", "false");
    expect(chip).toHaveFocus();

    fireEvent.click(chip);
    // 창 안을 누르면 그대로, 배경(dialog 자신)을 누르면 닫힌다
    fireEvent.click(screen.getByText(PUBLIC.intro));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("dialog"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(chip).toHaveFocus();
  });

  it("식구 수가 없으면(10명 미만) 숫자를 말하지 않고, 그만하기는 확인 뒤 DELETE 한다", async () => {
    loggedIn();
    mine({ period: null, last_ended: null, official: JOINED });
    publicOfficial({ ...PUBLIC, participants: null });
    on("DELETE", "/hoondok/me/official-jeongseong", () => new Response(null, { status: 204 }));
    render(wrap(<ThemeJeongseongChip />));

    fireEvent.click(await screen.findByRole("button", { name: "협회 40일 특별정성 12일째" }));
    await waitFor(() => expect(calls("GET", "/hoondok/official-jeongseong")).toHaveLength(1));
    expect(screen.queryByText(/명이 함께해요/)).toBeNull();
    expect(screen.queryByRole("link", { name: /내 정성/ })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "공식 정성 그만하기" }));
    expect(calls("DELETE", "/hoondok/me/official-jeongseong")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "그만하기" }));
    await waitFor(() => expect(calls("DELETE", "/hoondok/me/official-jeongseong")).toHaveLength(1));
    const [, init] = calls("DELETE", "/hoondok/me/official-jeongseong")[0];
    expect(new Headers(init?.headers).get("X-Requested-With")).toBe("XMLHttpRequest");
  });

  it("officialChipText — 예정은 시작일, 끝났거나 없으면 null(내 정성 칩으로 돌아간다)", () => {
    const upcoming = {
      ...JOINED,
      today_day: null,
      started_on: "2026-12-25",
      progress: { ...JOINED.progress, state: "upcoming" as const },
    };
    expect(officialChipText(upcoming)).toBe("협회 40일 특별정성 · 12월 25일부터");
    expect(
      officialChipText({ ...JOINED, today_day: null, progress: { ...JOINED.progress, state: "completed" as const } }),
    ).toBeNull();
    expect(officialChipText(null)).toBeNull();
  });
});

/** 홈 이번 주 말씀 카드 판(ThemeBookmarkHome)이 마지막 날 줄을 띄우는 값 — 공식 정성 마치기 화면 주소 또는 "none" */
function OfficialToCloseProbe() {
  const { state, officialToClose } = useThemeJeongseong();
  if (state === null) return null;
  return <p data-testid="to-close">{officialToClose ? OFFICIAL_CLOSE_HREF : "none"}</p>;
}

describe("공식 정성 마지막 날 홈 줄 (마친 날 감사 계기)", () => {
  const LAST_DAY: JeongseongOfficialPeriod = {
    ...JOINED,
    today_day: 40,
    progress: { ...JOINED.progress, remaining_days: 0 },
  };

  it("마지막 날이고 아직 마치지 않았으면 공식 정성 마치기 화면으로 간다", async () => {
    loggedIn();
    mine({ period: null, last_ended: null, official: LAST_DAY });
    render(wrap(<OfficialToCloseProbe />));
    expect(await screen.findByTestId("to-close")).toHaveTextContent("/jeongseong/close?official=1");
  });

  it("이미 마쳤으면(마친 목록에 참여 행) 줄이 없다 — 한 번만", async () => {
    loggedIn();
    mine({ period: null, last_ended: null, official: LAST_DAY });
    on("GET", "/hoondok/me/jeongseong/closings", () =>
      json({
        items: [
          {
            period_id: LAST_DAY.id,
            topic: LAST_DAY.name,
            duration_days: 40,
            started_on: LAST_DAY.started_on,
            closed_on: LAST_DAY.progress.end_on,
            note: "",
          },
        ],
      }),
    );
    render(wrap(<OfficialToCloseProbe />));
    expect(await screen.findByTestId("to-close")).toHaveTextContent("none");
  });

  it("마지막 날이 아니면 줄이 없다", async () => {
    loggedIn();
    mine({ period: null, last_ended: null, official: JOINED });
    render(wrap(<OfficialToCloseProbe />));
    expect(await screen.findByTestId("to-close")).toHaveTextContent("none");
  });

  // 홈 판을 실제로 그려 줄의 주소를 본다 — 카드 목록·주 책갈피 조회는 404 라 오늘의 카드 한 줄로 이어 간다
  const HOME_CARD = {
    id: "c-today",
    text: "사랑은 주고 잊어버리는 것입니다.",
    volume: "천성경 제1편",
    chunk_id: "chunk-1",
    chunk_index: 1,
    work_title: "천성경",
    source_label: "천성경 제1편 1장 1",
    topic: "사랑",
    can_read_full_text: true,
  };
  const PERSONAL_LAST_DAY: JeongseongPeriodResponse = {
    ...PERSONAL,
    progress: { ...PERSONAL.progress, remaining_days: 0 },
  };
  // 접두가 겹쳐 긴 경로(today)를 먼저 건다
  function cards() {
    on("GET", "/hoondok/me/cards", () => json({ items: [] }));
    on("GET", "/hoondok/cards/today", () => json({ card: HOME_CARD }));
    on("GET", "/hoondok/cards", () => json({ items: [HOME_CARD] }));
  }
  async function closeLink() {
    await screen.findByRole("link", { name: /이번 주 말씀 카드/ });
    return screen.queryByRole("link", { name: /정성 마치기/ });
  }

  it("홈 판: 공식 정성만 마지막 날이면 마치기 줄이 공식 정성 마치기 화면으로 간다", async () => {
    loggedIn();
    mine({ period: PERSONAL, last_ended: null, official: LAST_DAY });
    cards();
    render(wrap(<ThemeBookmarkHome todayCard={HOME_CARD} serverSlot="day" />));
    expect(await closeLink()).toHaveAttribute("href", OFFICIAL_CLOSE_HREF);
  });

  it("홈 판: 내 정성도 오늘 끝나면 내 정성 마치기가 먼저다", async () => {
    loggedIn();
    mine({ period: PERSONAL_LAST_DAY, last_ended: null, official: LAST_DAY });
    cards();
    render(wrap(<ThemeBookmarkHome todayCard={HOME_CARD} serverSlot="day" />));
    expect(await closeLink()).toHaveAttribute("href", CLOSE_HREF);
  });

  it("홈 판: 마지막 날이 아니면 마치기 줄이 없다", async () => {
    loggedIn();
    mine({ period: PERSONAL, last_ended: null, official: JOINED });
    cards();
    render(wrap(<ThemeBookmarkHome todayCard={HOME_CARD} serverSlot="day" />));
    expect(await closeLink()).toBeNull();
  });
});
