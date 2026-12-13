import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import RightsPage from "@/app/(dashboard)/hoondok/rights/page";
import { rightsAPI } from "@/features/hoondok/rights-api";

vi.mock("@/features/hoondok/rights-api", () => ({
  rightsAPI: {
    list: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    seriesSummary: vi.fn(),
    bulk: vi.fn(),
    uploadCover: vi.fn(),
    deleteCover: vi.fn(),
  },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const base = {
  series: "cheonseong_gyeong",
  title: "천성경",
  registered: 1,
  allowed: 1,
  pending: 0,
  withdrawn: 0,
  chunk_count: 10,
};
const COVER = "/api/backend/admin/hoondok/content-rights/series/cheonseong_gyeong/cover?v=abc";

function show() {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}
    >
      <RightsPage />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(rightsAPI.list).mockResolvedValue([]);
});

describe("저작물 표지 그림", () => {
  it("그림이 없으면 글자 표시와 올리기만 보이고, 파일을 고르면 그 시리즈로 올린다", async () => {
    vi.mocked(rightsAPI.seriesSummary).mockResolvedValue({ items: [{ ...base, cover_url: null }] });
    vi.mocked(rightsAPI.uploadCover).mockResolvedValue({ series: base.series, cover_url: COVER });
    show();
    expect(await screen.findByRole("button", { name: "천성경 표지 올리기" })).toBeInTheDocument();
    expect(screen.getByText("글자")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "천성경 표지 지우기" })).toBeNull();

    const file = new File([new Uint8Array([1, 2, 3])], "cover.png", { type: "image/png" });
    fireEvent.change(screen.getByLabelText("천성경 표지 그림 파일"), { target: { files: [file] } });
    await waitFor(() => expect(rightsAPI.uploadCover).toHaveBeenCalledWith("cheonseong_gyeong", file));
    await waitFor(() => expect(rightsAPI.seriesSummary).toHaveBeenCalledTimes(2));
  });

  it("그림이 있으면 작은 미리보기와 바꾸기·지우기를 보이고, 지우기는 확인 뒤 보낸다", async () => {
    vi.mocked(rightsAPI.seriesSummary).mockResolvedValue({ items: [{ ...base, cover_url: COVER }] });
    vi.mocked(rightsAPI.deleteCover).mockResolvedValue({ series: base.series, cover_url: null });
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    show();
    expect(await screen.findByRole("img", { name: "천성경 표지" })).toHaveAttribute("src", COVER);
    expect(screen.getByRole("button", { name: "천성경 표지 바꾸기" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "천성경 표지 지우기" }));
    expect(confirm).toHaveBeenCalled();
    await waitFor(() => expect(rightsAPI.deleteCover).toHaveBeenCalledWith("cheonseong_gyeong"));
    confirm.mockRestore();
  });
});
