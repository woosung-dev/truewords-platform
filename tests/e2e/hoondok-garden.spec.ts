import type { Page } from "@playwright/test";
import { expect, signInWithPassword, test } from "./hoondok-test";

// SCR-PWA-014 나의 정원 (PLAN-HD-002 W1-G). 시드 사용자로 훈독을 마친 뒤 주간 기록과 이동 경로를 확인한다.
// 플래그 ON 은 playwright.config webServer env 가 준다.
const SEED = { email: "hoondok@example.com", password: "test1234" } as const;

// 비로그인 방문의 `GET /hoondok/auth/me` 401 은 계약이다(API-HD-003) — hoondok.spec.ts 와 같은 필터를 쓴다.
const EXPECTED_401 = /status of 401/;
function isAnonymousAuthProbe(text: string, url: string) {
  return EXPECTED_401.test(text) && url.includes("/hoondok/auth/me");
}

async function collectConsoleErrors(page: Page) {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    if (isAnonymousAuthProbe(message.text(), message.location().url)) return;
    errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

async function login(page: Page) {
  await signInWithPassword(page, SEED);
  await expect(page).toHaveURL(/^https?:\/\/[^/]+\/$/);
}

async function overflow(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

test("로그인 → 오늘 완료 → 정원: 지난 주들(누적일·달력 없음)·정원 탭 활성 · 390/1280 넘침 0 · 콘솔 오류 0", async ({
  page,
}) => {
  const errors = await collectConsoleErrors(page);
  await login(page);

  // 시드 사용자는 재실행 시 이미 완료(409)일 수 있다 — 둘 다 "오늘 1회" 다
  const done = await page.request.post("/api/backend/hoondok/missions/read/complete", {
    headers: { "X-Requested-With": "XMLHttpRequest" },
  });
  expect([201, 409]).toContain(done.status());

  await page.goto("/garden");
  await expect(page.getByRole("heading", { name: "나의 정원", level: 1 })).toBeVisible();
  // 정원은 꽂힌 주를 "지난 주들"로 보인다. 누적일·빈 칸 달력·연속일은 두지 않는다(DEC-PWA-035)
  await expect(page.getByRole("heading", { name: "지난 주들" })).toBeVisible();
  await expect(page.locator(".gd-cal__grid")).toHaveCount(0);
  await expect(page.locator(".stats__n")).toHaveCount(0);
  await expect(page.locator("main").getByText(/연속/)).toHaveCount(0);

  await expect(page.getByRole("link", { name: /나의 정원/ })).toHaveAttribute("aria-current", "page");

  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.getByRole("heading", { name: "지난 주들" })).toBeVisible();
    expect(await overflow(page), `${width}px 가로 넘침`).toBeLessThanOrEqual(0);
  }

  expect(errors).toEqual([]);
});

test("비로그인 정원: 온보딩 안내만 보이고 기록·정성을 그리지 않는다", async ({ page }) => {
  await page.goto("/garden");
  await expect(page.getByRole("heading", { name: /로그인하면 훈독 기록과 정성을/ })).toBeVisible();
  await expect(page.getByRole("link", { name: "로그인하고 기록 보기" })).toHaveAttribute(
    "href",
    "/onboarding?returnTo=%2Fgarden",
  );
  await expect(page.locator(".gd-cal__grid")).toHaveCount(0);
  await expect(page.locator(".stats")).toHaveCount(0);
  // 읽기 화면은 열어 두고 행동에서만 온보딩으로 보낸다 — 자동 리다이렉트가 없어야 한다
  await expect(page).toHaveURL(/\/garden$/);
});

test("정원에서 책장·모음·내 카드로 직접 들어가고 상단에서 설정을 연다", async ({ page }) => {
  await login(page);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const label of ["책장", "모음", "내 카드"]) {
    await page.goto("/garden");
    await page.getByRole("navigation", { name: "말씀 카드 바로가기" }).getByRole("link", { name: label }).click();
    await expect(page.getByRole("tab", { name: new RegExp(`^${label}`) })).toHaveAttribute("aria-selected", "true");
  }
  await page.goto("/garden");
  await page.getByRole("link", { name: "설정", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "설정" })).toBeVisible();
  await page.getByRole("button", { name: /계정 관리/ }).click();
  await expect(page.getByRole("dialog", { name: "계정 관리" }).getByRole("button", { name: "로그아웃" })).toBeVisible();
});
