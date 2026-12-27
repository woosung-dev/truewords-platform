import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import HoondokNoticesPage from "@/app/(dashboard)/hoondok/notices/page";
import { LeaveGuardProvider } from "@/components/leave-guard";
import { NoticeEditPage, NoticeForm } from "@/features/hoondok/notices/notice-form";
import { type NoticeAdminItem, noticesAPI } from "@/features/hoondok/notices-api";
import { ApiError } from "@/lib/api";
import { pickOption } from "./select-helpers";

const push = vi.fn();
const replace = vi.fn();
const router = { push, replace };
vi.mock("next/navigation", () => ({ usePathname: () => window.location.pathname, useRouter: () => router }));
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
  vi.mocked(noticesAPI.get).mockReset();
  vi.mocked(noticesAPI.create).mockReset();
  vi.mocked(noticesAPI.update).mockReset();
  vi.mocked(noticesAPI.remove).mockReset();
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
    await pickOption(screen.getByLabelText("분류"), "c-event");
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

describe("저장하지 않고 떠나기", () => {
  const question = () => screen.queryByRole("alertdialog", { name: "저장하지 않은 내용이 있습니다." });
  /** 목록에서 들어온 기록을 만들고, 제목을 바꾼 뒤 목록 링크를 눌러 묻는 창에서 머문다 */
  async function editThenStay(path: string, item?: NoticeAdminItem) {
    window.history.pushState(null, "", "/hoondok/notices");
    window.history.pushState(null, "", path);
    wrap(
      <LeaveGuardProvider>
        <NoticeForm notice={item} />
      </LeaveGuardProvider>,
    );
    fireEvent.change(screen.getByLabelText("제목"), { target: { value: "바꾼 제목" } });
    fireEvent.change(screen.getByLabelText("본문"), { target: { value: "바꾼 본문" } });
    fireEvent.click(screen.getByRole("link", { name: "공지 목록" }));
    expect(question()).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "계속 고치기" }));
    await waitFor(() => expect(question()).toBeNull());
    expect(screen.getByLabelText("제목")).toHaveValue("바꾼 제목");
  }
  /** 옮긴 뒤 묻지 않고, 뒤로 가기를 받으려 넣은 기록 칸도 남지 않는다 */
  async function expectLeft(to: string) {
    await waitFor(() => expect(replace.mock.calls).toEqual([[to]]));
    expect(question()).toBeNull();
    expect(window.history.state).toBeNull();
  }

  it("새 공지는 링크로 나갈 때 묻고, 게시한 뒤에는 묻지 않고 편집 주소로 옮긴다", async () => {
    vi.mocked(noticesAPI.create).mockResolvedValue(notice({ id: "n9" }));
    await editThenStay("/hoondok/notices/new");
    fireEvent.click(screen.getByRole("button", { name: "게시하기" }));
    await expectLeft("/hoondok/notices/n9");
  });

  it("고친 공지를 저장한 뒤에는 다시 받기 전이라도 묻지 않는다", async () => {
    window.history.pushState(null, "", "/hoondok/notices/n1");
    vi.mocked(noticesAPI.get)
      .mockResolvedValueOnce(notice({}))
      .mockReturnValue(new Promise(() => {}));
    vi.mocked(noticesAPI.update).mockResolvedValue(notice({ title: "바꾼 제목", updated_at: "2026-12-28T01:00:00Z" }));
    wrap(
      <LeaveGuardProvider>
        <NoticeEditPage id="n1" />
      </LeaveGuardProvider>,
    );
    const asks = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
    fireEvent.change(await screen.findByLabelText("제목"), { target: { value: "바꾼 제목" } });
    expect(asks()).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(noticesAPI.get).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(asks()).toBe(false));
    expect(screen.getByLabelText("제목")).toHaveValue("바꾼 제목");
  });

  it("고치던 공지를 지우면 묻지 않고 목록으로 간다", async () => {
    vi.mocked(noticesAPI.remove).mockResolvedValue(undefined);
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    await editThenStay("/hoondok/notices/n1", notice({}));
    fireEvent.click(screen.getByRole("button", { name: "삭제" }));
    await expectLeft("/hoondok/notices");
    expect(confirm.mock.calls).toEqual([["이 공지를 지울까요? 되돌릴 수 없어요."]]);
    confirm.mockRestore();
  });
});
