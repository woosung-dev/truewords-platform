// 왼쪽 메뉴: 훈독 운영의 하위 묶음은 누른 것과 지금 화면이 든 것만 펼친다

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

let pathname = "/dashboard";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));

import { NavPrefsProvider } from "@/components/nav/nav-prefs";
import { SidebarNav } from "@/components/nav/sidebar-nav";

function renderNav(at: string) {
  pathname = at;
  return render(
    <NavPrefsProvider>
      <SidebarNav />
    </NavPrefsProvider>,
  );
}

const subgroup = (name: string) => screen.getByRole("button", { name });
const link = (name: string) => screen.queryByRole("link", { name });

beforeEach(() => {
  localStorage.clear();
});

it("처음에는 하위 묶음 네 개만 보이고 다른 그룹은 그대로 펼쳐져 있다", () => {
  renderNav("/dashboard");
  for (const name of ["훈독 편성", "소식·정성", "사용자 글", "책·서고"]) {
    expect(subgroup(name)).toHaveAttribute("aria-expanded", "false");
  }
  expect(link("공지사항")).toBeNull();
  expect(link("검색 분석")).toBeInTheDocument();
});

it("묶음을 누르면 펼치고, 다른 묶음을 누르면 앞의 묶음은 접는다", async () => {
  const user = userEvent.setup();
  renderNav("/dashboard");
  await user.click(subgroup("소식·정성"));
  expect(link("공지사항")).toHaveAttribute("href", "/hoondok/notices");
  await user.click(subgroup("책·서고"));
  expect(link("공지사항")).toBeNull();
  expect(link("서고 분류")).toBeInTheDocument();
  await user.click(subgroup("책·서고"));
  expect(link("서고 분류")).toBeNull();
});

it("지금 화면이 든 묶음은 늘 펼치고 접히지 않는다", async () => {
  const user = userEvent.setup();
  renderNav("/hoondok/notices/new");
  expect(link("공지사항")).toHaveAttribute("aria-current", "page");
  await user.click(subgroup("소식·정성"));
  expect(link("공지사항")).toBeInTheDocument();
  await user.click(subgroup("사용자 글"));
  expect(link("공지사항")).toBeInTheDocument();
  expect(link("사용자 문의")).toBeInTheDocument();
});

it("펼친 묶음은 이 브라우저에 남고, 하위 묶음이 없던 때의 저장값도 읽는다", async () => {
  localStorage.setItem(
    "admin-nav:v1",
    JSON.stringify({ favorites: ["/hoondok/rights"], collapsed: ["system"], recent: [] }),
  );
  const user = userEvent.setup();
  const first = renderNav("/dashboard");
  expect(link("훈독 권리")).toBeInTheDocument();
  expect(link("감사 로그")).toBeNull();
  await user.click(subgroup("훈독 편성"));
  first.unmount();
  renderNav("/dashboard");
  expect(link("홈 배경")).toBeInTheDocument();
});

it("전체 접기와 전체 펼치기는 하위 묶음에도 적용한다", async () => {
  const user = userEvent.setup();
  renderNav("/dashboard");
  await user.click(subgroup("전체 접기"));
  await user.click(subgroup("전체 펼치기"));
  for (const name of ["홈 배경", "공지사항", "사용자 문의", "서고 분류", "감사 로그"]) {
    expect(link(name)).toBeInTheDocument();
  }
  // 모두 펼친 뒤 하나를 접으면 그 묶음만 접힌다
  await user.click(subgroup("소식·정성"));
  expect(link("공지사항")).toBeNull();
  expect(link("서고 분류")).toBeInTheDocument();
  await user.click(subgroup("전체 접기"));
  await user.click(subgroup("훈독 운영"));
  expect(link("서고 분류")).toBeNull();
});
