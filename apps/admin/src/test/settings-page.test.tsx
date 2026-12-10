import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockFetchAPI = vi.fn();
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    fetchAPI: (...args: unknown[]) => mockFetchAPI(...args),
  };
});

const mockMe = vi.fn();
vi.mock("@/features/auth/api", () => ({
  authAPI: {
    me: () => mockMe(),
    login: vi.fn(),
    logout: vi.fn(),
  },
}));

const mockToastSuccess = vi.fn();
const mockToastError = vi.fn();
vi.mock("sonner", () => ({
  toast: {
    success: (...a: unknown[]) => mockToastSuccess(...a),
    error: (...a: unknown[]) => mockToastError(...a),
  },
}));

import SettingsPage from "@/app/(dashboard)/settings/page";
import { ApiError } from "@/lib/api";

const SELF_ID = "11111111-1111-1111-1111-111111111111";
const TRIAL_ID = "22222222-2222-2222-2222-222222222222";
const OFF_ID = "33333333-3333-3333-3333-333333333333";

const ADMINS = [
  {
    id: SELF_ID,
    email: "owner@example.com",
    role: "SUPER_ADMIN",
    is_active: true,
    created_at: "2026-07-06T09:00:00",
  },
  {
    id: TRIAL_ID,
    email: "trial@example.com",
    role: "ADMIN",
    is_active: true,
    created_at: "2026-07-07T09:00:00",
  },
  {
    id: OFF_ID,
    email: "ended@example.com",
    role: "ADMIN",
    is_active: false,
    created_at: "2026-07-07T09:00:00",
  },
];

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <SettingsPage />
    </QueryClientProvider>,
  );
}

/** 이메일 텍스트가 들어 있는 테이블 행을 찾는다. */
function rowFor(email: string) {
  return screen.getByText(email).closest("tr") as HTMLElement;
}

beforeEach(() => {
  mockFetchAPI.mockReset();
  mockMe.mockReset();
  mockToastSuccess.mockReset();
  mockToastError.mockReset();
  mockMe.mockResolvedValue({ user_id: SELF_ID, role: "admin", email: "owner@example.com" });
  mockFetchAPI.mockImplementation((path: string) => {
    if (path === "/admin/users") return Promise.resolve(ADMINS);
    return Promise.resolve({});
  });
});

afterEach(cleanup);

describe("설정 — 관리자 계정 목록", () => {
  it("활성/비활성 상태를 색이 아닌 텍스트로도 구분해 보여준다", async () => {
    renderPage();
    await screen.findByText("trial@example.com");

    expect(within(rowFor("trial@example.com")).getByText("활성")).toBeInTheDocument();
    expect(within(rowFor("ended@example.com")).getByText("비활성")).toBeInTheDocument();
  });

  it("본인 계정의 비활성화 버튼은 비활성 처리된다", async () => {
    renderPage();
    await screen.findByText("owner@example.com");

    const selfBtn = within(rowFor("owner@example.com")).getByRole("button", {
      name: /본인 계정은 비활성화할 수 없습니다/,
    });
    expect(selfBtn).toBeDisabled();
  });

  it("다른 계정은 확인 다이얼로그를 거쳐 비활성화된다", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("trial@example.com");

    await user.click(within(rowFor("trial@example.com")).getByRole("button", { name: /비활성화/ }));

    // 확인 없이 곧바로 요청하지 않는다 (confirmation-dialogs)
    expect(mockFetchAPI).not.toHaveBeenCalledWith(expect.stringContaining("/status"), expect.anything());

    const dialog = await screen.findByRole("dialog");
    // 기존 세션이 즉시 끊기지 않는다는 한계를 다이얼로그가 알린다
    expect(within(dialog).getByText(/최대 24시간/)).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: /^비활성화$/ }));

    await waitFor(() => {
      expect(mockFetchAPI).toHaveBeenCalledWith(
        `/admin/users/${TRIAL_ID}/status`,
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ is_active: false }),
        }),
      );
    });
    expect(mockToastSuccess).toHaveBeenCalled();
  });

  it("확인 다이얼로그에서 취소하면 요청하지 않는다", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("trial@example.com");

    await user.click(within(rowFor("trial@example.com")).getByRole("button", { name: /비활성화/ }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "취소" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(mockFetchAPI).not.toHaveBeenCalledWith(expect.stringContaining("/status"), expect.anything());
  });

  it("활성화는 되돌리기 경로라 확인 없이 즉시 실행된다", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("ended@example.com");

    await user.click(within(rowFor("ended@example.com")).getByRole("button", { name: /활성화/ }));

    await waitFor(() => {
      expect(mockFetchAPI).toHaveBeenCalledWith(
        `/admin/users/${OFF_ID}/status`,
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ is_active: true }),
        }),
      );
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("상태 필터로 활성 계정만 추려 본다", async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("trial@example.com");

    await user.click(screen.getByRole("button", { name: /^활성/ }));

    expect(screen.queryByText("ended@example.com")).not.toBeInTheDocument();
    expect(screen.getByText("trial@example.com")).toBeInTheDocument();
  });

  it("실패 시 status 에 맞는 안내를 띄운다", async () => {
    const user = userEvent.setup();
    mockFetchAPI.mockImplementation((path: string) => {
      if (path === "/admin/users") return Promise.resolve(ADMINS);
      // backend 는 HTTPException 을 {"detail": ...} 로 내려 message 에 status 가 없다.
      // 그래도 status 기반 분기가 올바른 문구를 고르는지 확인한다.
      return Promise.reject(new ApiError(400, { message: "요청 실패 (400)" }));
    });

    renderPage();
    await screen.findByText("trial@example.com");

    await user.click(within(rowFor("trial@example.com")).getByRole("button", { name: /비활성화/ }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: /^비활성화$/ }));

    await waitFor(() => {
      expect(mockToastError).toHaveBeenCalledWith(expect.stringContaining("본인 계정은 비활성화할 수 없습니다"));
    });
  });
});

describe("설정 — 관리자 계정 생성", () => {
  async function submitNewAdmin(confirmation = "pw-12345") {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("trial@example.com");
    const opener = screen.getByRole("button", { name: "새 관리자 추가" });
    expect(opener).toHaveAttribute("aria-expanded", "false");
    await user.click(opener);
    expect(screen.getByLabelText(/이메일/)).toHaveFocus();
    await user.type(screen.getByLabelText(/이메일/), "trial@example.com");
    await user.type(screen.getByLabelText(/^비밀번호/, { selector: "#admin-password" }), "pw-12345");
    await user.type(screen.getByLabelText(/비밀번호 확인/), confirmation);
    await user.click(screen.getByRole("button", { name: "관리자 추가" }));
  }

  it("등록이 완료되면 입력 폼을 접고 추가 버튼으로 포커스를 돌려준다", async () => {
    mockFetchAPI.mockImplementation((_path: string, init?: RequestInit) =>
      Promise.resolve(init?.method === "POST" ? ADMINS[1] : ADMINS),
    );
    await submitNewAdmin();
    const opener = await screen.findByRole("button", { name: "새 관리자 추가" });
    expect(opener).toHaveAttribute("aria-expanded", "false");
    expect(opener).toHaveFocus();
  });

  it("비밀번호 불일치 시 확인란에 오류와 포커스를 두고 일치하면 안내를 지운다", async () => {
    await submitNewAdmin("pw-1234");
    const confirm = screen.getByLabelText(/비밀번호 확인/);
    expect(confirm).toHaveFocus();
    expect(confirm).toHaveAccessibleDescription(/비밀번호가 일치하지 않습니다/);
    expect(confirm).toHaveAttribute("aria-invalid", "true");
    expect(mockFetchAPI).not.toHaveBeenCalledWith("/admin/users", expect.objectContaining({ method: "POST" }));
    await userEvent.setup().type(confirm, "5");
    expect(confirm).not.toHaveAttribute("aria-invalid", "true");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("409 이면 중복 이메일 안내를 띄운다 (메시지에는 상태 숫자가 없다)", async () => {
    mockFetchAPI.mockImplementation((path: string, init?: RequestInit) => {
      if (path === "/admin/users" && init?.method === "POST")
        return Promise.reject(new ApiError(409, { message: "이미 등록된 이메일입니다" }));
      if (path === "/admin/users") return Promise.resolve(ADMINS);
      return Promise.resolve({});
    });

    await submitNewAdmin();

    const email = screen.getByLabelText(/이메일/);
    await waitFor(() => expect(email).toHaveFocus());
    expect(email).toHaveAccessibleDescription(/이미 존재하는 이메일입니다/);
    expect(email).toHaveAttribute("aria-invalid", "true");
    await userEvent.setup().clear(email);
    expect(email).not.toHaveAttribute("aria-invalid", "true");
  });

  it("네트워크 실패면 연결 안내를 띄운다", async () => {
    mockFetchAPI.mockImplementation((path: string, init?: RequestInit) => {
      if (path === "/admin/users" && init?.method === "POST") return Promise.reject(new TypeError("Failed to fetch"));
      if (path === "/admin/users") return Promise.resolve(ADMINS);
      return Promise.resolve({});
    });

    await submitNewAdmin();

    expect(await screen.findByRole("alert")).toHaveTextContent(/서버에 연결할 수 없습니다/);
  });
});
