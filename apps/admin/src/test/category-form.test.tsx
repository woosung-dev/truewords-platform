// 카테고리 추가·수정·미등록 소스 등록이 보내는 값과, 시트를 다시 열 때 입력이 새로 시작하는지 확인한다.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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

const QUESTION = "저장하지 않은 내용이 있습니다.";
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
    fireEvent.click(first.getByRole("button", { name: "저장하지 않기" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    const second = await openSheet("말씀선집 편집");
    expect(second.getByLabelText(/이름/)).toHaveValue("말씀선집");
    expect(second.queryByText(QUESTION)).not.toBeInTheDocument();
    // 바꾼 것이 없으면 묻지 않고 닫는다
    fireEvent.click(second.getByRole("button", { name: "취소" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});

describe("바꾼 것이 있을 때 닫기", () => {
  const user = userEvent.setup();

  it("어느 길로 닫아도 같은 띠를 띄우고, 처음 값으로 되돌리면 걷는다", async () => {
    show();
    const sheet = await openSheet("말씀선집 편집");
    const exits = [
      () => user.keyboard("{Escape}"),
      () => user.click(document.querySelector('[data-slot="sheet-overlay"]') as HTMLElement),
      () => user.click(sheet.getByRole("button", { name: "Close" })),
      () => user.click(sheet.getByRole("button", { name: "취소" })),
    ];
    for (const exit of exits) {
      // 글이 아니라 색만 바꿔도 묻는다
      await user.click(sheet.getByRole("button", { name: "로즈" }));
      await exit();
      expect(sheet.getByText(QUESTION)).toBeInTheDocument();
      expect(sheet.getByRole("button", { name: "계속 고치기" })).toHaveFocus();
      await user.click(sheet.getByRole("button", { name: "바이올렛" }));
      expect(sheet.queryByText(QUESTION)).not.toBeInTheDocument();
    }
  });

  it("띠에서 저장하는 동안에는 닫히지 않고, 실패하면 적은 글을 둔 채 창에 남는다", async () => {
    let fail = (_: Error) => {};
    vi.mocked(dataSourceCategoryAPI.update).mockReturnValue(new Promise((_, reject) => (fail = reject)) as never);
    show();
    const sheet = await openSheet("말씀선집 편집");
    await user.type(sheet.getByLabelText(/이름/), " 개정");
    await user.keyboard("{Escape}");
    await user.click(sheet.getByRole("button", { name: "수정" }));
    expect(await sheet.findByRole("button", { name: "저장 중..." })).toBeDisabled();
    await user.keyboard("{Escape}");
    await user.click(sheet.getByRole("button", { name: "취소" }));
    expect(sheet.queryByText(QUESTION)).not.toBeInTheDocument();
    expect(screen.getByRole("dialog")).toHaveAttribute("data-open");

    fail(new Error("서버 오류"));
    expect(await sheet.findByRole("button", { name: "수정" })).toBeEnabled();
    expect(sheet.queryByText(QUESTION)).not.toBeInTheDocument();
    expect(sheet.getByLabelText(/이름/)).toHaveValue("말씀선집 개정");
  });

  it("띠의 [생성]으로 저장하면 묻지 않고 닫고, 다음 새 카테고리는 빈칸이다", async () => {
    show();
    const first = await openSheet("새 카테고리");
    await user.type(first.getByLabelText(/이름/), "어머님 말씀");
    await user.keyboard("{Escape}");
    await user.click(first.getByRole("button", { name: "생성" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(dataSourceCategoryAPI.create).toHaveBeenCalledTimes(1);

    const second = await openSheet("새 카테고리");
    expect(second.getByLabelText(/이름/)).toHaveValue("");
    expect(second.queryByText(QUESTION)).not.toBeInTheDocument();
  });
});
