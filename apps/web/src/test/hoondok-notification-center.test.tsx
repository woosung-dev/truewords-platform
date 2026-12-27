import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ApiError } from "@truewords/api-client-ts";
import type { ReactNode } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// 알림센터 — 알림 | 공지 두 탭. 보낸 알림 기록 API 는 아직 없어 알림 탭은 정직한 빈 상태·켜는 길만 보이고,
// 공지 탭은 게시판(API-HD-078)이다. 가짜 목록·안 읽은 수를 그리지 않는 것과, 빈 상태에서 바로 알림을 켤 수 있는 것을 지킨다.
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => "/notifications",
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
vi.mock("@/features/identity/api", () => ({
  identityAPI: { signup: vi.fn(), login: vi.fn(), logout: vi.fn(), me: vi.fn() },
}));
vi.mock("@/features/hoondok/notices/api", () => ({ noticesAPI: { list: vi.fn() } }));
vi.mock("@/features/hoondok/notifications/api", () => ({
  notificationsAPI: { config: vi.fn(), prefs: vi.fn(), savePrefs: vi.fn(), subscribe: vi.fn(), unsubscribe: vi.fn() },
}));

import { type NoticeListResponse, type NoticeSummary, noticesAPI } from "@/features/hoondok/notices/api";
import { notificationsAPI } from "@/features/hoondok/notifications/api";
import { NotificationCenter } from "@/features/hoondok/notifications/components/notification-center";
import type { NotificationPrefs } from "@/features/hoondok/notifications/types";
import { identityAPI } from "@/features/identity/api";
import { currentUserQueryOptions } from "@/features/identity/use-current-user";

const USER = { id: "u1", email: "a@b.c", display_name: "효진" };
const VAPID_KEY = "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U";
const DESKTOP_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/128.0 Safari/537.36";
let serverPrefs: NotificationPrefs;

function stubNavigator(props: Record<string, unknown>) {
  for (const [key, value] of Object.entries(props))
    Object.defineProperty(navigator, key, { value, configurable: true });
  return () => {
    for (const key of Object.keys(props)) Reflect.deleteProperty(navigator, key);
  };
}

function wrap(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

let restoreNavigator = () => {};

const EVENT = { id: "c-event", name: "행사" };
const GUIDE = { id: "c-guide", name: "안내" };

function notice(n: number, extra: Partial<NoticeSummary> = {}): NoticeSummary {
  return {
    id: `n${n}`,
    title: `공지 ${n}`,
    category: null,
    pinned: false,
    published_at: `2026-12-${String(10 + n).padStart(2, "0")}T00:00:00Z`,
    excerpt: `요약 ${n}`,
    ...extra,
  };
}

function listOf(items: NoticeSummary[], extra: Partial<NoticeListResponse> = {}): NoticeListResponse {
  return { items, total: items.length, page: 1, page_size: 20, categories: [EVENT, GUIDE], ...extra };
}

beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState(null, "", "/notifications");
  vi.mocked(noticesAPI.list).mockResolvedValue(listOf([], { categories: [] }));
  serverPrefs = { read_enabled: false, read_time: "06:00", subscription_count: 0 };
  vi.mocked(identityAPI.me).mockResolvedValue({ user: USER });
  vi.mocked(notificationsAPI.config).mockResolvedValue({ enabled: true, public_key: VAPID_KEY });
  vi.mocked(notificationsAPI.prefs).mockImplementation(async () => serverPrefs);
  vi.stubGlobal("PushManager", class {});
  vi.stubGlobal("Notification", {
    permission: "default",
    requestPermission: vi.fn(async () => "denied" as NotificationPermission),
  });
  restoreNavigator = stubNavigator({
    userAgent: DESKTOP_UA,
    maxTouchPoints: 0,
    serviceWorker: { ready: Promise.resolve({ pushManager: { getSubscription: vi.fn(async () => null) } }) },
  });
});
afterEach(() => {
  restoreNavigator();
  vi.unstubAllGlobals();
});

// 실제 Next 라우터처럼 URL 변경을 반영하되 같은 컴포넌트 인스턴스를 유지한다.
function renderCenter() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const center = () => (
    <QueryClientProvider client={client}>
      <NotificationCenter />
    </QueryClientProvider>
  );
  const { rerender } = render(center());
  return () => rerender(center());
}

describe("알림센터", () => {
  it.each([
    [401, "로그인하고 알림 설정하기"],
    [503, "계정 다시 확인"],
  ] as const)("상단에서 계정 조회(%i)가 먼저 끝나도 서버 화면을 다시 만들지 않는다", async (status, label) => {
    const container = document.createElement("div");
    container.innerHTML = renderToString(wrap(<NotificationCenter />));
    // 상단이 계정을 조회한 다음 알림 탭의 Suspense 경계가 뒤늦게 연결되는 순서를 재현한다.
    const client = new QueryClient();
    vi.mocked(identityAPI.me).mockRejectedValueOnce(new ApiError(status, { message: "계정 확인" }));
    await client.prefetchQuery(currentUserQueryOptions);
    const onRecoverableError = vi.fn();
    const root = await act(async () =>
      hydrateRoot(
        container,
        <QueryClientProvider client={client}>
          <NotificationCenter />
        </QueryClientProvider>,
        { onRecoverableError },
      ),
    );
    try {
      expect(container).toHaveTextContent(label);
      expect(onRecoverableError).not.toHaveBeenCalled();
      expect(identityAPI.me).toHaveBeenCalledTimes(1);
    } finally {
      act(() => root.unmount());
      client.clear();
    }
  });

  it("전체 메뉴 바로가기로 같은 화면의 탭 주소만 바뀌어도 선택과 내용이 같이 바뀐다", async () => {
    const refresh = renderCenter();
    window.history.replaceState(null, "", "/notifications?tab=notices");
    refresh();
    expect(screen.getByRole("tab", { name: "공지" })).toHaveAttribute("aria-selected", "true");
    expect(await screen.findByRole("heading", { name: "아직 공지가 없어요" })).toBeInTheDocument();
    window.history.replaceState(null, "", "/notifications");
    refresh();
    expect(screen.getByRole("tab", { name: "알림" })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByRole("heading", { name: "아직 공지가 없어요" })).toBeNull();
  });

  it("탭 2개(알림·공지)를 두고 화살표 키로 옮기면 주소도 공지 탭으로 바뀐다 — 공지가 없으면 빈 상태", async () => {
    const refresh = renderCenter();
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["알림", "공지"]);
    const alerts = screen.getByRole("tab", { name: "알림" });
    expect(alerts).toHaveAttribute("aria-selected", "true");
    // 설정은 상태 줄의 "변경" 하나로 간다(v2) — 따로 떠 있는 "알림 설정" 알약은 없다
    expect(screen.queryByRole("link", { name: "알림 설정" })).toBeNull();

    fireEvent.keyDown(alerts, { key: "ArrowRight" });
    refresh();
    expect(screen.getByRole("tab", { name: "공지" })).toHaveAttribute("aria-selected", "true");
    expect(await screen.findByRole("heading", { name: "아직 공지가 없어요" })).toBeInTheDocument();
    expect(window.location.search).toBe("?tab=notices");
    // 분류가 하나도 없으면 칩 줄을 그리지 않는다
    expect(screen.queryByRole("group", { name: "공지 분류" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "함께해요" })).toBeNull();

    fireEvent.click(screen.getByRole("tab", { name: "알림" }));
    expect(window.location.search).toBe("");
  });

  it("주소가 ?tab=notices 면 공지 탭으로 열리고, 고정 글 먼저 게시판 줄(분류·날짜·제목·요약)을 보인다", async () => {
    window.history.replaceState(null, "", "/notifications?tab=notices");
    vi.mocked(noticesAPI.list).mockResolvedValue(
      listOf([notice(3, { pinned: true, category: GUIDE }), notice(5, { category: EVENT }), notice(1)]),
    );
    render(wrap(<NotificationCenter />));
    expect(screen.getByRole("tab", { name: "공지" })).toHaveAttribute("aria-selected", "true");
    const rows = await screen.findAllByRole("link", { name: /공지 \d/ });
    expect(rows.map((r) => r.getAttribute("href"))).toEqual(["/notices/n3", "/notices/n5", "/notices/n1"]);
    expect(rows[0]).toHaveTextContent("고정");
    expect(rows[0]).toHaveTextContent("안내");
    expect(rows[0]).toHaveTextContent("2026.12.13");
    expect(rows[0]).toHaveTextContent("요약 3");
    expect(rows[1]).not.toHaveTextContent("고정");
    expect(noticesAPI.list).toHaveBeenCalledWith(null, 1);
  });

  it("분류 칩: 기본은 전체, 고르면 그 분류만 다시 불러오고 주소에 남긴다", async () => {
    window.history.replaceState(null, "", "/notifications?tab=notices");
    vi.mocked(noticesAPI.list).mockImplementation(async (category) =>
      category === EVENT.id
        ? listOf([notice(5, { category: EVENT })])
        : listOf([notice(1, { category: GUIDE }), notice(5, { category: EVENT })]),
    );
    const refresh = renderCenter();
    const chips = await screen.findByRole("group", { name: "공지 분류" });
    expect(
      within(chips)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["전체", "행사", "안내"]);
    expect(within(chips).getByRole("button", { name: "전체" })).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(within(chips).getByRole("button", { name: "행사" }));
    refresh();
    await waitFor(() => expect(noticesAPI.list).toHaveBeenLastCalledWith(EVENT.id, 1));
    expect(await screen.findByRole("button", { name: "행사" })).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(screen.queryByRole("link", { name: /공지 1/ })).toBeNull());
    expect(window.location.search).toBe(`?tab=notices&category=${EVENT.id}`);
  });

  it("글이 더 있으면 더 보기로 다음 쪽을 이어 붙인다", async () => {
    window.history.replaceState(null, "", "/notifications?tab=notices");
    vi.mocked(noticesAPI.list).mockImplementation(async (_category, page) =>
      page === 1
        ? listOf([notice(2)], { total: 2, page_size: 1 })
        : listOf([notice(1)], { total: 2, page: 2, page_size: 1 }),
    );
    render(wrap(<NotificationCenter />));
    fireEvent.click(await screen.findByRole("button", { name: "더 보기" }));
    expect(await screen.findByRole("link", { name: /공지 1/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /공지 2/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "더 보기" })).toBeNull();
  });

  it("공지를 못 불러오면 다시 시도를 보인다", async () => {
    window.history.replaceState(null, "", "/notifications?tab=notices");
    vi.mocked(noticesAPI.list).mockRejectedValueOnce(new ApiError(500, { message: "x" }));
    render(wrap(<NotificationCenter />));
    expect(await screen.findByText("공지를 불러오지 못했어요.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(await screen.findByRole("heading", { name: "아직 공지가 없어요" })).toBeInTheDocument();
  });

  it("알림을 끈 로그인 사용자: 빈 상태에서 바로 켜기 — 권한 요청은 클릭 안에서 시작한다", async () => {
    render(wrap(<NotificationCenter />));
    const enable = await screen.findByRole("button", { name: "훈독하기 알림 켜기" });
    expect(screen.getByRole("heading", { name: "켜 두면 아침마다 알려드려요" })).toBeInTheDocument();

    fireEvent.click(enable);
    expect(Notification.requestPermission).toHaveBeenCalledOnce();
  });

  it("알림 설정을 못 읽으면 뼈대 대신 오류와 다시 시도를 보이고, 다시 읽으면 상태 줄로 바뀐다", async () => {
    vi.mocked(notificationsAPI.prefs).mockRejectedValueOnce(new ApiError(500, { message: "x" }));
    render(wrap(<NotificationCenter />));
    expect(await screen.findByRole("alert")).toHaveTextContent("알림 설정을 불러오지 못했어요");
    expect(screen.queryByRole("status", { name: "불러오는 중" })).toBeNull();
    expect(screen.queryByRole("button", { name: "훈독하기 알림 켜기" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(await screen.findByRole("button", { name: "훈독하기 알림 켜기" })).toBeInTheDocument();
    expect(screen.getByText("꺼져 있어요").parentElement).toHaveTextContent("훈독하기 알림이 꺼져 있어요");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("알림을 켠 사용자는 다음 알림 시각을 보고, 가짜 목록·안 읽은 수는 없다", async () => {
    serverPrefs = { read_enabled: true, read_time: "06:30", subscription_count: 1 };
    render(wrap(<NotificationCenter />));
    expect(
      await screen.findByText(
        (_, el) => el?.className === "nc-line__t" && /오전 6:30.*에 알려드려요/.test(el.textContent ?? ""),
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "변경" })).toHaveAttribute("href", "/settings");
    expect(screen.queryByRole("button", { name: "훈독하기 알림 켜기" })).toBeNull();
    expect(screen.queryByText(/준비 중/)).toBeNull();
  });

  it("로그인 전에는 로그인 링크(돌아올 곳 /notifications)를 두고 알림 설정을 부르지 않는다", async () => {
    vi.mocked(identityAPI.me).mockRejectedValue(new ApiError(401, { message: "로그인이 필요합니다" }));
    render(wrap(<NotificationCenter />));
    expect(await screen.findByRole("link", { name: "로그인하고 알림 설정하기" })).toHaveAttribute(
      "href",
      "/onboarding?returnTo=%2Fnotifications",
    );
    await waitFor(() => expect(notificationsAPI.prefs).not.toHaveBeenCalled());
  });
});
