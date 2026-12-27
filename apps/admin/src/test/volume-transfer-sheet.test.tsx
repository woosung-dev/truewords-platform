// 문서 옮기기 창: 옮긴 것이 있을 때만 닫기 전에 묻고, 버리거나 저장한 뒤 다시 열면 저장된 목록에서 시작한다.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/features/data-source/api", () => ({
  dataAPI: {},
  dataSourceCategoryAPI: {
    list: vi.fn(),
    getCategoryStats: vi.fn(),
    getAllVolumes: vi.fn(),
    addVolumeTagsBulk: vi.fn(),
  },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import CategoryTab from "@/app/(dashboard)/data-sources/category-tab";
import { dataSourceCategoryAPI } from "@/features/data-source/api";

const QUESTION = "저장하지 않은 내용이 있습니다.";
const user = userEvent.setup();
const button = (name: string) => screen.getByRole("button", { name });
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
const included = (count: number) => screen.findByRole("button", { name: `포함 (${count})` });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(dataSourceCategoryAPI.list).mockResolvedValue([
    { id: "cat-1", key: "A", name: "말씀선집", description: "", color: "violet", sort_order: 1, is_active: true },
  ] as never);
  vi.mocked(dataSourceCategoryAPI.getCategoryStats).mockResolvedValue([]);
  vi.mocked(dataSourceCategoryAPI.getAllVolumes).mockResolvedValue([
    { volume: "천성경", chunk_count: 30, sources: ["A"] },
    { volume: "평화경", chunk_count: 20, sources: [] },
  ] as never);
  vi.mocked(dataSourceCategoryAPI.addVolumeTagsBulk).mockResolvedValue({ total_chunks_modified: 20 } as never);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <CategoryTab />
    </QueryClientProvider>,
  );
});

async function open(name: string) {
  await user.click(await screen.findByRole("button", { name }));
  return screen.findByRole("dialog");
}

async function add(dialog: HTMLElement, volume: string) {
  await user.click(within(dialog).getAllByRole("checkbox", { name: new RegExp(volume) })[0]);
  await user.click(screen.getByTitle("선택 항목 추가"));
}

describe("문서 옮기기 창 닫기", () => {
  it("옮긴 것이 없으면 묻지 않고 닫는다", async () => {
    await open("말씀선집 문서 관리");
    await included(1);
    await user.keyboard("{Escape}");
    await closed();
  });

  it("옮긴 것이 있으면 어느 길로 닫아도 묻고, 버린 뒤 다시 열면 저장된 목록이다", async () => {
    const dialog = await open("말씀선집 문서 관리");
    await included(1);
    await add(dialog, "평화경");
    const exits = [() => user.keyboard("{Escape}"), () => user.click(button("닫기")), () => user.click(button("취소"))];
    for (const exit of exits) {
      await exit();
      expect(screen.getByText(QUESTION)).toBeInTheDocument();
      expect(screen.getByText("+1건 추가")).toBeInTheDocument();
      expect(button("계속 고치기")).toHaveFocus();
      await user.click(button("계속 고치기"));
    }
    await user.keyboard("{Escape}");
    await user.click(button("저장하지 않기"));
    await closed();

    await open("말씀선집 문서 관리");
    expect(await included(1)).toBeInTheDocument();
    expect(screen.queryByText(QUESTION)).toBeNull();
    expect(dataSourceCategoryAPI.addVolumeTagsBulk).not.toHaveBeenCalled();
  });

  it("미분류 화면에서 버리면 고른 분류와 그 분류의 목록도 비운다", async () => {
    const dialog = await open("분류하기");
    await user.click(screen.getByRole("combobox", { name: "분류할 카테고리" }));
    await user.click(await screen.findByRole("option", { name: "말씀선집 (A)" }));
    await included(1);
    await add(dialog, "평화경");
    await user.keyboard("{Escape}");
    await user.click(button("저장하지 않기"));
    await closed();

    await open("분류하기");
    expect(screen.getByRole("combobox", { name: "분류할 카테고리" })).toHaveTextContent("카테고리를 선택하세요");
    expect(await included(0)).toBeInTheDocument();
  });

  it("분류를 고르지 않았으면 띠의 [저장]을 끄고 이유를 보여 준다", async () => {
    const dialog = await open("분류하기");
    await add(dialog, "평화경");
    await user.keyboard("{Escape}");
    expect(button("저장")).toBeDisabled();
    expect(screen.getByText(/분류할 카테고리를 골라 주세요\./)).toBeInTheDocument();
  });

  it("띠에서 저장하는 동안에는 닫히지 않고, 실패하면 옮긴 것을 둔 채 창에 남는다", async () => {
    let fail = (_: Error) => {};
    vi.mocked(dataSourceCategoryAPI.addVolumeTagsBulk).mockReturnValue(
      new Promise((_, reject) => (fail = reject)) as never,
    );
    const dialog = await open("말씀선집 문서 관리");
    await included(1);
    await add(dialog, "평화경");
    await user.keyboard("{Escape}");
    await user.click(button("저장"));
    expect(button("저장 중...")).toBeDisabled();
    await user.keyboard("{Escape}");
    await user.click(button("닫기"));
    expect(screen.queryByText(QUESTION)).toBeNull();
    expect(dialog).toHaveAttribute("data-open");

    fail(new Error("서버 오류"));
    expect(await screen.findByRole("button", { name: "저장 (1건 변경)" })).toBeEnabled();
    expect(screen.queryByText(QUESTION)).toBeNull();
    expect(dialog).toHaveAttribute("data-open");
  });

  it("저장한 뒤 미분류 화면을 열면 앞 분류의 목록이 남지 않아 묻지 않고 닫는다", async () => {
    const dialog = await open("말씀선집 문서 관리");
    await included(1);
    await add(dialog, "평화경");
    await user.keyboard("{Escape}");
    await user.click(button("저장"));
    await closed();
    expect(dataSourceCategoryAPI.addVolumeTagsBulk).toHaveBeenCalledExactlyOnceWith({
      volumes: ["평화경"],
      source: "A",
    });

    await open("분류하기");
    expect(await included(0)).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await closed();
  });
});
