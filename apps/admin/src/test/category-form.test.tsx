// 카테고리 추가·수정·미등록 소스 등록이 보내는 값과, 시트를 다시 열 때 입력이 새로 시작하는지 확인한다.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/features/data-source/api", () => ({
  dataAPI: {},
  dataSourceCategoryAPI: {
    list: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    getCategoryStats: vi.fn(),
    getAllVolumes: vi.fn(),
  },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import CategoryTab from "@/app/(dashboard)/data-sources/category-tab";
import { dataSourceCategoryAPI } from "@/features/data-source/api";

const CATEGORY = {
  id: "cat-1",
  key: "A",
  name: "말씀선집",
  description: "615권",
  color: "violet",
  sort_order: 1,
  is_active: true,
  is_searchable: true,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(dataSourceCategoryAPI.list).mockResolvedValue([CATEGORY] as never);
  vi.mocked(dataSourceCategoryAPI.getCategoryStats).mockResolvedValue([
    { source: "Z", volumes: [], volume_count: 0, total_chunks: 0 },
  ] as never);
  vi.mocked(dataSourceCategoryAPI.getAllVolumes).mockResolvedValue([]);
  vi.mocked(dataSourceCategoryAPI.create).mockResolvedValue(CATEGORY as never);
  vi.mocked(dataSourceCategoryAPI.update).mockResolvedValue(CATEGORY as never);
});

async function openSheet(buttonName: RegExp | string) {
  fireEvent.click(await screen.findByRole("button", { name: buttonName }));
  return within(await screen.findByRole("dialog"));
}

function show() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <CategoryTab />
    </QueryClientProvider>,
  );
}

describe("카테고리 추가·수정", () => {
  it("새 카테고리는 다음 알파벳 키와 마지막 순서로 만들고 시트를 닫는다", async () => {
    show();
    const sheet = await openSheet("새 카테고리");
    expect(sheet.queryByRole("checkbox", { name: "활성 상태" })).not.toBeInTheDocument();
    fireEvent.change(sheet.getByLabelText(/이름/), { target: { value: "어머님 말씀" } });
    fireEvent.change(sheet.getByLabelText("설명"), { target: { value: "설명 글" } });
    fireEvent.click(sheet.getByRole("button", { name: "로즈" }));
    fireEvent.click(sheet.getByRole("button", { name: "생성" }));

    await waitFor(() =>
      expect(dataSourceCategoryAPI.create).toHaveBeenCalledWith({
        key: "B",
        name: "어머님 말씀",
        description: "설명 글",
        color: "rose",
        sort_order: 2,
        is_active: true,
        is_searchable: true,
      }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("수정은 기존 값을 채우고 바꿀 수 있는 필드만 보낸다", async () => {
    show();
    const sheet = await openSheet("말씀선집 편집");
    expect(sheet.getByLabelText(/이름/)).toHaveValue("말씀선집");
    expect(sheet.getByLabelText("설명")).toHaveValue("615권");
    fireEvent.change(sheet.getByLabelText(/이름/), { target: { value: "말씀선집 개정" } });
    fireEvent.click(sheet.getByRole("checkbox", { name: "활성 상태" }));
    fireEvent.click(sheet.getByRole("button", { name: "수정" }));

    await waitFor(() =>
      expect(dataSourceCategoryAPI.update).toHaveBeenCalledWith("cat-1", {
        name: "말씀선집 개정",
        description: "615권",
        color: "violet",
        is_active: false,
      }),
    );
  });

  it("미등록 소스는 그 소스 이름을 키와 이름으로 등록한다", async () => {
    show();
    const sheet = await openSheet("Z 등록");
    expect(sheet.getByLabelText(/이름/)).toHaveValue("Z");
    fireEvent.click(sheet.getByRole("button", { name: "생성" }));

    await waitFor(() =>
      expect(dataSourceCategoryAPI.create).toHaveBeenCalledWith(
        expect.objectContaining({ key: "Z", name: "Z", description: "", color: "indigo", sort_order: 2 }),
      ),
    );
  });

  it("저장하지 않고 닫은 입력은 다시 열 때 남지 않는다", async () => {
    show();
    const first = await openSheet("말씀선집 편집");
    fireEvent.change(first.getByLabelText(/이름/), { target: { value: "버릴 이름" } });
    fireEvent.click(first.getByRole("button", { name: "취소" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    const second = await openSheet("말씀선집 편집");
    expect(second.getByLabelText(/이름/)).toHaveValue("말씀선집");
  });
});
