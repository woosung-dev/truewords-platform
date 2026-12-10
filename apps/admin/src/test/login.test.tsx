import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

// next/navigation mock
const mockPush = vi.fn();
const mockReplace = vi.fn();
const mockClear = vi.fn();
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ clear: mockClear }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
    back: vi.fn(),
    // LoginPage 가 로그인 성공 후 router.prefetch("/") 를 호출 (Cloud Run
    // warm-up). mock 에 prefetch 가 없으면 TypeError → catch 블록 진입 →
    // push 호출되지 않아 테스트 실패하므로 mock 추가.
    prefetch: vi.fn(),
  }),
  usePathname: () => "/login",
}));

// LoginPage 가 fire-and-forget 으로 /api/chatbots 를 fetch — jsdom 에
// 글로벌 fetch 가 없을 수 있으므로 정의되지 않았을 때만 shim 추가.
// .catch() 로 처리되지만 TypeError 자체가 sync throw 되지 않도록.
if (typeof globalThis.fetch !== "function") {
  // biome-ignore lint/suspicious/noExplicitAny: 테스트용 fetch shim 을 전역에 붙인다
  (globalThis as any).fetch = vi.fn(() => Promise.resolve(new Response(null)));
}

// API mock
vi.mock("@/features/auth/api", () => ({
  authAPI: {
    login: vi.fn(),
    me: vi.fn(),
  },
}));

import LoginPage from "@/app/login/page";
import { authAPI } from "@/features/auth/api";
import { ApiError } from "@/lib/api";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("LoginPage", () => {
  it("키보드로 비밀번호 표시를 바꿀 수 있다", async () => {
    const user = userEvent.setup();
    render(<LoginPage />);
    screen.getByLabelText("비밀번호").focus();
    await user.tab();
    expect(screen.getByRole("button", { name: "비밀번호 표시" })).toHaveFocus();
    await user.keyboard(" ");
    expect(screen.getByLabelText("비밀번호")).toHaveAttribute("type", "text");
    expect(screen.getByRole("button", { name: "비밀번호 숨기기" })).toHaveFocus();
  });

  it("이메일과 비밀번호 입력 필드를 렌더링한다", () => {
    render(<LoginPage />);

    expect(screen.getByLabelText("이메일")).toBeInTheDocument();
    expect(screen.getByLabelText("비밀번호")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "로그인" })).toBeInTheDocument();
  });

  it("서비스명과 관리자 영역을 표시한다", () => {
    render(<LoginPage />);

    expect(screen.getByText("TrueWords")).toBeInTheDocument();
    expect(screen.getByText("관리자", { exact: true })).toBeInTheDocument();
  });

  it("관리자 계정 로그인 성공 시 /dashboard로 이동한다", async () => {
    vi.mocked(authAPI.login).mockResolvedValueOnce({ message: "ok" });

    render(<LoginPage />);

    fireEvent.change(screen.getByLabelText("이메일"), {
      // 대소문자·공백 정규화 잠금
      target: { value: " Demo-Admin@Example.com " },
    });
    fireEvent.change(screen.getByLabelText("비밀번호"), {
      target: { value: "password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "로그인" }));

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith("/dashboard");
      expect(mockClear).toHaveBeenCalledOnce();
    });
  });

  it("비관리자 계정 로그인 성공 시 권한 안내로 이동한다", async () => {
    vi.mocked(authAPI.login).mockResolvedValueOnce({ message: "ok" });

    render(<LoginPage />);

    fireEvent.change(screen.getByLabelText("이메일"), {
      target: { value: "admin@test.com" },
    });
    fireEvent.change(screen.getByLabelText("비밀번호"), {
      target: { value: "password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "로그인" }));

    await waitFor(() => {
      expect(mockPush).toHaveBeenCalledWith("/access-denied");
    });
  });

  it("로그인 실패 시 에러 메시지를 표시한다", async () => {
    vi.mocked(authAPI.login).mockRejectedValueOnce(new ApiError(401, { message: "인증이 필요합니다" }));

    render(<LoginPage />);

    fireEvent.change(screen.getByLabelText("이메일"), {
      target: { value: "admin@test.com" },
    });
    fireEvent.change(screen.getByLabelText("비밀번호"), {
      target: { value: "wrong" },
    });
    fireEvent.click(screen.getByRole("button", { name: "로그인" }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("이메일 또는 비밀번호가 올바르지 않습니다");
    });
  });

  it("로딩 중 버튼이 비활성화된다", async () => {
    // 응답을 지연시킴
    vi.mocked(authAPI.login).mockImplementationOnce(() => new Promise(() => {}));

    render(<LoginPage />);

    fireEvent.change(screen.getByLabelText("이메일"), {
      target: { value: "admin@test.com" },
    });
    fireEvent.change(screen.getByLabelText("비밀번호"), {
      target: { value: "password" },
    });
    fireEvent.click(screen.getByRole("button", { name: "로그인" }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "로그인 중..." })).toBeDisabled();
    });
  });
});
