import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import RightsPage from "@/app/(dashboard)/hoondok/rights/page";
import { rightsAPI } from "@/features/hoondok/rights-api";
import { pickOption } from "./select-helpers";

vi.mock("@/features/hoondok/rights-api", () => ({
  rightsAPI: { list: vi.fn(), create: vi.fn(), update: vi.fn(), seriesSummary: vi.fn(), bulk: vi.fn() },
}));
const record = {
  id: "right-1",
  volume: "v",
  work_title: "권리 말씀",
  source_keys: ["O"],
  book_series: null,
  authority_grade: "R" as const,
  status: "allowed" as const,
  scope_search: true,
  scope_full_text: false,
  scope_jeongseong: false,
  note: "근거",
  created_at: "2026-09-21",
  updated_at: "2026-09-21",
};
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
  // 개별 폼 시나리오는 시리즈 요약을 비워 둔다 — 요약은 hoondok-rights-series.test.tsx 가 본다.
  vi.mocked(rightsAPI.seriesSummary).mockResolvedValue({ items: [] });
});
describe("권리 원장", () => {
  it("빈 원장에서도 pending과 세 범위 비허용으로 등록할 수 있다", async () => {
    vi.mocked(rightsAPI.create).mockResolvedValue(record);
    show();
    expect(await screen.findByText(/등록된 권리가 없습니다/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "권리 등록" }));
    fireEvent.change(screen.getByLabelText("코퍼스 저작물 ID (volume)"), { target: { value: "v" } });
    fireEvent.change(screen.getByLabelText("표시 제목"), { target: { value: "말씀" } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() =>
      expect(rightsAPI.create).toHaveBeenCalledWith(
        expect.objectContaining({
          volume: "v",
          status: "pending",
          scope_search: false,
          scope_full_text: false,
          scope_jeongseong: false,
        }),
      ),
    );
    expect(await screen.findByRole("status")).toHaveTextContent("저장했습니다");
  });
  it("저장 실패는 입력을 유지하고 원인 문구를 표시한다", async () => {
    vi.mocked(rightsAPI.create).mockRejectedValue(new Error("fail"));
    show();
    fireEvent.click(screen.getByRole("button", { name: "권리 등록" }));
    fireEvent.change(screen.getByLabelText("코퍼스 저작물 ID (volume)"), { target: { value: "v" } });
    fireEvent.change(screen.getByLabelText("표시 제목"), { target: { value: "말씀" } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("입력 내용을 유지");
    expect(screen.getByLabelText("표시 제목")).toHaveValue("말씀");
  });
  it("등록한 저작물을 철회하며 독립 권리 범위를 보존한다", async () => {
    vi.mocked(rightsAPI.list).mockResolvedValue([record]);
    vi.mocked(rightsAPI.update).mockResolvedValue({ ...record, status: "withdrawn" });
    show();
    fireEvent.click(await screen.findByRole("button", { name: "권리 말씀 수정" }));
    await pickOption(screen.getByLabelText("승인 상태"), "withdrawn");
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() =>
      expect(rightsAPI.update).toHaveBeenCalledWith(
        "right-1",
        expect.objectContaining({ status: "withdrawn", scope_search: true, scope_full_text: false }),
      ),
    );
  });
});

describe("권리 등록 창을 저장하지 않고 닫기", () => {
  const QUESTION = "저장하지 않은 내용이 있습니다.";
  const user = userEvent.setup();
  const button = (name: string) => screen.getByRole("button", { name });
  const volume = () => screen.getByLabelText("코퍼스 저작물 ID (volume)");
  const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  async function open(name = "권리 등록") {
    show();
    await user.click(await screen.findByRole("button", { name }));
    return screen.findByRole("dialog");
  }

  it("바꾼 것이 없으면 바로 닫고, 있으면 취소·Esc 모두 같은 띠로 묻는다", async () => {
    const dialog = await open();
    await user.type(volume(), "v");
    await user.click(button("취소"));
    expect(screen.getByText(QUESTION)).toBeInTheDocument();
    await user.click(button("계속 고치기"));
    expect(screen.queryByText(QUESTION)).toBeNull();
    // 두 번째 Esc 는 머무르기다.
    await user.keyboard("{Escape}");
    await user.keyboard("{Escape}");
    expect(screen.getByText(QUESTION)).toBeInTheDocument();
    expect(dialog).toHaveAttribute("data-open");
    // 처음 값으로 되돌리면 묻던 것을 걷고 바로 닫힌다.
    await user.clear(volume());
    expect(screen.queryByText(QUESTION)).toBeNull();
    await user.click(button("취소"));
    await closed();
  });

  it("고칠 때 승인 상태만 바꿔도 묻고, 출처 키·총서를 적었다 지우면 묻지 않는다", async () => {
    vi.mocked(rightsAPI.list).mockResolvedValue([{ ...record, source_keys: [], book_series: "" }]);
    await open("권리 말씀 수정");
    for (const label of ["출처 키 (쉼표로 구분)", "총서"]) {
      await user.type(screen.getByLabelText(label), "O");
      await user.clear(screen.getByLabelText(label));
    }
    await user.click(button("취소"));
    await closed();
    await user.click(button("권리 말씀 수정"));
    await pickOption(await screen.findByLabelText("승인 상태"), "withdrawn");
    await user.click(button("취소"));
    expect(screen.getByText(QUESTION)).toBeInTheDocument();
  });

  it("버리고 다시 열면 빈칸이고 띠가 없다", async () => {
    await open();
    await user.type(volume(), "v");
    await user.click(button("취소"));
    await user.click(button("저장하지 않기"));
    await closed();
    expect(rightsAPI.create).not.toHaveBeenCalled();
    await user.click(button("권리 등록"));
    expect(await screen.findByLabelText("코퍼스 저작물 ID (volume)")).toHaveValue("");
    expect(screen.queryByText(QUESTION)).toBeNull();
  });

  it("띠의 [저장]은 필수 칸이 비면 창에 남고, 다 채우면 등록하고 닫는다", async () => {
    vi.mocked(rightsAPI.create).mockResolvedValue(record);
    const dialog = await open();
    await user.type(volume(), "v");
    await user.click(button("취소"));
    await user.click(button("저장"));
    expect(rightsAPI.create).not.toHaveBeenCalled();
    expect(screen.queryByText(QUESTION)).toBeNull();
    expect(dialog).toHaveAttribute("data-open");
    await user.type(screen.getByLabelText("표시 제목"), "말씀");
    await user.click(button("취소"));
    await user.click(button("저장"));
    await closed();
    expect(rightsAPI.create).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ volume: "v", work_title: "말씀" }),
    );
  });
});
