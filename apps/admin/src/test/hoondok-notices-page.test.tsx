import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import HoondokNoticesPage from "@/app/(dashboard)/hoondok/notices/page";
import { NoticeForm } from "@/features/hoondok/notices/notice-form";
import { type NoticeAdminItem, noticesAPI } from "@/features/hoondok/notices-api";
import { ApiError } from "@/lib/api";

const push = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace }) }));
vi.mock("@/features/hoondok/notices-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/hoondok/notices-api")>();
  return {
    ...actual,
    noticesAPI: {
      categories: vi.fn(),
      createCategory: vi.fn(),
      updateCategory: vi.fn(),
      deleteCategory: vi.fn(),
      list: vi.fn(),
      get: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      remove: vi.fn(),
    },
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

function notice(overrides: Partial<NoticeAdminItem>): NoticeAdminItem {
  return {
    id: "n1",
    title: "점검 안내",
    body: "새벽 2시~4시",
    category: { id: "c-guide", name: "안내" },
    status: "published",
    pinned: true,
    published_at: "2026-12-28T00:00:00Z",
    created_at: "2026-12-27T00:00:00Z",
    updated_at: "2026-12-28T00:00:00Z",
    ...overrides,
  };
}

function wrap(children: ReactNode) {
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}
    >
      {children}
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.mocked(noticesAPI.categories)
    .mockReset()
    .mockResolvedValue({
      items: [
        { id: "c-guide", name: "안내", position: 0, notice_count: 1, published_count: 1 },
        { id: "c-event", name: "행사", position: 1, notice_count: 0, published_count: 0 },
      ],
    });
  vi.mocked(noticesAPI.list)
    .mockReset()
    .mockResolvedValue({
      items: [
        notice({}),
        notice({ id: "n2", title: "새 기능", status: "draft", pinned: false, category: null, published_at: null }),
      ],
      total: 2,
      page: 1,
      page_size: 50,
    });
  vi.mocked(noticesAPI.createCategory).mockReset();
  vi.mocked(noticesAPI.create).mockReset();
  push.mockReset();
  replace.mockReset();
  toastSuccess.mockReset();
  toastError.mockReset();
});

describe("공지사항 목록", () => {
  it("분류 글 수·숨김 안내와 공지 행(상태·분류 없음·게시일)", async () => {
    wrap(<HoondokNoticesPage />);
    const row = within((await screen.findByText("새 기능")).closest("tr") as HTMLElement);
    expect(row.getByText("초안")).toBeTruthy();
    expect(row.getByText("분류 없음")).toBeTruthy();
    expect(within(screen.getByText("점검 안내").closest("tr") as HTMLElement).getAllByText("2026-12-28")).toHaveLength(
      2,
    );
    expect(await screen.findByText(/게시 0 · 사용자 화면에 안 보임/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "게시" }));
    await waitFor(() => expect(noticesAPI.list).toHaveBeenLastCalledWith("published", null, 1));
  });

  it("분류 추가가 같은 이름(409)이면 그 문구를 보인다", async () => {
    vi.mocked(noticesAPI.createCategory).mockRejectedValue(new ApiError(409, { message: "x" }));
    wrap(<HoondokNoticesPage />);
    fireEvent.change(await screen.findByLabelText("새 분류 이름"), { target: { value: " 안내 " } });
    fireEvent.click(screen.getByRole("button", { name: "분류 추가" }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("같은 이름의 분류가 있어요"));
    expect(noticesAPI.createCategory).toHaveBeenCalledWith("안내");
  });
});

describe("공지 쓰기", () => {
  it("게시하기는 다듬은 값으로 만들고 편집 주소로 옮긴다", async () => {
    vi.mocked(noticesAPI.create).mockResolvedValue(notice({ id: "n9" }));
    wrap(<NoticeForm />);
    const publish = screen.getByRole("button", { name: "게시하기" }) as HTMLButtonElement;
    expect(publish.disabled).toBe(true); // 제목·본문이 비면 못 누른다
    fireEvent.change(screen.getByLabelText("제목"), { target: { value: "  점검 안내 " } });
    fireEvent.change(screen.getByLabelText("본문"), { target: { value: "첫 문단\n\n둘째 문단" } });
    await screen.findByRole("option", { name: "행사" });
    fireEvent.change(screen.getByLabelText("분류"), { target: { value: "c-event" } });
    expect(within(screen.getByRole("complementary", { name: "미리보기" })).getByText("둘째 문단")).toBeTruthy();
    fireEvent.click(publish);
    await waitFor(() =>
      expect(noticesAPI.create).toHaveBeenCalledWith({
        title: "점검 안내",
        body: "첫 문단\n\n둘째 문단",
        category_id: "c-event",
        pinned: false,
        status: "published",
      }),
    );
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/hoondok/notices/n9"));
    expect(toastSuccess).toHaveBeenCalledWith("게시했습니다");
  });
});
