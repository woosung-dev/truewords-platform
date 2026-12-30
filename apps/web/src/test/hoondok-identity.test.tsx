import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ApiError } from "@truewords/api-client-ts";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockReplace = vi.fn();
const mockPush = vi.fn();
let returnToParam: string | null = "/read";
let errorParam: string | null = null;
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace, prefetch: vi.fn() }),
  usePathname: () => "/onboarding",
  useSearchParams: () => ({
    get: (key: string) => (key === "returnTo" ? returnToParam : key === "error" ? errorParam : null),
  }),
}));
vi.mock("@/features/identity/api", () => ({
  identityAPI: { logout: vi.fn(), me: vi.fn(), oauthStart: vi.fn(), unlinkIdentity: vi.fn() },
}));

import OnboardingPage from "@/app/(hoondok)/onboarding/page";
import { externalNavigation, kakaoOpenExternalUrl } from "@/features/hoondok/install/platform";
import { identityAPI } from "@/features/identity/api";
import { onboardingHref, safeReturnTo } from "@/features/identity/gate";
import { isInAppBrowser } from "@/features/identity/oauth";
import { fetchCurrentUser } from "@/features/identity/use-current-user";

const USER = { id: "u1", email: "a@b.c", display_name: "효진" };

function wrap(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  returnToParam = "/read";
  errorParam = null;
  vi.mocked(identityAPI.me).mockRejectedValue(new ApiError(401, { message: "로그인이 필요합니다" }));
});

describe("returnTo 검증 (open redirect 방지)", () => {
  it("같은 origin 의 절대 경로만 허용하고 나머지는 홈으로", () => {
    expect(safeReturnTo("/read")).toBe("/read");
    expect(safeReturnTo("/?x=1")).toBe("/?x=1");
    expect(safeReturnTo("/")).toBe("/");
    // 웹 루트 이전 전 주소는 루트 경로로 바꾼다 (DEC-PWA-026)
    expect(safeReturnTo("/hoondok/read")).toBe("/read");
    expect(safeReturnTo("/hoondok")).toBe("/");
    expect(safeReturnTo("/hoondok?x=1")).toBe("/?x=1");
    expect(safeReturnTo("/hoondok/words/a?chunk=c1")).toBe("/words/a?chunk=c1");
    expect(safeReturnTo("/hoondokx")).toBe("/hoondokx");
    expect(safeReturnTo("/hoondok/onboarding")).toBe("/");
    expect(safeReturnTo("/hoondok//evil.example")).toBe("/");
    expect(safeReturnTo("/hoondok/\\evil.example")).toBe("/");
    for (const bad of [
      "https://evil.example",
      "//evil.example",
      "/\\evil.example",
      "read",
      "javascript:alert(1)",
      "/onboarding",
      "/onboarding?returnTo=%2Fread",
      // 보안 점검 web-safe-return-to-control-char-open-redirect — URL 파서가 탭·줄바꿈을 지우면 `//evil.example`
      "/\t/evil.example",
      "/\n/evil.example",
      "/\r//evil.example",
      "/hoondok/\t/evil.example",
      "/\u007f",
      // 보안 점검 safeReturnTo-dot-segment-open-redirect — 점 구간을 정리하면 `//evil.example`
      "/.//evil.example",
      "/..//evil.example",
      "/a/..//evil.example",
      "/%2e//evil.example",
      "/.\\/evil.example",
      "/hoondok/.//evil.example",
      "",
      null,
    ]) {
      expect(safeReturnTo(bad)).toBe("/");
    }
    expect(onboardingHref("/read")).toBe("/onboarding?returnTo=%2Fread");
  });
});

describe("fetchCurrentUser", () => {
  it("401 은 null, 5xx·네트워크는 error 로 남긴다 (오프라인 ≠ 미인증)", async () => {
    expect(await fetchCurrentUser()).toBeNull();
    vi.mocked(identityAPI.me).mockRejectedValueOnce(new ApiError(503, { message: "down" }));
    await expect(fetchCurrentUser()).rejects.toBeInstanceOf(ApiError);
    vi.mocked(identityAPI.me).mockRejectedValueOnce(new TypeError("fetch failed"));
    await expect(fetchCurrentUser()).rejects.toBeInstanceOf(TypeError);
    vi.mocked(identityAPI.me).mockResolvedValueOnce({ user: USER });
    expect(await fetchCurrentUser()).toEqual(USER);
  });
});

describe("온보딩 (구글·카카오 로그인)", () => {
  const assign = vi.fn();
  const originalLocation = window.location;
  beforeEach(() => {
    assign.mockReset();
    Object.defineProperty(window, "location", {
      value: { ...originalLocation, assign, href: "https://t.example/onboarding" },
      configurable: true,
    });
  });
  afterEach(() => {
    Object.defineProperty(window, "location", { value: originalLocation, configurable: true });
    Reflect.deleteProperty(navigator, "userAgent");
  });

  it("구글 버튼·첫 가입 안내·로그인 없이 돌아가기·저장 항목 안내를 보인다", async () => {
    render(wrap(<OnboardingPage />));
    expect(screen.getByRole("button", { name: "Google로 계속하기" })).toBeInTheDocument();
    expect(screen.getByText("처음이시면 선택한 계정으로 가입해요.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "로그인 없이 돌아가기" })).toHaveAttribute("href", "/");
    expect(screen.queryByText("초대 코드가 있어요")).toBeNull();
    expect(screen.queryByRole("button", { name: "예전에 이메일로 가입했어요" })).toBeNull();
    expect(screen.getByRole("img", { name: "아침 햇살이 드는 창가에 펼쳐진 책과 붉은 책갈피" })).toBeInTheDocument();
    expect(screen.queryByLabelText(/이름/)).toBeNull();
    expect(screen.queryByRole("button", { name: "가입하기" })).toBeNull();
    expect(screen.getByText(/구글·카카오 계정에서는 이름\(카카오는 닉네임\)·이메일·식별번호만/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "개인정보 처리방침" })).toHaveAttribute("href", "/privacy");
    expect(screen.queryByLabelText("비밀번호")).toBeNull();
  });

  it.each([
    ["/settings", "/settings"],
    ["/bookmarks?filter=shared", "/bookmarks?filter=shared"],
    ["/?sheet=jeongseong", "/"],
    ["//elsewhere.example", "/"],
  ])("로그인하지 않고 돌아갈 때 공개 화면만 연다 (%s)", (returnTo, href) => {
    returnToParam = returnTo;
    render(wrap(<OnboardingPage />));
    expect(screen.getByRole("link", { name: "로그인 없이 돌아가기" })).toHaveAttribute("href", href);
  });

  it("구글 버튼은 login 의도·returnTo 로 start 를 부르고 인증 주소로 이동한다", async () => {
    vi.mocked(identityAPI.oauthStart).mockResolvedValueOnce({
      authorization_url: "https://accounts.google.com/o/oauth2/v2/auth?x=1",
    });
    render(wrap(<OnboardingPage />));
    expect(screen.queryByText("초대 코드가 있어요")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Google로 계속하기" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://accounts.google.com/o/oauth2/v2/auth?x=1"));
    expect(identityAPI.oauthStart).toHaveBeenCalledWith("google", { intent: "login", return_to: "/read" });
  });

  it("카카오 버튼은 kakao 로 start 를 부르고, 이동하는 동안 두 버튼을 함께 잠근다", async () => {
    vi.mocked(identityAPI.oauthStart).mockResolvedValueOnce({
      authorization_url: "https://kauth.kakao.com/oauth/authorize?x=1",
    });
    render(wrap(<OnboardingPage />));
    fireEvent.click(screen.getByRole("button", { name: "카카오로 계속하기" }));
    expect(screen.getByRole("button", { name: "카카오로 계속하기" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Google로 계속하기" })).toBeDisabled();
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://kauth.kakao.com/oauth/authorize?x=1"));
    expect(identityAPI.oauthStart).toHaveBeenCalledWith("kakao", { intent: "login", return_to: "/read" });
  });

  it("외부 returnTo 는 홈으로 바꾼다", async () => {
    returnToParam = "https://evil.example/x";
    vi.mocked(identityAPI.oauthStart).mockResolvedValueOnce({ authorization_url: "https://g.example/a" });
    render(wrap(<OnboardingPage />));
    fireEvent.click(screen.getByRole("button", { name: "Google로 계속하기" }));
    await waitFor(() => expect(assign).toHaveBeenCalled());
    expect(identityAPI.oauthStart).toHaveBeenCalledWith("google", { intent: "login", return_to: "/" });
  });

  it("start 실패(제공자 미설정·네트워크)는 안내하고 이동하지 않는다", async () => {
    vi.mocked(identityAPI.oauthStart).mockRejectedValueOnce(
      new ApiError(404, { error_code: "OAUTH_PROVIDER_UNAVAILABLE", message: "x" }),
    );
    render(wrap(<OnboardingPage />));
    fireEvent.click(screen.getByRole("button", { name: "Google로 계속하기" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("지금은 이 방법으로 로그인할 수 없어요");
    expect(assign).not.toHaveBeenCalled();
    vi.mocked(identityAPI.oauthStart).mockRejectedValueOnce(new TypeError("fetch failed"));
    fireEvent.click(screen.getByRole("button", { name: "Google로 계속하기" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("서버에 연결할 수 없어요"));
  });

  it("?error=email_exists 면 안내 문구만 보이고 비밀번호 폼은 없다", () => {
    errorParam = "email_exists";
    render(wrap(<OnboardingPage />));
    expect(screen.getByRole("alert")).toHaveTextContent("이 이메일로 이미 가입한 계정이 있어요");
    expect(screen.queryByRole("form", { name: "이메일 로그인" })).toBeNull();
    expect(screen.queryByLabelText("비밀번호")).toBeNull();
  });

  it("다른 오류 코드는 코드별 문구를, 모르는 코드는 일반 실패 문구를 보인다", () => {
    errorParam = "cancelled";
    const first = render(wrap(<OnboardingPage />));
    expect(screen.getByRole("alert")).toHaveTextContent("취소");
    expect(screen.queryByLabelText("비밀번호")).toBeNull();
    first.unmount();
    errorParam = "weird";
    render(wrap(<OnboardingPage />));
    expect(screen.getByRole("alert")).toHaveTextContent("로그인을 마치지 못했어요");
  });

  it("카카오톡 인앱은 구글 버튼 대신 '기본 브라우저로 열기'와 주소 복사를 보인다", async () => {
    Object.defineProperty(navigator, "userAgent", {
      value: "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/128 Mobile Safari/537.36 KAKAOTALK 10.4.0",
      configurable: true,
    });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    // 넘어간 브라우저에서도 로그인 뒤 돌아갈 곳이 남아야 한다
    window.location.href = "https://t.example/onboarding?returnTo=%2Fmeditate";
    const go = vi.spyOn(externalNavigation, "go").mockImplementation(() => {});
    render(wrap(<OnboardingPage />));
    expect(await screen.findByText("기본 브라우저에서 로그인할 수 있어요")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Google로 계속하기" })).toBeNull();
    // 카드 안에서 바로 넘긴다 — 위쪽 띠의 버튼은 화면을 내리면 보이지 않는다
    fireEvent.click(screen.getByRole("button", { name: "기본 브라우저로 열기" }));
    expect(go).toHaveBeenCalledWith(kakaoOpenExternalUrl("https://t.example/onboarding?returnTo=%2Fmeditate"));
    fireEvent.click(screen.getByRole("button", { name: "주소 복사" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("https://t.example/onboarding?returnTo=%2Fmeditate"));
    expect(await screen.findByText("주소를 복사했어요. 브라우저 주소창에 붙여 넣어 주세요")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "예전에 이메일로 가입했어요" })).toBeNull();
    go.mockRestore();
  });

  it("넘길 스킴이 없는 다른 인앱 브라우저는 안내와 주소 복사만 보인다", async () => {
    Object.defineProperty(navigator, "userAgent", {
      value:
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Instagram 330.0",
      configurable: true,
    });
    render(wrap(<OnboardingPage />));
    expect(await screen.findByText("다른 브라우저(Chrome·Safari)로 열어 주세요")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "기본 브라우저로 열기" })).toBeNull();
    expect(screen.getByRole("button", { name: "주소 복사" })).toBeInTheDocument();
  });

  it("isInAppBrowser 는 인앱·웹뷰 UA 만 가린다", () => {
    for (const ua of [
      "... KAKAOTALK 10.0",
      "... NAVER(inapp; search; 1000)",
      "... Instagram 300.0",
      "[FBAN/FBIOS;FBAV/400]",
      "Mozilla/5.0 Line/13.0",
      "Mozilla/5.0 (Linux; Android 13; Pixel; wv) AppleWebKit/537.36",
    ])
      expect(isInAppBrowser(ua), ua).toBe(true);
    for (const ua of [
      "Mozilla/5.0 (Windows NT 10.0) Chrome/128 Safari/537.36",
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Safari/604.1",
    ])
      expect(isInAppBrowser(ua), ua).toBe(false);
  });

  it("이미 로그인한 온보딩에서도 기기 기록을 지울지 먼저 묻고 기본으로 보존한다", async () => {
    vi.mocked(identityAPI.me).mockResolvedValue({ user: USER });
    vi.mocked(identityAPI.logout).mockResolvedValue({});
    localStorage.setItem("hoondok:tts:prefs", '{"rate":1.2}');
    render(wrap(<OnboardingPage />));
    expect(await screen.findByRole("status")).toHaveTextContent("효진님, 이미 로그인돼 있어요");
    expect(screen.getByRole("link", { name: "계속하기" })).toHaveAttribute("href", "/read");
    fireEvent.click(screen.getByRole("button", { name: "로그아웃" }));
    expect(identityAPI.logout).not.toHaveBeenCalled();
    expect(screen.getByRole("checkbox", { name: "이 기기에 남은 기록도 지우기" })).not.toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "로그아웃" }));
    await screen.findByRole("button", { name: "Google로 계속하기" });
    expect(identityAPI.logout).toHaveBeenCalledOnce();
    expect(localStorage.getItem("hoondok:tts:prefs")).toBe('{"rate":1.2}');
  });
});
