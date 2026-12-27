// 긴 편집 화면에서 떠나기 전 묻기: 링크·뒤로 가기·새로고침·메뉴 검색·로그아웃이 모두 같은 창을 거친다

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps, ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
const onLinkClick = vi.fn();
const router = { push };
vi.mock("next/navigation", () => ({ usePathname: () => window.location.pathname, useRouter: () => router }));
// next/link 처럼 화면의 onClick 을 먼저 부르고, 막히지 않았을 때만 옮긴다
vi.mock("next/link", () => ({
  default: ({ onClick, href, ...props }: ComponentProps<"a">) => (
    <a
      {...props}
      href={href}
      onClick={(event) => {
        onClick?.(event);
        if (event.defaultPrevented) return;
        event.preventDefault();
        push(href);
      }}
    />
  ),
}));
vi.mock("@/features/auth/components/auth-guard", () => ({
  default: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@/features/auth/hooks", () => ({ useMe: () => ({ data: undefined }) }));
const logout = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/features/auth/api", () => ({ authAPI: { logout } }));

import Link from "next/link";
import DashboardLayout from "@/app/(dashboard)/layout";
import { LeaveGuardProvider, useLeaveGuard } from "@/components/leave-guard";

const FORM = "/hoondok/notices/1";
const question = () => screen.queryByRole("alertdialog", { name: "저장하지 않은 내용이 있습니다." });
const keep = () => screen.getByRole("button", { name: "계속 고치기" });
const discard = () => screen.getByRole("button", { name: "저장하지 않기" });

function Form({ name = "제목", dirty, onDiscard }: { name?: string; dirty: boolean; onDiscard?: () => void }) {
  const { requestLeave, leave } = useLeaveGuard({ dirty, onDiscard });
  return (
    <>
      <button type="button" onClick={() => requestLeave(() => push("닫기"))}>
        {name} 닫기
      </button>
      <button type="button" onClick={() => leave(() => push("저장 뒤 이동"))}>
        {name} 저장
      </button>
    </>
  );
}

function Page({ children }: { children: ReactNode }) {
  return (
    <LeaveGuardProvider>
      <Link href="/dashboard" onClick={onLinkClick}>
        다른 화면
      </Link>
      <Link href={`${FORM}?id=2`}>다른 줄</Link>
      <Link href={FORM}>같은 주소</Link>
      <a href="#body">본문으로</a>
      <a href="/dashboard" target="_blank" rel="noreferrer">
        새 탭
      </a>
      <div id="body" tabIndex={-1} />
      {children}
    </LeaveGuardProvider>
  );
}

/** 뒤로 가기는 jsdom 에서도 비동기다. 이어지는 popstate 까지 끝나길 기다린다 */
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));
async function goBack() {
  window.history.back();
  await settle();
}

beforeEach(async () => {
  await settle();
  push.mockClear();
  onLinkClick.mockClear();
  logout.mockClear();
  localStorage.clear();
  // 앞 화면(/hoondok/notices) 위에 고치는 화면이 놓인 기록
  window.history.pushState(null, "", "/hoondok/notices");
  window.history.pushState(null, "", FORM);
});

describe("링크", () => {
  it("바꾼 것이 없으면 묻지 않고 기록도 건드리지 않는다", async () => {
    const before = window.history.length;
    render(
      <Page>
        <Form dirty={false} />
      </Page>,
    );
    await userEvent.click(screen.getByText("다른 화면"));
    await userEvent.click(screen.getByText("제목 닫기"));
    expect(push.mock.calls).toEqual([["/dashboard"], ["닫기"]]);
    expect(question()).toBeNull();
    expect(window.history.length).toBe(before);
  });

  it("묻는 창은 [계속 고치기]에서 시작하고 Esc·바깥은 머무르기, [저장하지 않기]만 한 번 옮긴다", async () => {
    const user = userEvent.setup();
    const reset = vi.fn(() => expect(push).not.toHaveBeenCalled());
    render(
      <Page>
        <Form dirty onDiscard={reset} />
      </Page>,
    );
    const link = screen.getByText("다른 화면");
    await user.click(link);
    await waitFor(() => expect(keep()).toHaveFocus());
    await user.keyboard("{Escape}");
    await waitFor(() => expect(question()).toBeNull());

    await user.click(link);
    await user.click(document.querySelector('[data-slot="dialog-backdrop"]')!);
    await waitFor(() => expect(question()).toBeNull());
    expect(push).not.toHaveBeenCalled();
    expect(onLinkClick).not.toHaveBeenCalled();
    expect(reset).not.toHaveBeenCalled();

    await user.click(link);
    await user.click(discard());
    await waitFor(() => expect(push.mock.calls).toEqual([["/dashboard"]]));
    expect(onLinkClick).toHaveBeenCalledTimes(1);
    expect(reset).toHaveBeenCalledTimes(1);
    expect(question()).toBeNull();
    // 넣어 둔 칸을 되돌리고 나가 뒤로 가기 한 번이면 앞 화면이다
    await goBack();
    expect(window.location.pathname).toBe("/hoondok/notices");
  });

  it("새 탭·Cmd 클릭·같은 주소·# 링크는 묻지 않고, 같은 화면의 다른 ?id 는 묻는다", async () => {
    render(
      <Page>
        <Form dirty />
      </Page>,
    );
    const before = window.history.length;
    expect(fireEvent.click(screen.getByText("다른 화면"), { metaKey: true })).toBe(false);
    expect(push.mock.calls).toEqual([["/dashboard"]]);
    push.mockClear();

    // jsdom 은 새 탭을 열지 못한다. 가로채지 않았는지만 본다
    expect(fireEvent.click(screen.getByText("새 탭"))).toBe(true);
    fireEvent.click(screen.getByText("같은 주소"));
    fireEvent.click(screen.getByText("본문으로"));
    expect(document.getElementById("body")).toHaveFocus();
    expect(question()).toBeNull();
    expect(push).not.toHaveBeenCalled();
    expect(window.history.length).toBe(before);

    fireEvent.click(screen.getByText("다른 줄"));
    expect(question()).toBeInTheDocument();
  });

  it("여러 곳 가운데 하나만 저장해도 계속 묻고, 모두 저장하면 묻던 것도 걷는다", async () => {
    const page = (first: boolean, second: boolean) => (
      <Page>
        <Form name="첫 줄" dirty={first} />
        <Form name="둘째 줄" dirty={second} />
      </Page>
    );
    const { rerender } = render(page(true, true));
    rerender(page(false, true));
    fireEvent.click(screen.getByText("다른 화면"));
    expect(question()).toBeInTheDocument();
    rerender(page(false, false));
    await waitFor(() => expect(question()).toBeNull());
    // 저장한 뒤 나갈 때도 넣어 둔 칸을 되돌린다. 빨리 두 번 눌러도 한 칸만 되돌린다
    fireEvent.click(screen.getByText("다른 화면"));
    fireEvent.click(screen.getByText("다른 화면"));
    await waitFor(() => expect(push.mock.calls).toEqual([["/dashboard"]]));
    expect(window.location.pathname).toBe(FORM);
    expect(window.history.state).toBeNull();
  });
});

describe("뒤로 가기", () => {
  it("바꾼 것이 있으면 몇 번이든 묻고, [저장하지 않기]면 앞 화면으로 간다", async () => {
    render(
      <Page>
        <Form dirty />
      </Page>,
    );
    for (let turn = 0; turn < 2; turn += 1) {
      await goBack();
      expect(window.location.pathname).toBe(FORM);
      fireEvent.click(await screen.findByRole("button", { name: "계속 고치기" }));
      await waitFor(() => expect(question()).toBeNull());
    }
    await goBack();
    fireEvent.click(await screen.findByRole("button", { name: "저장하지 않기" }));
    await waitFor(() => expect(window.location.pathname).toBe("/hoondok/notices"));
    expect(question()).toBeNull();
  });

  it("저장하고 그대로 머물렀으면 묻지 않고 한 번에 앞 화면으로 간다", async () => {
    const page = (dirty: boolean) => (
      <Page>
        <Form dirty={dirty} />
      </Page>
    );
    const { rerender } = render(page(true));
    rerender(page(false));
    await goBack();
    expect(window.location.pathname).toBe("/hoondok/notices");
    expect(question()).toBeNull();
  });

  it("고치다 새로고침해 칸이 남아 있어도 한 번에 앞 화면으로 간다", async () => {
    const { unmount } = render(
      <Page>
        <Form dirty />
      </Page>,
    );
    unmount();
    render(
      <Page>
        <Form dirty={false} />
      </Page>,
    );
    await goBack();
    expect(window.location.pathname).toBe("/hoondok/notices");
  });

  it("묻지 않고 다른 화면으로 넘어간 뒤에도 그 화면에서 다시 묻는다", async () => {
    const page = (dirty: boolean) => (
      <Page>
        <Form dirty={dirty} />
      </Page>
    );
    const { rerender } = render(page(true));
    rerender(page(false));
    window.history.pushState(null, "", "/hoondok/notices/2");
    rerender(page(false));
    rerender(page(true));
    await goBack();
    expect(window.location.pathname).toBe("/hoondok/notices/2");
    expect(question()).toBeInTheDocument();
  });
});

it("저장을 마친 뒤의 leave 는 묻지 않고, 넣어 둔 칸을 되돌린 다음 옮긴다", async () => {
  render(
    <Page>
      <Form dirty />
    </Page>,
  );
  fireEvent.click(screen.getByText("제목 저장"));
  await waitFor(() => expect(push.mock.calls).toEqual([["저장 뒤 이동"]]));
  expect(question()).toBeNull();
  await goBack();
  expect(window.location.pathname).toBe("/hoondok/notices");
});

it("새로고침·탭 닫기는 바꾼 것이 있을 때만 브라우저가 묻는다", () => {
  const unload = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
  const page = (dirty: boolean) => (
    <Page>
      <Form dirty={dirty} />
    </Page>
  );
  const { rerender } = render(page(false));
  expect(unload()).toBe(false);
  rerender(page(true));
  expect(unload()).toBe(true);
  rerender(page(false));
  expect(unload()).toBe(false);
});

it("provider 없이 그린 폼은 바로 실행한다", () => {
  render(<Form dirty />);
  fireEvent.click(screen.getByText("제목 닫기"));
  fireEvent.click(screen.getByText("제목 저장"));
  expect(push.mock.calls).toEqual([["닫기"], ["저장 뒤 이동"]]);
});

describe("관리자 틀", () => {
  function renderLayout() {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <DashboardLayout>
          <Form dirty />
        </DashboardLayout>
      </QueryClientProvider>,
    );
  }

  it("메뉴 검색으로 옮길 때 묻는다", async () => {
    const user = userEvent.setup();
    renderLayout();
    await user.type(screen.getByRole("combobox", { name: "메뉴 검색" }), "피드백{Enter}");
    await user.click(await screen.findByRole("button", { name: "저장하지 않기" }));
    await waitFor(() => expect(push.mock.calls).toEqual([["/feedback"]]));
  });

  it("로그아웃은 서버를 부르기 전에 묻는다", async () => {
    const user = userEvent.setup();
    renderLayout();
    await user.click(screen.getByRole("button", { name: "관리자 계정 메뉴" }));
    await user.click(await screen.findByRole("menuitem", { name: "로그아웃" }));
    expect(await screen.findByRole("alertdialog")).toBeInTheDocument();
    expect(logout).not.toHaveBeenCalled();
    await user.click(discard());
    await waitFor(() => expect(push.mock.calls).toEqual([["/login"]]));
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it("모바일 메뉴의 링크도 묻고, 고르면 그 화면으로 간다", async () => {
    const user = userEvent.setup();
    renderLayout();
    await user.click(screen.getByRole("button", { name: "관리자 메뉴 열기" }));
    const menu = await screen.findByRole("dialog", { name: "관리자 메뉴" });
    await user.click(within(menu).getByRole("link", { name: "피드백" }));
    await user.click(await screen.findByRole("button", { name: "저장하지 않기" }));
    await waitFor(() => expect(push.mock.calls).toEqual([["/feedback"]]));
  });

  it("계정 메뉴 링크는 묻는 동안 메뉴가 닫혀 사라져도 그 화면으로 간다", async () => {
    const user = userEvent.setup();
    renderLayout();
    await user.click(screen.getByRole("button", { name: "관리자 계정 메뉴" }));
    await user.click(await screen.findByRole("menuitem", { name: "관리자 계정" }));
    await user.click(await screen.findByRole("button", { name: "저장하지 않기" }));
    await waitFor(() => expect(push.mock.calls).toEqual([["/settings"]]));
  });
});
