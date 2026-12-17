import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import OfficialJeongseongsPage from "@/app/(dashboard)/hoondok/official-jeongseongs/page";
import { OfficialEditPage, OfficialForm } from "@/features/hoondok/official-jeongseongs/official-form";
import { type OfficialJeongseongAdminItem, officialJeongseongsAPI } from "@/features/hoondok/official-jeongseongs-api";
import { ApiError } from "@/lib/api";

const push = vi.fn();
const replace = vi.fn();
let search = "";
let mobile = false;
let viewer = false;
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace }),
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

  it("패널의 취소는 고친 값을 되돌리고 닫지 않는다", () => {
    const onClose = vi.fn();
    wrap(<OfficialForm item={official({})} onClose={onClose} />);
    fireEvent.change(screen.getByLabelText("이름"), { target: { value: "바뀐 이름" } });
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(screen.getByLabelText("이름")).toHaveValue("협회 40일 특별정성");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("패널에서 저장하면 고치기만 하고 주소를 바꾸지 않는다", async () => {
    vi.mocked(officialJeongseongsAPI.update).mockResolvedValue(official({}));
    wrap(<OfficialForm item={official({})} onClose={vi.fn()} />);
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
