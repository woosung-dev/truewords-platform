import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ApiError } from "@truewords/api-client-ts";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockReplace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: mockReplace, prefetch: vi.fn() }),
  usePathname: () => "/settings",
}));
vi.mock("@/features/identity/api", () => ({ identityAPI: { me: vi.fn(), updateProfile: vi.fn() } }));

import OnboardingNamePage from "@/app/(hoondok)/onboarding/name/page";
import { DisplayNameCard } from "@/features/hoondok/settings/components/display-name-card";
import { identityAPI } from "@/features/identity/api";
import { DisplayNameForm } from "@/features/identity/display-name-form";
import { CURRENT_USER_KEY } from "@/features/identity/use-current-user";

const USER = { id: "u1", email: "a@b.c", display_name: "Hyojin Kim", login_methods: [] };

let client: QueryClient;
async function renderWithClient(ui: ReactNode) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  let view!: ReturnType<typeof render>;
  await act(async () => {
    view = render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
  });
  return view;
}

function renderNamePage(params: Record<string, string>) {
  return renderWithClient(<OnboardingNamePage searchParams={Promise.resolve(params)} />);
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_HOONDOK_CARDS", "1");
  vi.clearAllMocks();
  // 앞 테스트가 소비하지 않은 mock*Once 가 넘어오지 않게 한다
  vi.mocked(identityAPI.updateProfile).mockReset();
  vi.mocked(identityAPI.me).mockReset();
  vi.mocked(identityAPI.me).mockResolvedValue({ user: USER });
});

afterEach(() => {
  vi.unstubAllEnvs();
  localStorage.clear();
});

describe("가입 직후 이름 확인 (/onboarding/name)", () => {
  it("구글 이름을 미리 채운다", async () => {
    await renderNamePage({ returnTo: "/read" });
    expect(screen.getByRole("heading", { name: "이렇게 불러 드릴까요?" })).toBeInTheDocument();
    expect(await screen.findByLabelText("이름")).toHaveValue("Hyojin Kim");
  });

  it("바꾼 이름을 앞뒤 공백 없이 저장하고 me 캐시를 갱신한 뒤 가입 직후 규칙으로 간다", async () => {
    const updated = { ...USER, display_name: "효진" };
    vi.mocked(identityAPI.updateProfile).mockResolvedValueOnce({ user: updated });
    await renderNamePage({});
    fireEvent.change(await screen.findByLabelText("이름"), { target: { value: "  효진 " } });
    fireEvent.click(screen.getByRole("button", { name: "이 이름으로 시작" }));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/start"));
    expect(identityAPI.updateProfile).toHaveBeenCalledWith("효진");
    expect(client.getQueryData(CURRENT_USER_KEY)).toEqual(updated);
  });

  it("둘러보며 맞춤 답을 이미 했으면 질문(/start)을 건너뛴다", async () => {
    localStorage.setItem("hoondok:device-owner", USER.id);
    localStorage.setItem("hoondok:personal:answers", JSON.stringify({ interests: ["family"], moods: [] }));
    await renderNamePage({});
    fireEvent.click(await screen.findByRole("button", { name: "이 이름으로 시작" }));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/"));
  });

  it.each([
    [USER.id, "/"],
    ["someone-else", "/start"],
  ])("계정 답이 비었어도 현재 소유자의 미전송 답만 인정한다 (소유자 %s)", async (owner, expected) => {
    localStorage.setItem("hoondok:device-owner", owner);
    localStorage.setItem("hoondok:personal:answers", JSON.stringify({ interests: ["family"] }));
    localStorage.setItem(`hoondok:personal:account:${USER.id}`, JSON.stringify({ interests: [], moods: [] }));
    await renderNamePage({});
    fireEvent.click(await screen.findByRole("button", { name: "이 이름으로 시작" }));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith(expected));
  });

  it("말씀 카드가 꺼져 있으면 질문 없이 홈으로 간다", async () => {
    vi.stubEnv("NEXT_PUBLIC_HOONDOK_CARDS", "0");
    await renderNamePage({});
    fireEvent.click(await screen.findByRole("button", { name: "이 이름으로 시작" }));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/"));
  });

  it("이름을 그대로 두면 API 없이 returnTo 로 간다(외부 주소는 홈 규칙)", async () => {
    const first = await renderNamePage({ returnTo: "/ask" });
    fireEvent.click(await screen.findByRole("button", { name: "이 이름으로 시작" }));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/ask"));
    expect(identityAPI.updateProfile).not.toHaveBeenCalled();
    first.unmount();
    mockReplace.mockClear();
    await renderNamePage({ returnTo: "https://evil.example/x" });
    fireEvent.click(await screen.findByRole("button", { name: "이 이름으로 시작" }));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/start"));
  });

  it("저장이 실패하면 입력을 남기고 오류를 보이며 이동하지 않는다", async () => {
    vi.mocked(identityAPI.updateProfile).mockRejectedValueOnce(new TypeError("fetch failed"));
    await renderNamePage({ returnTo: "/read" });
    const input = await screen.findByLabelText("이름");
    fireEvent.change(input, { target: { value: "새벽" } });
    fireEvent.click(screen.getByRole("button", { name: "이 이름으로 시작" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("저장하지 못했어요");
    expect(input).toHaveValue("새벽");
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it.each([
    ["Hyojin Kim", "아직 저장하지 않은 이름이 사라져요. 지금 이름은 그대로예요."],
    ["", "아직 저장하지 않은 이름이 사라져요."],
  ])("고친 이름을 두고 뒤로 가면 묻고, 저장하면 묻지 않고 간다 (지금 이름 '%s')", async (display_name, body) => {
    vi.mocked(identityAPI.me).mockResolvedValue({ user: { ...USER, display_name } });
    vi.mocked(identityAPI.updateProfile).mockResolvedValueOnce({ user: { ...USER, display_name: "새벽" } });
    await renderNamePage({ returnTo: "/read" });
    const input = await screen.findByLabelText("이름");
    fireEvent.change(input, { target: { value: "새벽" } });
    window.history.back();
    expect(await screen.findByRole("dialog", { name: "쓰던 이름을 지우고 나갈까요?" })).toBeInTheDocument();
    expect(screen.getByText(body)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "계속 쓰기" }));
    expect(input).toHaveValue("새벽");
    fireEvent.click(screen.getByRole("button", { name: "이 이름으로 시작" }));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/read"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("저장 중에 뒤로 가도 묻지도 떠나지도 않고, 저장이 끝나면 간다", async () => {
    let finish: () => void = () => {};
    vi.mocked(identityAPI.updateProfile).mockReturnValueOnce(
      new Promise((resolve) => {
        finish = () => resolve({ user: { ...USER, display_name: "새벽" } });
      }),
    );
    await renderNamePage({ returnTo: "/read" });
    fireEvent.change(await screen.findByLabelText("이름"), { target: { value: "새벽" } });
    fireEvent.click(screen.getByRole("button", { name: "이 이름으로 시작" }));
    await waitFor(() => expect(identityAPI.updateProfile).toHaveBeenCalled());
    for (let turn = 0; turn < 2; turn += 1) {
      await act(async () => {
        window.history.back();
        await new Promise((resolve) => setTimeout(resolve, 30));
      });
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(window.history.state?.hoondokLeaveGuard).toBeDefined();
    }
    await act(async () => finish());
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/read"));
  });

  it("서버가 422 를 주면 길이 안내를 보인다", async () => {
    vi.mocked(identityAPI.updateProfile).mockRejectedValueOnce(new ApiError(422, { message: "x" }));
    await renderNamePage({});
    fireEvent.change(await screen.findByLabelText("이름"), { target: { value: "새벽" } });
    fireEvent.click(screen.getByRole("button", { name: "이 이름으로 시작" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("이름은 1~64자로 입력해 주세요");
  });

  it("공백만 입력하면 서버를 부르지 않고 안내한다", async () => {
    await renderNamePage({});
    const input = await screen.findByLabelText("이름");
    fireEvent.change(input, { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "이 이름으로 시작" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("이름을 입력해 주세요");
    expect(identityAPI.updateProfile).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription(expect.stringContaining("이름을 입력해 주세요"));
    fireEvent.change(input, { target: { value: "새벽" } });
    expect(input).toHaveAttribute("aria-invalid", "false");
  });

  it("로그인돼 있지 않으면 returnTo 를 들고 온보딩으로 보낸다", async () => {
    vi.mocked(identityAPI.me).mockRejectedValueOnce(new ApiError(401, { message: "x" }));
    await renderNamePage({ returnTo: "/read" });
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/onboarding?returnTo=%2Fread"));
  });

  it("사용자 조회가 네트워크 오류면 미로그인으로 보지 않고 다시 시도를 보인다", async () => {
    vi.mocked(identityAPI.me).mockRejectedValueOnce(new TypeError("fetch failed"));
    await renderNamePage({});
    expect(await screen.findByRole("button", { name: "다시 시도" })).toBeInTheDocument();
    expect(mockReplace).not.toHaveBeenCalled();
  });
});

describe("이름 폼 — 바꾼 것 알리기", () => {
  it("처음 이름과 다를 때만 바꾼 것으로 알리고, 폼이 사라지면 걷는다", async () => {
    const onDirtyChange = vi.fn();
    const view = await renderWithClient(
      <DisplayNameForm
        initialName="효진"
        submitLabel="저장"
        formLabel="이름 바꾸기"
        onDone={vi.fn()}
        onDirtyChange={onDirtyChange}
        onSavingChange={vi.fn()}
      />,
    );
    const input = screen.getByLabelText("이름");
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    fireEvent.change(input, { target: { value: "새벽" } });
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    // 띄어쓰기만 다르거나 빈 칸이면 잃는 이름이 없다
    for (const value of ["효진 ", " "]) {
      fireEvent.change(input, { target: { value } });
      expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    }
    fireEvent.change(input, { target: { value: "새벽" } });
    view.unmount();
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });
});

describe("설정 — 이름 항목", () => {
  // 나가기 전에 묻는 것은 계정 관리 창이 맡는다(hoondok-settings.test.tsx)
  const CARD_PROPS = {
    onDirtyChange: vi.fn(),
    onSavingChange: vi.fn(),
    requestLeave: (action: () => void) => action(),
  };

  it("지금 이름을 보이고 바꾸면 저장 후 새 이름을 보인다", async () => {
    vi.mocked(identityAPI.updateProfile).mockResolvedValueOnce({ user: { ...USER, display_name: "효진" } });
    await renderWithClient(<DisplayNameCard {...CARD_PROPS} />);
    expect(await screen.findByText("Hyojin Kim")).toBeInTheDocument();
    expect(screen.queryByLabelText("이름")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "이름 바꾸기" }));
    const input = screen.getByLabelText("이름");
    expect(input).toHaveValue("Hyojin Kim");
    fireEvent.change(input, { target: { value: "효진" } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    expect(await screen.findByText("이름을 바꿨어요")).toBeInTheDocument();
    expect(identityAPI.updateProfile).toHaveBeenCalledWith("효진");
    expect(screen.getByText("효진")).toBeInTheDocument();
    expect(screen.queryByLabelText("이름")).toBeNull();
  });

  it("취소하면 폼을 닫고, 실패하면 입력을 남긴다", async () => {
    vi.mocked(identityAPI.updateProfile).mockRejectedValueOnce(new ApiError(401, { message: "x" }));
    await renderWithClient(<DisplayNameCard {...CARD_PROPS} />);
    fireEvent.click(await screen.findByRole("button", { name: "이름 바꾸기" }));
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(screen.queryByLabelText("이름")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "이름 바꾸기" }));
    fireEvent.change(screen.getByLabelText("이름"), { target: { value: "새벽" } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("로그인이 풀렸어요");
    expect(screen.getByLabelText("이름")).toHaveValue("새벽");
  });

  it("로그인 전에는 그리지 않는다", async () => {
    vi.mocked(identityAPI.me).mockRejectedValueOnce(new ApiError(401, { message: "x" }));
    const { container } = await renderWithClient(<DisplayNameCard {...CARD_PROPS} />);
    await waitFor(() => expect(identityAPI.me).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
