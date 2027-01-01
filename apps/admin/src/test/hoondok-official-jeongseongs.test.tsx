import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import OfficialJeongseongsPage from "@/app/(dashboard)/hoondok/official-jeongseongs/page";
import { LeaveGuardProvider } from "@/components/leave-guard";
import { OfficialEditPage, OfficialForm } from "@/features/hoondok/official-jeongseongs/official-form";
import { type OfficialJeongseongAdminItem, officialJeongseongsAPI } from "@/features/hoondok/official-jeongseongs-api";
import { ApiError } from "@/lib/api";

const push = vi.fn();
const replace = vi.fn();
const router = { push, replace };
let search = "";
let mobile = false;
let viewer = false;
vi.mock("next/navigation", () => ({
  usePathname: () => window.location.pathname,
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(search),
}));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => mobile }));
vi.mock("@/features/auth/hooks", () => ({ useIsViewer: () => viewer }));
vi.mock("@/features/hoondok/official-jeongseongs-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/hoondok/official-jeongseongs-api")>();
  return { ...actual, officialJeongseongsAPI: { list: vi.fn(), create: vi.fn(), update: vi.fn() } };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function official(overrides: Partial<OfficialJeongseongAdminItem>): OfficialJeongseongAdminItem {
  return {
    id: "o1",
    name: "협회 40일 특별정성",
    intro: "새해를 맞는 마음으로 날마다 말씀 앞에 앉아요",
    started_on: "2026-12-06",
    end_on: "2027-01-14",
    duration_days: 40,
    notice_url: null,
    participants: 1284,
    state: "ongoing",
    today_day: 12,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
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
  // 시작일은 오늘(KST)부터 고를 수 있다. 고정 시작일이 지나지 않게 Date 만 고정한다
  vi.setSystemTime("2026-12-17T12:00:00+09:00");
  vi.clearAllMocks();
  search = "";
  mobile = false;
  viewer = false;
});

const upcoming = official({
  id: "o2",
  name: "참부모님 탄신 21일 정성",
  intro: "참부모님 탄신을 기리며",
  state: "upcoming",
  today_day: null,
  started_on: "2027-02-01",
  end_on: "2027-02-21",
  duration_days: 21,
  participants: 0,
});
const ended = official({
  id: "o3",
  name: "추석 7일 감사정성",
  intro: "추석을 맞아",
  state: "ended",
  today_day: null,
  started_on: "2026-09-20",
  end_on: "2026-09-26",
  duration_days: 7,
  participants: 846,
});

/** 머리 행을 뺀 목록 행 */
async function listRows() {
  const list = await screen.findByRole("region", { name: /정성 목록/ });
  await within(list).findByText("추석 7일 감사정성");
  return within(list).getAllByRole("row").slice(1);
}

describe("공식 정성 목록", () => {
  it("상태·기간·참여 수를 보이고 예정은 참여 수를 비운다", async () => {
    mobile = true;
    vi.mocked(officialJeongseongsAPI.list).mockResolvedValue({
      items: [
        official({}),
        official({
          id: "o2",
          name: "참부모님 탄신 21일 정성",
          state: "upcoming",
          today_day: null,
          started_on: "2027-02-01",
          end_on: "2027-02-21",
          duration_days: 21,
          participants: 0,
        }),
        official({
          id: "o3",
          name: "추석 7일 감사정성",
          state: "ended",
          today_day: null,
          started_on: "2026-09-20",
          end_on: "2026-09-26",
          duration_days: 7,
          participants: 846,
        }),
      ],
    });
    wrap(<OfficialJeongseongsPage />);
    expect(await screen.findByText("진행 · 12일째")).toBeInTheDocument();
    expect(
      screen.getByText((_, el) => el?.tagName === "TD" && el.textContent === "12월 6일 ~ 1월 14일 · 40일"),
    ).toBeInTheDocument();
    expect(screen.getByText("1,284명")).toBeInTheDocument();
    expect(screen.getByText("예정")).toBeInTheDocument();
    expect(screen.getByText("—")).toBeInTheDocument();
    expect(screen.getByText("마침")).toBeInTheDocument();
    expect(screen.getByText("3건")).toBeInTheDocument();
  });

  it("진행 → 예정 → 마침 순으로 놓는다", async () => {
    vi.mocked(officialJeongseongsAPI.list).mockResolvedValue({ items: [upcoming, ended, official({})] });
    wrap(<OfficialJeongseongsPage />);
    const names = (await listRows()).map((row) => row.getAttribute("data-id"));
    expect(names).toEqual(["o1", "o2", "o3"]);
  });

  it("넓은 화면은 ?id 가 없으면 첫 행을 골라 옆 패널에 열고, 다른 행을 누르면 주소의 id 를 바꾼다", async () => {
    vi.mocked(officialJeongseongsAPI.list).mockResolvedValue({ items: [upcoming, ended, official({})] });
    wrap(<OfficialJeongseongsPage />);
    const rows = await listRows();
    expect(rows[0]).toHaveAttribute("aria-current", "true");
    expect(rows[0]).toHaveAttribute("data-state", "selected");
    expect(rows[1]).not.toHaveAttribute("aria-current");
    const panel = screen.getByRole("region", { name: "협회 40일 특별정성" });
    expect(within(panel).getByLabelText("이름")).toHaveValue("협회 40일 특별정성");
    fireEvent.click(rows[1]);
    expect(replace).toHaveBeenCalledWith("/hoondok/official-jeongseongs?id=o2", { scroll: false });
    expect(push).not.toHaveBeenCalled();
    fireEvent.click(within(panel).getByRole("button", { name: "선택 닫기" }));
    expect(replace).toHaveBeenLastCalledWith("/hoondok/official-jeongseongs?id=", { scroll: false });
  });

  it("주소의 id 로 고른 행을 열고, 빈 id 면 패널을 닫는다", async () => {
    vi.mocked(officialJeongseongsAPI.list).mockResolvedValue({ items: [upcoming, ended, official({})] });
    search = "?id=o2";
    const { unmount } = wrap(<OfficialJeongseongsPage />);
    expect((await listRows())[1]).toHaveAttribute("aria-current", "true");
    expect(screen.getByRole("region", { name: "참부모님 탄신 21일 정성" })).toBeInTheDocument();
    unmount();

    search = "?id=";
    wrap(<OfficialJeongseongsPage />);
    for (const row of await listRows()) expect(row).not.toHaveAttribute("aria-current");
    expect(screen.queryByRole("button", { name: "선택 닫기" })).not.toBeInTheDocument();
  });

  it("좁은 화면은 패널 없이 행을 누르면 고치기 화면으로 간다", async () => {
    mobile = true;
    vi.mocked(officialJeongseongsAPI.list).mockResolvedValue({ items: [upcoming, ended, official({})] });
    wrap(<OfficialJeongseongsPage />);
    const rows = await listRows();
    expect(screen.queryByRole("button", { name: "선택 닫기" })).not.toBeInTheDocument();
    fireEvent.click(rows[0]);
    expect(push).toHaveBeenCalledWith("/hoondok/official-jeongseongs/o1");
  });

  it("viewer 는 새 정성·저장·취소가 없고 입력을 읽기만 한다", async () => {
    viewer = true;
    vi.mocked(officialJeongseongsAPI.list).mockResolvedValue({ items: [upcoming] });
    wrap(<OfficialJeongseongsPage />);
    const panel = await screen.findByRole("region", { name: "참부모님 탄신 21일 정성" });
    expect(screen.queryByRole("link", { name: /새 공식 정성/ })).not.toBeInTheDocument();
    expect(within(panel).queryByRole("button", { name: "저장" })).not.toBeInTheDocument();
    expect(within(panel).queryByRole("button", { name: "취소" })).not.toBeInTheDocument();
    expect(within(panel).getByLabelText("이름")).toHaveAttribute("readonly");
    expect(within(panel).getByLabelText("기간(일)")).toHaveAttribute("readonly");
  });

  it("권한이 없으면 403 안내를 보인다", async () => {
    vi.mocked(officialJeongseongsAPI.list).mockRejectedValue(new ApiError(403, { message: "forbidden" }));
    wrap(<OfficialJeongseongsPage />);
    expect(await screen.findByRole("alert")).toHaveTextContent("이 화면을 볼 권한이 없어요");
  });
});

describe("옆 패널에서 저장하지 않은 글", () => {
  const nameInput = () => screen.getByLabelText("이름");
  const question = () => screen.queryByText("저장하지 않은 내용이 있습니다.");
  const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

  /** 첫 줄(o1)의 이름을 고친 상태로 목록 행을 돌려준다 */
  async function editName(value = "바뀐 이름") {
    vi.mocked(officialJeongseongsAPI.list).mockResolvedValue({ items: [official({}), upcoming, ended] });
    wrap(<OfficialJeongseongsPage />);
    const rows = await listRows();
    fireEvent.change(nameInput(), { target: { value } });
    return rows;
  }

  it("다른 줄을 누르면 패널 아래에서 묻고, 저장하지 않기를 골라야 옮긴다", async () => {
    const rows = await editName();
    fireEvent.click(rows[1]);
    expect(question()).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "계속 고치기" })).toHaveFocus();
    press("계속 고치기");
    expect(question()).not.toBeInTheDocument();
    expect(nameInput()).toHaveValue("바뀐 이름");

    // 줄 안의 이름을 눌러도 같은 질문이다
    fireEvent.click(within(rows[1]).getByRole("link"));
    expect(question()).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
    press("저장하지 않기");
    expect(replace.mock.calls).toEqual([["/hoondok/official-jeongseongs?id=o2", { scroll: false }]]);
  });

  it("X·취소·다른 줄 어디로 물었든 [계속 고치기]를 누르면 고치던 칸으로 초점이 돌아간다", async () => {
    const user = userEvent.setup();
    const rows = await editName();
    await user.type(nameInput(), "!");
    for (const exit of [
      () => screen.getByRole("button", { name: "선택 닫기" }),
      () => screen.getByRole("button", { name: "취소" }),
      () => rows[1],
      () => within(rows[1]).getByRole("link"),
    ]) {
      await user.click(exit());
      await user.click(screen.getByRole("button", { name: "계속 고치기" }));
      expect(question()).not.toBeInTheDocument();
      expect(nameInput()).toHaveFocus();
    }
    await user.keyboard("?");
    expect(nameInput()).toHaveValue("바뀐 이름!?");
  });

  it("이미 열린 줄을 다시 누르면 묻지 않고 그대로 두며, 처음 값으로 되돌리면 묻던 것도 걷는다", async () => {
    const rows = await editName();
    fireEvent.click(rows[0]);
    fireEvent.click(within(rows[0]).getByRole("link"));
    expect(question()).not.toBeInTheDocument();
    expect(nameInput()).toHaveValue("바뀐 이름");

    fireEvent.click(rows[1]);
    expect(question()).toBeInTheDocument();
    fireEvent.change(nameInput(), { target: { value: "협회 40일 특별정성" } });
    expect(question()).not.toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it("취소도 묻고, 저장하지 않기를 고르면 저장된 값으로 되돌리되 패널은 닫지 않는다", async () => {
    await editName();
    press("취소");
    expect(nameInput()).toHaveValue("바뀐 이름");
    press("저장하지 않기");
    expect(question()).not.toBeInTheDocument();
    expect(nameInput()).toHaveValue("협회 40일 특별정성");
    expect(replace).not.toHaveBeenCalled();
  });

  it("닫으려다 저장을 고르면 저장한 뒤 닫고, 실패하면 오류 문구와 함께 남는다", async () => {
    vi.mocked(officialJeongseongsAPI.update).mockRejectedValueOnce(
      new ApiError(409, { message: "다른 공식 정성과 기간이 겹쳐요" }),
    );
    await editName();
    press("선택 닫기");
    press("저장");
    expect(await screen.findByRole("alert")).toHaveTextContent("다른 공식 정성과 기간이 겹쳐요");
    expect(nameInput()).toHaveValue("바뀐 이름");
    expect(replace).not.toHaveBeenCalled();

    vi.mocked(officialJeongseongsAPI.update).mockResolvedValueOnce(official({ name: "바뀐 이름" }));
    press("선택 닫기");
    press("저장");
    await waitFor(() => expect(replace.mock.calls).toEqual([["/hoondok/official-jeongseongs?id=", { scroll: false }]]));
  });

  it("저장할 수 없으면 묻는 띠의 저장도 꺼 둔다", async () => {
    await editName("");
    press("선택 닫기");
    expect(question()).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "저장" })).toBeDisabled();
  });

  it("띠의 저장도 링크 형식을 검사해, 틀리면 요청하지 않고 패널에 남는다", async () => {
    vi.mocked(officialJeongseongsAPI.update).mockResolvedValue(upcoming);
    vi.mocked(officialJeongseongsAPI.list).mockResolvedValue({ items: [upcoming] });
    wrap(<OfficialJeongseongsPage />);
    const link = await screen.findByLabelText("협회 공지 링크 (선택)");
    const invalid = vi.fn();
    link.addEventListener("invalid", invalid);
    fireEvent.change(link, { target: { value: "www.example.com" } });
    press("선택 닫기");
    press("저장");
    expect(invalid).toHaveBeenCalledOnce();
    await waitFor(() => expect(question()).not.toBeInTheDocument());
    expect(officialJeongseongsAPI.update).not.toHaveBeenCalled();
    expect(link).toHaveValue("www.example.com");
    expect(replace).not.toHaveBeenCalled();
  });

  it("묻는 중에 Enter 로 저장하면 띠를 걷고, 저장하는 동안에는 닫히지 않는다", async () => {
    vi.mocked(officialJeongseongsAPI.update).mockReturnValue(new Promise(() => {}));
    await editName();
    press("선택 닫기");
    fireEvent.submit(nameInput());
    await waitFor(() => expect(question()).not.toBeInTheDocument());
    press("선택 닫기");
    expect(question()).not.toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it("저장한 뒤에는 목록을 다시 받기 전에도 묻지 않는다", async () => {
    vi.mocked(officialJeongseongsAPI.update).mockResolvedValue(official({ name: "바뀐 이름" }));
    // 앞뒤 공백은 서버가 잘라 저장한다
    const rows = await editName("바뀐 이름 ");
    press("저장");
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    fireEvent.click(rows[1]);
    expect(question()).not.toBeInTheDocument();
    expect(replace).toHaveBeenCalledWith("/hoondok/official-jeongseongs?id=o2", { scroll: false });
  });
});

describe("옆 패널을 고치다 다른 화면으로 떠날 때", () => {
  const LIST = "/hoondok/official-jeongseongs";
  const nameInput = () => screen.getByLabelText("이름");
  const dialog = () => screen.queryByRole("alertdialog", { name: "저장하지 않은 내용이 있습니다." });
  const band = () => screen.queryByRole("alert");
  const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

  /** 첫 줄(o1)의 이름을 고친 상태. 메뉴는 화면이 그대로 남는 이동을 흉내 낸다 */
  async function editName() {
    vi.mocked(officialJeongseongsAPI.list).mockResolvedValue({ items: [official({}), upcoming, ended] });
    wrap(
      <LeaveGuardProvider>
        <a
          href="/dashboard"
          onClick={(e) => {
            e.preventDefault();
            push("메뉴");
          }}
        >
          메뉴
        </a>
        <OfficialJeongseongsPage />
      </LeaveGuardProvider>,
    );
    const rows = await listRows();
    fireEvent.change(nameInput(), { target: { value: "바뀐 이름" } });
    return rows;
  }

  beforeEach(() => window.history.pushState(null, "", LIST));

  it("메뉴·새 공식 정성·새로고침은 가운데 창으로 묻고, 버리면 폼이 남아도 저장된 값이다", async () => {
    await editName();
    expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(false);
    fireEvent.click(screen.getByRole("link", { name: "새 공식 정성" }));
    expect(dialog()).toBeInTheDocument();
    expect(band()).not.toBeInTheDocument();
    press("계속 고치기");
    await waitFor(() => expect(dialog()).not.toBeInTheDocument());
    expect(nameInput()).toHaveValue("바뀐 이름");

    fireEvent.click(screen.getByText("메뉴"));
    expect(push).not.toHaveBeenCalled();
    press("저장하지 않기");
    await waitFor(() => expect(push.mock.calls).toEqual([["메뉴"]]));
    expect(nameInput()).toHaveValue("협회 40일 특별정성");
    expect(window.history.state).toBeNull();
  });

  it("띠가 떠 있을 때 떠나려 하면 Esc 는 가운데 창만 닫고, 버리면 띠도 걷는다", async () => {
    await editName();
    press("선택 닫기");
    expect(band()).toBeInTheDocument();
    fireEvent.click(screen.getByText("메뉴"));
    await waitFor(() => expect(within(dialog()!).getByRole("button", { name: "계속 고치기" })).toHaveFocus());
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    await waitFor(() => expect(dialog()).not.toBeInTheDocument());
    expect(band()).toBeInTheDocument();
    expect(nameInput()).toHaveValue("바뀐 이름");

    fireEvent.click(screen.getByText("메뉴"));
    fireEvent.click(within(dialog()!).getByRole("button", { name: "저장하지 않기" }));
    await waitFor(() => expect(push.mock.calls).toEqual([["메뉴"]]));
    expect(band()).not.toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it("줄 안의 이름은 가운데 창 없이 띠로 묻고, 옮길 때 넣어 둔 기록 칸을 먼저 되돌린다", async () => {
    const rows = await editName();
    fireEvent.click(within(rows[0]).getByRole("link"));
    expect(dialog()).not.toBeInTheDocument();
    expect(band()).not.toBeInTheDocument();

    fireEvent.click(within(rows[1]).getByRole("link"));
    expect(dialog()).not.toBeInTheDocument();
    expect(band()).toBeInTheDocument();
    expect(window.history.state).not.toBeNull();
    replace.mockImplementationOnce(() => expect(window.history.state).toBeNull());
    press("저장하지 않기");
    await waitFor(() => expect(replace.mock.calls).toEqual([[`${LIST}?id=o2`, { scroll: false }]]));
    expect(replace).toHaveReturned();
  });
});

describe("전체 화면에서 저장하지 않은 글", () => {
  const question = () => screen.queryByRole("alertdialog", { name: "저장하지 않은 내용이 있습니다." });
  beforeEach(() => window.history.pushState(null, "", "/hoondok/official-jeongseongs/o1"));

  it("이름을 바꾸고 취소를 누르면 묻는다", async () => {
    wrap(
      <LeaveGuardProvider>
        <OfficialForm item={official({})} />
      </LeaveGuardProvider>,
    );
    fireEvent.change(screen.getByLabelText("이름"), { target: { value: "바뀐 이름" } });
    fireEvent.click(screen.getByRole("link", { name: "취소" }));
    await waitFor(() => expect(question()).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "계속 고치기" }));
    await waitFor(() => expect(question()).not.toBeInTheDocument());
    expect(screen.getByLabelText("이름")).toHaveValue("바뀐 이름");
  });

  it("등록에 성공하면 묻지 않고, 넣어 둔 기록 칸을 되돌린 뒤 고치기 화면으로 옮긴다", async () => {
    vi.mocked(officialJeongseongsAPI.create).mockResolvedValue(official({ id: "new1", state: "upcoming" }));
    replace.mockImplementationOnce(() => expect(window.history.state).toBeNull());
    wrap(
      <LeaveGuardProvider>
        <OfficialForm />
      </LeaveGuardProvider>,
    );
    fireEvent.change(screen.getByLabelText("이름"), { target: { value: "새해 정성" } });
    fireEvent.change(screen.getByLabelText("소개 한 줄"), { target: { value: "함께 읽어요" } });
    fireEvent.change(screen.getByLabelText("시작일"), { target: { value: "2027-01-01" } });
    expect(window.history.state).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "등록" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/hoondok/official-jeongseongs/new1"));
    expect(replace).toHaveReturned();
    expect(question()).not.toBeInTheDocument();
  });
});

describe("공식 정성 폼", () => {
  it("새 정성을 등록하고 고치기 화면으로 옮긴다", async () => {
    vi.mocked(officialJeongseongsAPI.create).mockResolvedValue(official({ id: "new1", state: "upcoming" }));
    wrap(<OfficialForm />);
    fireEvent.change(screen.getByLabelText("이름"), { target: { value: " 새해 정성 " } });
    fireEvent.change(screen.getByLabelText("소개 한 줄"), { target: { value: "함께 읽어요" } });
    fireEvent.change(screen.getByLabelText("시작일"), { target: { value: "2027-01-01" } });
    fireEvent.change(screen.getByLabelText("기간(일)"), { target: { value: "21" } });
    fireEvent.click(screen.getByRole("button", { name: "등록" }));
    await waitFor(() =>
      expect(officialJeongseongsAPI.create).toHaveBeenCalledWith({
        name: "새해 정성",
        intro: "함께 읽어요",
        started_on: "2027-01-01",
        duration_days: 21,
        notice_url: null,
      }),
    );
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/hoondok/official-jeongseongs/new1"));
  });

  it("기간이 1~365일을 벗어나면 등록할 수 없다", () => {
    wrap(<OfficialForm />);
    fireEvent.change(screen.getByLabelText("이름"), { target: { value: "정성" } });
    fireEvent.change(screen.getByLabelText("소개 한 줄"), { target: { value: "소개" } });
    fireEvent.change(screen.getByLabelText("시작일"), { target: { value: "2027-01-01" } });
    fireEvent.change(screen.getByLabelText("기간(일)"), { target: { value: "366" } });
    expect(screen.getByRole("button", { name: "등록" })).toBeDisabled();
  });

  it("진행 중이면 시작일·기간·링크를 잠그고 이름·소개만 보낸다", async () => {
    vi.mocked(officialJeongseongsAPI.update).mockResolvedValue(official({}));
    wrap(<OfficialForm item={official({})} />);
    expect(screen.getByLabelText("시작일")).toBeDisabled();
    expect(screen.getByLabelText("기간(일)")).toBeDisabled();
    expect(screen.getByLabelText("협회 공지 링크 (선택)")).toBeDisabled();
    expect(screen.getByText(/1월 14일에 자동으로 마침이 돼요/)).toBeInTheDocument();
    expect(screen.getByText("1,284명")).toBeInTheDocument();
    expect(screen.getByText(/함께하는 중/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("이름"), { target: { value: "협회 40일 정성" } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() =>
      expect(officialJeongseongsAPI.update).toHaveBeenCalledWith("o1", {
        name: "협회 40일 정성",
        intro: "새해를 맞는 마음으로 날마다 말씀 앞에 앉아요",
      }),
    );
  });

  it("패널에서 저장하면 고치기만 하고 주소를 바꾸지 않는다", async () => {
    vi.mocked(officialJeongseongsAPI.update).mockResolvedValue(official({}));
    wrap(
      <OfficialForm
        item={official({})}
        panel={{ onClose: vi.fn(), onDirtyChange: vi.fn(), leaving: null, onLeavingChange: vi.fn() }}
      />,
    );
    expect(screen.getByRole("region", { name: "협회 40일 특별정성" })).toHaveTextContent(/^협회 40일 특별정성진행이름/);
    fireEvent.change(screen.getByLabelText("이름"), { target: { value: "협회 40일 정성" } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await waitFor(() => expect(officialJeongseongsAPI.update).toHaveBeenCalledTimes(1));
    expect(push).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });

  it("409 는 서버 문구를 그대로 보인다", async () => {
    vi.mocked(officialJeongseongsAPI.update).mockRejectedValue(
      new ApiError(409, { message: "다른 공식 정성과 기간이 겹쳐요" }),
    );
    wrap(<OfficialForm item={official({ state: "upcoming", today_day: null })} />);
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("다른 공식 정성과 기간이 겹쳐요");
  });

  it("목록에 없는 id 는 안내와 목록 링크를 보인다", async () => {
    vi.mocked(officialJeongseongsAPI.list).mockResolvedValue({ items: [official({})] });
    wrap(<OfficialEditPage id="missing" />);
    expect(await screen.findByRole("alert")).toHaveTextContent("없는 공식 정성이에요.");
  });
});
