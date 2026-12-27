import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ApiError } from "@truewords/api-client-ts";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockReplace = vi.fn();
const mockPush = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace, prefetch: vi.fn() }),
  usePathname: () => "/settings",
}));
vi.mock("@/features/identity/api", () => ({
  identityAPI: { signup: vi.fn(), login: vi.fn(), logout: vi.fn(), me: vi.fn(), updateProfile: vi.fn() },
}));
// 이 파일은 알림이 "준비 중" 인 화면만 본다 — 서버 설정 없음을 고정한다.
// 켤 수 있을 때의 흐름은 hoondok-push-settings.test.tsx 가 갖는다 (PLAN-HD-006).
vi.mock("@/features/hoondok/notifications/api", () => ({
  notificationsAPI: {
    config: vi.fn(async () => ({ enabled: false, public_key: null })),
    prefs: vi.fn(),
    savePrefs: vi.fn(),
    subscribe: vi.fn(),
    unsubscribe: vi.fn(),
  },
}));

vi.mock("@/features/hoondok/missions-api", () => ({
  missionsAPI: { complete: vi.fn(), summary: vi.fn() },
}));

import { INSTALL_CARD_TITLE } from "@/features/hoondok/install/components/install-card";
import { missionsAPI } from "@/features/hoondok/missions-api";
import { SettingsScreen } from "@/features/hoondok/settings/components/settings-screen";
import { identityAPI } from "@/features/identity/api";

const USER = { id: "u1", email: "a@b.c", display_name: "효진" };
const SUMMARY = {
  today: { read: true, pray: false, study: false },
  streak_days: 3,
  best_streak_days: 12,
  total_days: 47,
  week: [],
};
const DESKTOP_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36";

/** jsdom 의 navigator 속성은 프로토타입 getter 라 own property 로 덮고 끝나면 지운다 (hoondok-install.test 방식). */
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

function loggedOut() {
  vi.mocked(identityAPI.me).mockRejectedValue(new ApiError(401, { message: "로그인이 필요합니다" }));
}
function loggedIn() {
  vi.mocked(identityAPI.me).mockResolvedValue({ user: USER });
  vi.mocked(missionsAPI.summary).mockResolvedValue(SUMMARY);
}

let restoreNavigator = () => {};

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  restoreNavigator = stubNavigator({ userAgent: DESKTOP_UA, maxTouchPoints: 0 });
  loggedOut();
});
afterEach(() => {
  restoreNavigator();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("SCR-PWA-015 알림 (서버 설정 없음 = 준비 중)", () => {
  it("비로그인 상태에서 알림을 지원하지 않으면 실제로 설정한 적 없는 시간이나 스위치를 표시하지 않는다", async () => {
    render(wrap(<SettingsScreen />));
    await screen.findByText("준비 중");
    expect(screen.queryByRole("button", { name: "훈독하기 알림" })).toBeNull();
    expect(screen.queryByText("오전 6:00")).toBeNull();
  });

  it("로그인 후에는 준비 중인 알림과 시간 선택이 비활성이다", async () => {
    loggedIn();
    render(wrap(<SettingsScreen />));
    // 알림 줄은 훈독하기 하나뿐 — 그 행은 서버 설정을 받은 뒤에 "준비 중" 으로 확정된다
    await waitFor(() => expect(screen.getAllByText("준비 중")).toHaveLength(1));

    const toggle = screen.getByRole("button", { name: "훈독하기 알림" });
    expect(toggle).toBeDisabled();
    expect(toggle).toHaveAttribute("aria-disabled", "true");
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    // 눌러도 상태가 바뀌지 않는다 (네이티브 disabled — 핸들러 자체가 없다)
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    // 켤 수 없으면 추천 칸 대신 꺼진 시간 행 하나다
    expect(screen.getByText("오전 6:00").closest("button")).toBeDisabled();
    expect(screen.queryAllByRole("radio")).toHaveLength(0);
    await waitFor(() => expect(identityAPI.me).toHaveBeenCalled());
  });

  it("알림은 훈독하기 하나만 둔다 — 그 밖의 알림·조용한 시간·알림함 줄이 없다", async () => {
    render(wrap(<SettingsScreen />));
    await waitFor(() => expect(identityAPI.me).toHaveBeenCalled());

    expect(screen.queryByText("그 밖의 알림")).toBeNull();
    expect(screen.queryByText("기도하기 · 가정예배 · 공지")).toBeNull();
    expect(screen.queryByText("조용한 시간")).toBeNull();
    for (const label of ["기도하기 알림", "가정예배 알림", "공지 알림"]) {
      expect(screen.queryByRole("button", { name: label })).toBeNull();
    }
    // 종류 수를 세지 않는다 · '아침' 에 묶지 않는다
    expect(screen.queryByText("4종")).toBeNull();
    expect(screen.queryByText(/아침 훈독/)).toBeNull();
    // 공지 설명(소속 교회)을 받지 않는다 (DEC-PWA-023)
    expect(screen.queryByText(/교회/)).toBeNull();

    // 알림함은 싣지 않는다 (PLAN-HD-002 W1-S)
    expect(screen.queryByText("알림함")).toBeNull();
  });
});

describe("SCR-PWA-015 안내", () => {
  it("로그인 여부와 무관하게 개인정보 처리방침으로 가는 행이 있다", async () => {
    render(wrap(<SettingsScreen />));
    expect(await screen.findByRole("link", { name: /개인정보 처리방침/ })).toHaveAttribute("href", "/privacy");
  });

  it("훈독 사용법 한 장(SCR-PWA-040)으로 가는 행이 있다", async () => {
    render(wrap(<SettingsScreen />));
    expect(await screen.findByRole("link", { name: /훈독 사용법/ })).toHaveAttribute("href", "/settings/guide");
  });
});

describe("SCR-PWA-015 설치 안내 (상시 노출)", () => {
  it("자격·30일 숨김과 무관하게 일반 안내를 렌더하고 '나중에' 는 두지 않는다", async () => {
    // 홈 조건(자격 없음 + 숨김 기한 안)에서도 설정에서는 보인다
    localStorage.setItem("hoondok:install:hidden-until", new Date(Date.now() + 86_400_000).toISOString());
    render(wrap(<SettingsScreen />));

    fireEvent.click(await screen.findByRole("button", { name: "홈 화면에 추가" }));
    expect(screen.getByRole("dialog", { name: "홈 화면에 추가" })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: INSTALL_CARD_TITLE })).toBeInTheDocument();
    // 테스트 환경 UA 는 데스크톱 Chromium 이라 데스크톱 설치 메뉴 안내가 나온다
    expect(screen.getByText(/'페이지를 앱으로 설치'/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "나중에" })).toBeNull();
    expect(screen.queryByText("이미 홈 화면에서 열었어요")).toBeNull();
  });

  it("standalone 이면 카드 대신 한 줄 안내", async () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({ matches: true })),
    );
    render(wrap(<SettingsScreen />));

    expect(await screen.findByText("이미 홈 화면에서 열었어요")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: INSTALL_CARD_TITLE })).toBeNull();
  });

  it("iPhone 카카오톡 인앱이면 설치 단계(공유 버튼) 대신 기본 브라우저 안내 한 줄 — standalone 문구보다 먼저", async () => {
    restoreNavigator();
    restoreNavigator = stubNavigator({
      userAgent:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 KAKAOTALK 10.8.5",
      maxTouchPoints: 5,
    });
    // standalone 으로 보이는 환경이어도 인앱 분기가 먼저다
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({ matches: true })),
    );
    render(wrap(<SettingsScreen />));

    expect(await screen.findByText("기본 브라우저에서 열면 홈 화면에 추가할 수 있어요")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: INSTALL_CARD_TITLE })).toBeNull();
    expect(screen.queryByText(/공유 버튼/)).toBeNull();
    expect(screen.queryByText("이미 홈 화면에서 열었어요")).toBeNull();
  });
});

describe("SCR-PWA-015 요즘 마음 (DEC-PWA-035 D11)", () => {
  it("말씀 카드 빌드에서 요즘 마음 묶음을 두고, 고른 마음을 저장하면 줄에 보인다 — 비로그인은 이 기기에 둔다", async () => {
    vi.stubEnv("NEXT_PUBLIC_HOONDOK_CARDS", "1");
    try {
      render(wrap(<SettingsScreen />));
      const section = within(await screen.findByRole("region", { name: "나에게 맞추기" }));
      expect(section.getByText("아직 고르지 않았어요")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "요즘 마음 고르기" }));
      expect(screen.getByRole("dialog", { name: "요즘 마음" })).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "감사해요" }));
      fireEvent.click(screen.getByRole("button", { name: "저장" }));
      expect(await screen.findByText("요즘 마음을 저장했어요")).toBeInTheDocument();
      expect(section.getByText("감사해요")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "요즘 마음 바꾸기" })).toBeInTheDocument();
      expect(JSON.parse(localStorage.getItem("hoondok:personal:answers") ?? "{}").moods).toEqual(["thankful"]);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("말씀 카드 플래그가 꺼지면 요즘 마음 묶음을 두지 않는다", async () => {
    render(wrap(<SettingsScreen />));
    expect(await screen.findByRole("link", { name: /개인정보 처리방침/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /요즘 마음/ })).toBeNull();
    expect(screen.queryByRole("link", { name: /관심사와 읽기/ })).toBeNull();
  });
});

describe("설정 화면 맨 위 카드·계정 로그아웃", () => {
  it("계정 요약과 알림을 먼저 보이고 로그인 수단과 로그아웃은 계정 관리에서 연다", async () => {
    loggedIn();
    render(wrap(<SettingsScreen />));
    expect(await screen.findByText("a@b.c")).toBeInTheDocument();
    // 숫자 요약(누적·연속)은 정원이 갖는다 — 설정은 부르지도 않는다
    expect(screen.queryByText("누적")).toBeNull();
    expect(screen.queryByText(/연속/)).toBeNull();
    expect(missionsAPI.summary).not.toHaveBeenCalled();
    const titles = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(titles[0]).toBe("매일 훈독하기");
    expect(titles.at(-1)).toBe("설치와 안내");
    expect(screen.queryByRole("button", { name: "로그아웃" })).toBeNull();
    const account = screen.getByRole("button", { name: /계정 관리/ });
    expect(account).toHaveTextContent("효진");
    fireEvent.click(account);
    const dialog = within(screen.getByRole("dialog", { name: "계정 관리" }));
    expect(dialog.getByRole("button", { name: "이름 바꾸기" })).toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "로그아웃" })).toBeInTheDocument();
    fireEvent.click(dialog.getByRole("button", { name: "닫기" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  async function editName() {
    loggedIn();
    render(wrap(<SettingsScreen />));
    fireEvent.click(await screen.findByRole("button", { name: /계정 관리/ }));
    fireEvent.click(screen.getByRole("button", { name: "이름 바꾸기" }));
    fireEvent.change(screen.getByLabelText("이름"), { target: { value: "새벽" } });
  }
  const NAME_CONFIRM = { name: "쓰던 이름을 지우고 나갈까요?" };

  it("고친 이름이 있으면 닫기·Esc·뒤로 가기·취소가 모두 묻고, 계속 쓰면 남고, 지우면 저장된 이름으로 돌아간다", async () => {
    await editName();
    const account = screen.getByRole("dialog", { name: "계정 관리" });
    for (const leave of [
      () => fireEvent.click(within(account).getByRole("button", { name: "닫기" })),
      () => fireEvent(account, new Event("cancel", { cancelable: true })),
      () => window.history.back(),
      () => fireEvent.click(within(account).getByRole("button", { name: "취소" })),
    ]) {
      leave();
      expect(await screen.findByRole("dialog", NAME_CONFIRM)).toHaveTextContent(
        "아직 저장하지 않은 이름이 사라져요. 지금 이름은 그대로예요.",
      );
      fireEvent.click(screen.getByRole("button", { name: "계속 쓰기" }));
      expect(screen.queryByRole("dialog", NAME_CONFIRM)).toBeNull();
      expect(screen.getByLabelText("이름")).toHaveValue("새벽");
    }

    // 취소에서 지우면 폼만 접히고 창은 남는다
    fireEvent.click(within(account).getByRole("button", { name: "취소" }));
    fireEvent.click(screen.getByRole("button", { name: "지우고 나가기" }));
    fireEvent.click(await screen.findByRole("button", { name: "이름 바꾸기" }));
    expect(screen.getByLabelText("이름")).toHaveValue("효진");

    // 다시 고치면 다시 묻고, 뒤로 가기에서 지우면 창이 닫힌다
    fireEvent.change(screen.getByLabelText("이름"), { target: { value: "아침" } });
    window.history.back();
    await screen.findByRole("dialog", NAME_CONFIRM);
    fireEvent.click(screen.getByRole("button", { name: "지우고 나가기" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(identityAPI.updateProfile).not.toHaveBeenCalled();
  });

  it("이름을 저장한 뒤에는 묻지 않고 닫히며, 뒤로 가기용으로 넣은 기록이 남지 않는다", async () => {
    vi.mocked(identityAPI.updateProfile).mockResolvedValueOnce({ user: { ...USER, display_name: "새벽" } });
    const before = window.history.state;
    await editName();
    expect(window.history.state).not.toEqual(before);
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    expect(await screen.findByText("이름을 바꿨어요")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "닫기" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(window.history.state).toEqual(before);
  });

  it("이름을 저장하는 중에는 닫기·Esc·뒤로 가기가 묻지도 닫지도 않고, 저장하지 못하면 다시 묻는다", async () => {
    let fail: () => void = () => {};
    vi.mocked(identityAPI.updateProfile).mockReturnValueOnce(
      new Promise((_, reject) => {
        fail = () => reject(new TypeError("fetch failed"));
      }),
    );
    await editName();
    const account = screen.getByRole("dialog", { name: "계정 관리" });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(identityAPI.updateProfile).toHaveBeenCalled());
    fireEvent.click(within(account).getByRole("button", { name: "닫기" }));
    fireEvent(account, new Event("cancel", { cancelable: true }));
    for (let turn = 0; turn < 2; turn += 1) {
      await act(async () => {
        window.history.back();
        await new Promise((resolve) => setTimeout(resolve, 30));
      });
      expect(window.history.state?.hoondokLeaveGuard).toBeDefined();
    }
    expect(screen.getAllByRole("dialog")).toEqual([account]);

    await act(async () => fail());
    expect(await screen.findByRole("alert")).toHaveTextContent("저장하지 못했어요");
    window.history.back();
    expect(await screen.findByRole("dialog", NAME_CONFIRM)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "지우고 나가기" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("구글 계정은 구글 줄이 이메일과 '지금 로그인된 계정' 을 함께 보이고 이메일 줄을 따로 두지 않는다", async () => {
    vi.mocked(identityAPI.me).mockResolvedValue({
      user: { ...USER, login_methods: [{ provider: "google", identity_id: "g1", email: "a@b.c" }] },
    } as never);
    render(wrap(<SettingsScreen />));
    fireEvent.click(await screen.findByRole("button", { name: /계정 관리/ }));
    const account = within(screen.getByRole("dialog", { name: "계정 관리" }));
    expect(account.getByText("a@b.c · 지금 로그인된 계정")).toBeInTheDocument();
    expect(account.queryByText("지금 로그인된 계정")).toBeNull();
    expect(account.getAllByText(/a@b\.c/)).toHaveLength(1);
    expect(account.getByRole("button", { name: "로그아웃" })).toBeInTheDocument();
  });

  it("계정 확인이 실패하면 로그인 유도 대신 다시 확인할 수 있고 안내는 열려 있다", async () => {
    vi.mocked(identityAPI.me).mockRejectedValue(new ApiError(503, { message: "일시 오류" }));
    render(wrap(<SettingsScreen />));
    const retry = await screen.findByRole("button", { name: "계정 다시 확인" });
    expect(screen.queryByRole("link", { name: /로그인/ })).toBeNull();
    expect(screen.getByRole("link", { name: "훈독 사용법" })).toBeInTheDocument();
    loggedIn();
    fireEvent.click(retry);
    expect(await screen.findByRole("button", { name: /계정 관리/ })).toBeInTheDocument();
  });

  it("로그인 전에는 기록 요약을 부르지 않고 로그인 링크(→ 온보딩, 돌아올 곳 /settings)를 둔다", async () => {
    render(wrap(<SettingsScreen />));
    expect(await screen.findByRole("heading", { name: "로그인하면 훈독 기록이 이어져요" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "로그인" })).toHaveAttribute("href", "/onboarding?returnTo=%2Fsettings");
    expect(missionsAPI.summary).not.toHaveBeenCalled();
  });

  async function logoutConfirm() {
    loggedIn();
    render(wrap(<SettingsScreen />));
    expect(await screen.findByText("a@b.c")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /계정 관리/ }));
    fireEvent.click(screen.getByRole("button", { name: "로그아웃" }));
    return screen.getByRole("group", { name: "로그아웃 확인" });
  }

  it("기기에 남을 수 있는 항목과 삭제 결과를 먼저 알리고, 지우기는 선택하지 않은 상태로 시작한다", async () => {
    const card = await logoutConfirm();
    const option = within(card).getByRole("checkbox", { name: "이 기기에 남은 기록도 지우기" });
    expect(option).not.toBeChecked();
    expect(option).toHaveAccessibleDescription(/배경음.*낭독.*훈독.*한 줄.*복구할 수 없어요/);
    expect(card).toHaveTextContent(/계정에 저장된 기록은 그대로 남아요/);
    expect(card).toHaveTextContent(/글꼴.*글자 크기/);
    expect(screen.getByRole("button", { name: "취소" })).toHaveFocus();
    expect(identityAPI.logout).not.toHaveBeenCalled();
  });

  it("지우기를 직접 선택하면 기기 기록은 지우고 원문 읽기 설정은 남긴다", async () => {
    localStorage.setItem("hoondok:bgm", '{"isOn":false}');
    localStorage.setItem("hoondok:outbox:notes:u1", "보내지 못한 한 줄");
    localStorage.setItem("hoondok:reader", '{"size":2}');
    localStorage.setItem("hoondok:device-owner", "u1");
    vi.mocked(identityAPI.logout).mockResolvedValue({});
    await logoutConfirm();

    fireEvent.click(screen.getByRole("checkbox", { name: "이 기기에 남은 기록도 지우기" }));
    fireEvent.click(screen.getByRole("button", { name: "로그아웃" }));

    const title = await screen.findByRole("heading", { name: "로그아웃했어요" });
    expect(title).toHaveFocus();
    expect(identityAPI.logout).toHaveBeenCalledOnce();
    expect(screen.queryByText("a@b.c")).not.toBeInTheDocument();
    expect(localStorage.getItem("hoondok:bgm")).toBeNull();
    expect(localStorage.getItem("hoondok:outbox:notes:u1")).toBeNull();
    expect(localStorage.getItem("hoondok:reader")).toBe('{"size":2}');
    expect(localStorage.getItem("hoondok:device-owner")).toBeNull();
  });

  it("기본 로그아웃은 기기 기록과 주인 표시를 남기고 계정 사본과 탭 임시본은 지운다", async () => {
    localStorage.setItem("hoondok:bgm", '{"isOn":false}');
    localStorage.setItem("hoondok:outbox:notes:u1", "보내지 못한 한 줄");
    localStorage.setItem("hoondok:prefs:u1", "{}");
    sessionStorage.setItem("hoondok:guest:meditate", "임시본");
    localStorage.setItem("hoondok:device-owner", "u1");
    vi.mocked(identityAPI.logout).mockResolvedValue({});
    await logoutConfirm();

    fireEvent.click(screen.getByRole("button", { name: "로그아웃" }));

    await screen.findByRole("heading", { name: "로그아웃했어요" });
    expect(localStorage.getItem("hoondok:bgm")).toBe('{"isOn":false}');
    expect(localStorage.getItem("hoondok:outbox:notes:u1")).toBe("보내지 못한 한 줄");
    expect(localStorage.getItem("hoondok:prefs:u1")).toBeNull();
    expect(sessionStorage.getItem("hoondok:guest:meditate")).toBeNull();
    expect(localStorage.getItem("hoondok:device-owner")).toBe("u1");
  });

  it("로그아웃이 실패하면 확인 카드에 오류를 보이고 로그인 상태와 기기 기록을 그대로 둔다", async () => {
    localStorage.setItem("hoondok:outbox:meditate", "보내지 못한 훈독");
    vi.mocked(identityAPI.logout).mockRejectedValue(new Error("offline"));
    await logoutConfirm();

    fireEvent.click(screen.getByRole("checkbox", { name: "이 기기에 남은 기록도 지우기" }));
    fireEvent.click(screen.getByRole("button", { name: "로그아웃" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("로그아웃하지 못했어요");
    expect(screen.queryByRole("heading", { name: "로그아웃했어요" })).toBeNull();
    expect(screen.getAllByText("효진").length).toBeGreaterThan(0);
    expect(localStorage.getItem("hoondok:outbox:meditate")).toBe("보내지 못한 훈독");
  });

  it("지우기를 골랐다가 취소하면 로그아웃하지 않고 다음 확인 때도 기본값으로 돌아온다", async () => {
    await logoutConfirm();

    fireEvent.click(screen.getByRole("checkbox", { name: "이 기기에 남은 기록도 지우기" }));
    fireEvent.click(screen.getByRole("button", { name: "취소" }));

    expect(screen.queryByRole("group", { name: "로그아웃 확인" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "로그아웃" }));
    expect(screen.getByRole("checkbox", { name: "이 기기에 남은 기록도 지우기" })).not.toBeChecked();
    expect(identityAPI.logout).not.toHaveBeenCalled();
  });
});
