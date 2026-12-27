import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import HoondokBgmPage from "@/app/(dashboard)/hoondok/bgm/page";
import { LeaveGuardProvider } from "@/components/leave-guard";
import { type BgmTrackAdmin, bgmAPI } from "@/features/hoondok/bgm-api";

const router = { push: vi.fn() };
vi.mock("next/navigation", () => ({ usePathname: () => window.location.pathname, useRouter: () => router }));
vi.mock("@/features/hoondok/bgm-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/hoondok/bgm-api")>();
  return {
    ...actual,
    bgmAPI: { list: vi.fn(), create: vi.fn(), update: vi.fn(), replaceFile: vi.fn(), remove: vi.fn() },
  };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

// 훈독 배경음 관리 (API-HD-085·086) — 목록·올리기·순서·숨기기.
function track(overrides: Partial<BgmTrackAdmin>): BgmTrackAdmin {
  return {
    id: "t1",
    title: "고요한 강가",
    description: "물소리",
    image_url: "/api/backend/admin/hoondok/bgm/tracks/t1/image?v=a",
    audio_url: "/api/backend/admin/hoondok/bgm/tracks/t1/audio?v=b",
    is_active: true,
    position: 0,
    audio_mime: "audio/mpeg",
    audio_bytes: 576_000,
    created_at: "2026-12-12T00:00:00Z",
    updated_at: "2026-12-12T00:00:00Z",
    ...overrides,
  };
}

function wrap(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => vi.clearAllMocks());

describe("훈독 배경음 관리", () => {
  it("빈 목록이면 안내를 보인다", async () => {
    vi.mocked(bgmAPI.list).mockResolvedValue([]);
    render(wrap(<HoondokBgmPage />));
    expect(await screen.findByText(/아직 배경음이 없어요/)).toBeInTheDocument();
  });

  it("제목·그림·음원을 모두 고르면 올린다", async () => {
    vi.mocked(bgmAPI.list).mockResolvedValue([]);
    vi.mocked(bgmAPI.create).mockResolvedValue(track({}));
    render(wrap(<HoondokBgmPage />));
    const submit = await screen.findByRole("button", { name: "올리기" });
    expect(submit).toBeDisabled();
    fireEvent.change(screen.getByLabelText("제목"), { target: { value: " 고요한 강가 " } });
    const image = new File(["x"], "a.png", { type: "image/png" });
    const audio = new File(["y"], "a.mp3", { type: "audio/mpeg" });
    fireEvent.change(screen.getByLabelText(/^그림/), { target: { files: [image] } });
    fireEvent.change(screen.getByLabelText(/^음원/), { target: { files: [audio] } });
    fireEvent.click(submit);
    await waitFor(() =>
      expect(bgmAPI.create).toHaveBeenCalledWith({
        title: "고요한 강가",
        description: "",
        isActive: true,
        image,
        audio,
      }),
    );
  });

  it("아래로 옮기면 이웃 곡과 순서를 맞바꾸고, 숨기기를 보낸다", async () => {
    vi.mocked(bgmAPI.list).mockResolvedValue([track({}), track({ id: "t2", title: "평화의 들판", position: 1 })]);
    vi.mocked(bgmAPI.update).mockResolvedValue(track({}));
    render(wrap(<HoondokBgmPage />));
    fireEvent.click(await screen.findByRole("button", { name: "고요한 강가 아래로" }));
    await waitFor(() => expect(bgmAPI.update).toHaveBeenCalledTimes(2));
    expect(bgmAPI.update).toHaveBeenNthCalledWith(1, "t1", { position: 1 });
    expect(bgmAPI.update).toHaveBeenNthCalledWith(2, "t2", { position: 0 });
    expect(screen.getByRole("button", { name: "고요한 강가 위로" })).toBeDisabled();

    fireEvent.click(screen.getAllByRole("button", { name: "숨기기" })[0]);
    await waitFor(() => expect(bgmAPI.update).toHaveBeenCalledWith("t1", { is_active: false }));
  });

  it("순서 바꾸기가 절반만 저장돼도 목록을 다시 받는다", async () => {
    vi.mocked(bgmAPI.list).mockResolvedValue([track({}), track({ id: "t2", title: "평화의 들판", position: 1 })]);
    vi.mocked(bgmAPI.update).mockResolvedValueOnce(track({})).mockRejectedValueOnce(new Error("503"));
    render(wrap(<HoondokBgmPage />));
    fireEvent.click(await screen.findByRole("button", { name: "고요한 강가 아래로" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    await waitFor(() => expect(bgmAPI.list).toHaveBeenCalledTimes(2));
  });

  it("올린 곡의 제목·설명을 고치는 동안만 떠나기 전에 묻고, 새로 올리기에 적은 것은 묻지 않는다", async () => {
    window.history.pushState(null, "", "/hoondok/bgm");
    vi.mocked(bgmAPI.list).mockResolvedValue([track({})]);
    render(
      wrap(
        <LeaveGuardProvider>
          <HoondokBgmPage />
        </LeaveGuardProvider>,
      ),
    );
    const asks = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
    const row = within((await screen.findByRole("img", { name: "고요한 강가 그림" })).closest("li") as HTMLElement);
    fireEvent.change(screen.getAllByLabelText("제목")[0], { target: { value: "새 곡" } });
    expect(asks()).toBe(false);

    fireEvent.change(row.getByLabelText("설명"), { target: { value: "바람 소리" } });
    expect(asks()).toBe(true);
    fireEvent.change(row.getByLabelText("설명"), { target: { value: "물소리" } });
    expect(asks()).toBe(false);

    // 저장한 뒤에는 목록을 다시 받기 전이라도 묻지 않는다
    vi.mocked(bgmAPI.list).mockReturnValue(new Promise(() => {}));
    vi.mocked(bgmAPI.update).mockResolvedValue(track({ description: "바람 소리" }));
    fireEvent.change(row.getByLabelText("설명"), { target: { value: "바람 소리" } });
    expect(asks()).toBe(true);
    fireEvent.click(row.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(bgmAPI.list).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(asks()).toBe(false));
  });
});
