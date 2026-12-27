import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import LibraryCategoriesPage from "@/app/(dashboard)/hoondok/library-categories/page";
import { LeaveGuardProvider } from "@/components/leave-guard";
import {
  type LibraryCategoryAdminItem,
  type LibraryCategoryAdminListResponse,
  libraryCategoriesAPI,
} from "@/features/hoondok/library-categories-api";
import { ApiError } from "@/lib/api";

const router = { push: vi.fn() };
vi.mock("next/navigation", () => ({ usePathname: () => window.location.pathname, useRouter: () => router }));
let viewer = false;
vi.mock("@/features/auth/hooks", () => ({ useIsViewer: () => viewer }));
vi.mock("@/features/hoondok/library-categories-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/hoondok/library-categories-api")>();
  return {
    ...actual,
    libraryCategoriesAPI: { list: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn() },
  };
});
const toastSuccess = vi.fn();
const toastError = vi.fn();
vi.mock("sonner", () => ({
  toast: {
    success: (...args: unknown[]) => toastSuccess(...args),
    error: (...args: unknown[]) => toastError(...args),
  },
}));

function category(overrides: Partial<LibraryCategoryAdminItem>): LibraryCategoryAdminItem {
  return {
    id: "c1",
    name: "경전",
    sort_order: 0,
    is_visible: true,
    series_keys: [],
    created_at: "2026-12-20T00:00:00Z",
    updated_at: "2026-12-20T00:00:00Z",
    ...overrides,
  };
}

// 서버는 sort_order → 이름순으로 준다. 같은 값(0,0)과 빈 칸(5)이 섞인 실제로 가능한 상태.
const listResponse: LibraryCategoryAdminListResponse = {
  items: [
    category({ id: "a", name: "경전", sort_order: 0, series_keys: ["cheonseong"] }),
    category({ id: "b", name: "말씀선집", sort_order: 0, is_visible: false }),
    category({ id: "c", name: "자서전", sort_order: 5 }),
  ],
  series_options: [{ series_key: "cheonseong", title: "천성경" }],
};

function renderPage(page: ReactNode = <LibraryCategoriesPage />) {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}
    >
      {page}
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  viewer = false;
  vi.mocked(libraryCategoriesAPI.list).mockResolvedValue(listResponse);
  vi.mocked(libraryCategoriesAPI.update).mockResolvedValue(category({}));
});

describe("서고 분류 순서 바꾸기", () => {
  it("아래로 = 목록 순서대로 0..n-1 을 다시 매기고 값이 바뀐 분류에만 sort_order 를 보낸다", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "경전 아래로" }));

    // 새 순서: 말씀선집(0, 그대로) · 경전(1) · 자서전(2)
    await waitFor(() => expect(libraryCategoriesAPI.update).toHaveBeenCalledTimes(2));
    expect(libraryCategoriesAPI.update).toHaveBeenCalledWith("a", { sort_order: 1 });
    expect(libraryCategoriesAPI.update).toHaveBeenCalledWith("c", { sort_order: 2 });
    expect(libraryCategoriesAPI.update).not.toHaveBeenCalledWith("b", expect.anything());
  });

  it("위로 = 앞 분류와 자리를 바꾼다", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "자서전 위로" }));

    // 새 순서: 경전(0, 그대로) · 자서전(1) · 말씀선집(2)
    await waitFor(() => expect(libraryCategoriesAPI.update).toHaveBeenCalledTimes(2));
    expect(libraryCategoriesAPI.update).toHaveBeenCalledWith("c", { sort_order: 1 });
    expect(libraryCategoriesAPI.update).toHaveBeenCalledWith("b", { sort_order: 2 });
  });

  it("맨 위는 위로, 맨 아래는 아래로를 누를 수 없다", async () => {
    renderPage();
    expect(await screen.findByRole("button", { name: "경전 위로" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "자서전 아래로" })).toBeDisabled();
  });

  it("동시 변경 409 는 서버 문구를 그대로 알린다", async () => {
    vi.mocked(libraryCategoriesAPI.update).mockRejectedValue(
      new ApiError(409, { message: "다른 변경과 겹쳤어요. 다시 시도해 주세요" }),
    );
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "경전 아래로" }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("다른 변경과 겹쳤어요. 다시 시도해 주세요"));
  });
});

describe("서고 분류 만들기·고치기", () => {
  it("이름 중복 409 는 폼 안에 서버 문구를 보이고 입력을 남긴다", async () => {
    vi.mocked(libraryCategoriesAPI.create).mockRejectedValue(
      new ApiError(409, { message: "같은 이름의 분류가 있어요" }),
    );
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "새 분류" }));
    const form = screen.getByRole("form", { name: "새 분류 만들기" });
    fireEvent.change(within(form).getByLabelText("이름"), { target: { value: " 경전 " } });
    fireEvent.click(within(form).getByRole("button", { name: "만들기" }));

    expect(await within(form).findByRole("alert")).toHaveTextContent("같은 이름의 분류가 있어요");
    expect(libraryCategoriesAPI.create).toHaveBeenCalledWith({ name: "경전", is_visible: true, series_keys: [] });
    expect(within(form).getByLabelText("이름")).toHaveValue(" 경전 ");
  });

  it("다른 분류에 든 책을 고르면 옮겨진다고 알리고, 고친 값만 보낸다", async () => {
    renderPage();
    const row = (await screen.findByText("말씀선집")).closest("li") as HTMLElement;
    fireEvent.click(within(row).getByRole("button", { name: "고치기" }));
    const form = screen.getByRole("form", { name: "말씀선집 분류 바꾸기" });
    expect(within(form).getByText("지금 '경전'에 있어요")).toBeInTheDocument();

    fireEvent.click(within(form).getByRole("checkbox", { name: /천성경/ }));
    expect(within(form).getByText("저장하면 '경전'에서 옮겨져요")).toBeInTheDocument();
    fireEvent.click(within(form).getByRole("button", { name: "저장" }));

    await waitFor(() => expect(libraryCategoriesAPI.update).toHaveBeenCalledWith("b", { series_keys: ["cheonseong"] }));
    expect(toastSuccess).toHaveBeenCalledWith("분류를 저장했습니다");
  });

  it("저장 중 이름 칸에서 Enter 를 두 번 눌러도 한 번만 보내고, 끝날 때까지 다른 분류로 넘어갈 수 없다", async () => {
    let resolve: (value: LibraryCategoryAdminItem) => void = () => {};
    vi.mocked(libraryCategoriesAPI.create).mockReturnValue(
      new Promise((r) => {
        resolve = r;
      }),
    );
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "새 분류" }));
    const form = screen.getByRole("form", { name: "새 분류 만들기" });
    const input = within(form).getByLabelText("이름");
    fireEvent.change(input, { target: { value: "자료" } });
    fireEvent.submit(form);
    await waitFor(() => expect(input).toHaveAttribute("readonly"));
    expect(within(form).getByRole("button", { name: "취소" })).toBeDisabled();
    for (const button of screen.getAllByRole("button", { name: "고치기" })) expect(button).toBeDisabled();
    fireEvent.submit(form);

    resolve(category({ id: "d", name: "자료" }));
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith("분류를 만들었습니다"));
    expect(libraryCategoriesAPI.create).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByRole("button", { name: "새 분류" })).toHaveFocus());
  });

  it("고친 분류를 저장하는 동안 새 분류를 누를 수 없고, 끝나면 연 버튼으로 포커스가 간다", async () => {
    let resolve: (value: LibraryCategoryAdminItem) => void = () => {};
    vi.mocked(libraryCategoriesAPI.update).mockReturnValue(
      new Promise((r) => {
        resolve = r;
      }),
    );
    renderPage();
    const editButton = () =>
      within(screen.getByText("자서전").closest("li") as HTMLElement).getByRole("button", { name: "고치기" });
    await screen.findByText("자서전");
    fireEvent.click(editButton());
    fireEvent.change(screen.getByLabelText("이름"), { target: { value: "회고록" } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "새 분류" })).toBeDisabled());

    resolve(category({ id: "c", name: "회고록" }));
    await waitFor(() => expect(editButton()).toHaveFocus());
    expect(screen.getByRole("button", { name: "새 분류" })).toBeEnabled();
  });

  it("고치던 분류가 이미 지워졌으면(404) 토스트로 알리고 폼을 닫은 뒤 목록 제목으로 포커스를 옮긴다", async () => {
    vi.mocked(libraryCategoriesAPI.update).mockRejectedValue(new ApiError(404, { message: "없음" }));
    renderPage();
    const row = (await screen.findByText("말씀선집")).closest("li") as HTMLElement;
    fireEvent.click(within(row).getByRole("button", { name: "고치기" }));
    const form = screen.getByRole("form", { name: "말씀선집 분류 바꾸기" });
    fireEvent.change(within(form).getByLabelText("이름"), { target: { value: "선집" } });
    fireEvent.click(within(form).getByRole("button", { name: "저장" }));

    await waitFor(() => expect(toastError).toHaveBeenCalledWith("이미 삭제된 항목이에요. 목록을 새로 고쳤어요"));
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /분류 목록/ })).toHaveFocus();
  });

  it("폼을 열면 이름 칸에, 닫으면 연 버튼으로 포커스가 간다", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "새 분류" }));
    let form = screen.getByRole("form", { name: "새 분류 만들기" });
    expect(within(form).getByLabelText("이름")).toHaveFocus();
    fireEvent.click(within(form).getByRole("button", { name: "취소" }));
    expect(screen.getByRole("button", { name: "새 분류" })).toHaveFocus();

    const row = screen.getByText("자서전").closest("li") as HTMLElement;
    fireEvent.click(within(row).getByRole("button", { name: "고치기" }));
    form = screen.getByRole("form", { name: "자서전 분류 바꾸기" });
    expect(within(form).getByLabelText("이름")).toHaveFocus();
    fireEvent.click(within(form).getByRole("button", { name: "취소" }));
    const rowAgain = screen.getByText("자서전").closest("li") as HTMLElement;
    expect(within(rowAgain).getByRole("button", { name: "고치기" })).toHaveFocus();
  });

  it("책을 고른 뒤 새 분류·다른 분류 고치기·취소를 누르면 묻고, 저장하지 않기를 골라야 넘어간다", async () => {
    window.history.pushState(null, "", "/hoondok/library-categories");
    renderPage(
      <LeaveGuardProvider>
        <LibraryCategoriesPage />
      </LeaveGuardProvider>,
    );
    await screen.findByText("자서전");
    const editButton = (name: string) =>
      within(screen.getByText(name).closest("li") as HTMLElement).getByRole("button", { name: "고치기" });
    fireEvent.click(editButton("말씀선집"));
    const book = screen.getByRole("checkbox", { name: /천성경/ });
    fireEvent.click(book);

    fireEvent.click(screen.getByRole("button", { name: "새 분류" }));
    fireEvent.click(await screen.findByRole("button", { name: "계속 고치기" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(book).toBeChecked();

    fireEvent.click(editButton("자서전"));
    fireEvent.click(await screen.findByRole("button", { name: "저장하지 않기" }));
    const form = await screen.findByRole("form", { name: "자서전 분류 바꾸기" });
    const name = within(form).getByLabelText("이름");
    expect(name).toHaveFocus();

    fireEvent.change(name, { target: { value: "회고록" } });
    fireEvent.click(within(form).getByRole("button", { name: "취소" }));
    fireEvent.click(await screen.findByRole("button", { name: "저장하지 않기" }));
    await waitFor(() => expect(screen.queryByRole("form")).toBeNull());
    expect(editButton("자서전")).toHaveFocus();
    expect(libraryCategoriesAPI.update).not.toHaveBeenCalled();

    // 버리고 다시 열면 저장된 값이다
    fireEvent.click(editButton("말씀선집"));
    expect(screen.getByRole("checkbox", { name: /천성경/ })).not.toBeChecked();
  });
});

it("viewer 는 목록만 보고 쓰기 버튼을 보지 못한다", async () => {
  viewer = true;
  renderPage();
  expect(await screen.findByText("자서전")).toBeInTheDocument();
  expect(screen.getByText("숨김")).toBeInTheDocument();
  expect(screen.getByText("책 1권 · 천성경")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "새 분류" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /위로|아래로|고치기|삭제/ })).not.toBeInTheDocument();
});
