import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import HoondokMeditationSharesPage from "@/app/(dashboard)/hoondok/meditate-shares/page";
import { type MeditationShareAdminItem, meditationShareAPI } from "@/features/hoondok/meditation-share-api";
import { pickOption } from "./select-helpers";

vi.mock("@/features/hoondok/meditation-share-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/hoondok/meditation-share-api")>();
  return { ...actual, meditationShareAPI: { list: vi.fn(), setStatus: vi.fn() } };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

// 훈독 나눔 관리 (API-HD-089·090) — 익명 글도 운영자에게는 표시 이름이 보이고, 숨기기·다시 보이기만 한다.
const ITEM: MeditationShareAdminItem = {
  id: "s1",
  open_date: "2026-12-12",
  display_name: "효진",
  show_name: false,
  status: "visible",
  created_at: "2026-12-12T01:00:00Z",
  marked: ["사랑은 주는 것이다."],
  find_text: "",
  act_text: "전화하기",
};

function wrap(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => vi.clearAllMocks());

describe("훈독 나눔 관리", () => {
  it("목록을 보이고 숨기기를 누르면 hidden 으로 바꾼다", async () => {
    vi.mocked(meditationShareAPI.list).mockResolvedValue({ items: [ITEM], total: 1 });
    vi.mocked(meditationShareAPI.setStatus).mockResolvedValue({ ...ITEM, status: "hidden" });
    render(wrap(<HoondokMeditationSharesPage />));
    expect(await screen.findByText("사랑은 주는 것이다.")).toBeInTheDocument();
    expect(screen.getByText("익명")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "숨기기" }));
    await waitFor(() => expect(meditationShareAPI.setStatus).toHaveBeenCalledWith("s1", "hidden"));
  });

  it("상태를 고르면 그 조건으로 다시 부른다", async () => {
    vi.mocked(meditationShareAPI.list).mockResolvedValue({ items: [], total: 0 });
    render(wrap(<HoondokMeditationSharesPage />));
    expect(await screen.findByText(/조건에 맞는 나눔이 없어요/)).toBeInTheDocument();
    await pickOption(screen.getByLabelText("상태"), "hidden");
    await waitFor(() =>
      expect(meditationShareAPI.list).toHaveBeenLastCalledWith({ date: "", status: "hidden", page: 1 }),
    );
  });
});
