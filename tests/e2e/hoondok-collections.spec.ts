import type { Page } from "@playwright/test";
import { expect, signInWithGoogle, test } from "./hoondok-test";

// 나만의 모음 (API-HD-100~106, D-1·D-3·D-4). 모음 탭에서 기본 모음을 보고, 새 모음을 만들어 이름을 바꾸고 지운다.

// 비로그인 방문의 `GET /hoondok/auth/me` 401 은 계약이다(API-HD-003) — 이 한 건만 제외한다.
const EXPECTED_401 = /status of 401/;

async function collectConsoleErrors(page: Page) {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    if (EXPECTED_401.test(message.text()) && message.location().url.includes("/hoondok/auth/me")) return;
    errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

async function signUp(page: Page, name: string) {
  await signInWithGoogle(page, { name, email: `e2e-collections-${Date.now()}@example.com` });
  await expect(page).toHaveURL(/^https?:\/\/[^/]+\/$/);
}

async function horizontalOverflow(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

test("모음 탭에 기본 모음이 있고, 새 모음을 만들어 이름을 바꾸고 지운다", async ({ page }) => {
  const errors = await collectConsoleErrors(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await signUp(page, "모음");

  await page.goto("/bookmarks");
  await page.getByRole("tab", { name: "모음" }).click();
  await expect(page.getByRole("tab", { name: "모음" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText("내가 지은 이름으로 모아요.")).toBeVisible();
  // 처음 상태: 기본 모음 하나 + 이름 예시
  const fallback = page.getByRole("link", { name: /다시 읽고 싶은 말씀/ });
  await expect(fallback).toBeVisible();
  await expect(page.getByText("모음을 더 만든다면 이런 이름은 어때요")).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

  // 기본 모음은 이름만 바꿀 수 있고 지울 수 없다
  await fallback.click();
  await expect(page.getByRole("heading", { name: "다시 읽고 싶은 말씀" })).toBeVisible();
  await expect(page.getByText("모음에서 빼도 말씀 카드는 책장에 그대로 있어요.")).toBeVisible();
  await page.getByRole("button", { name: "모음 이름 바꾸기·지우기" }).click();
  const menu = page.getByRole("dialog", { name: "다시 읽고 싶은 말씀" });
  await expect(menu.getByRole("button", { name: "이름 바꾸기" })).toBeVisible();
  await expect(menu.getByRole("button", { name: "모음 지우기" })).toHaveCount(0);
  await menu.getByRole("button", { name: "닫기" }).click();

  // 새 모음 만들기
  await page.goto("/bookmarks?filter=collections");
  await page.getByRole("button", { name: "새 모음 만들기" }).click();
  const create = page.getByRole("dialog", { name: "새 모음 만들기" });
  await create.getByLabel("모음 이름").fill("  아침에 읽는 말씀  ");
  await create.getByRole("button", { name: "만들기" }).click();
  await expect(create).toHaveCount(0);
  const made = page.getByRole("link", { name: /아침에 읽는 말씀/ });
  await expect(made).toBeVisible();
  // 기본 모음이 맨 위
  await expect(page.locator(".bkc-item__name").first()).toHaveText("다시 읽고 싶은 말씀");

  // 이름 바꾸기
  await made.click();
  await expect(page).toHaveURL(/\/bookmarks\/collections\/[0-9a-f-]+$/);
  await expect(page.getByRole("heading", { name: "아침에 읽는 말씀" })).toBeVisible();
  await expect(page.getByText("아직 담은 말씀 카드가 없어요")).toBeVisible();
  await page.getByRole("button", { name: "모음 이름 바꾸기·지우기" }).click();
  await page.getByRole("dialog", { name: "아침에 읽는 말씀" }).getByRole("button", { name: "이름 바꾸기" }).click();
  const rename = page.getByRole("dialog", { name: "모음 이름 바꾸기" });
  await rename.getByLabel("모음 이름").fill("저녁에 읽는 말씀");
  await rename.getByRole("button", { name: "바꾸기" }).click();
  await expect(page.getByRole("heading", { name: "저녁에 읽는 말씀" })).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

  // 지우기 → 목록으로 돌아가고 기본 모음만 남는다
  await page.getByRole("button", { name: "모음 이름 바꾸기·지우기" }).click();
  await page.getByRole("dialog", { name: "저녁에 읽는 말씀" }).getByRole("button", { name: "모음 지우기" }).click();
  const confirm = page.getByRole("dialog", { name: "이 모음을 지울까요?" });
  await confirm.getByRole("button", { name: "모음 지우기" }).click();
  await expect(page).toHaveURL(/\/bookmarks\?filter=collections$/);
  await expect(page.getByRole("link", { name: /저녁에 읽는 말씀/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /다시 읽고 싶은 말씀/ })).toBeVisible();

  expect(errors).toEqual([]);
});

test("PC 모음은 목록과 본문을 함께 보여 주고, 뒤로 가기·새로고침 뒤에도 선택한 탭을 연다", async ({ page }) => {
  const errors = await collectConsoleErrors(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await signUp(page, "책장");
  await page.goto("/bookmarks?filter=shared");
  const tab = page.getByRole("tab", { name: "모음" });
  await tab.click();
  await expect(page).toHaveURL(/\/bookmarks\?filter=collections$/);
  const collections = page.getByRole("navigation", { name: "모음 목록" });
  const first = collections.getByRole("link", { name: /다시 읽고 싶은 말씀/ });
  const heading = page.getByRole("heading", { name: "다시 읽고 싶은 말씀" });
  await expect(first).toHaveAttribute("aria-current", "true");
  await expect(heading).toBeVisible();
  const left = await first.boundingBox();
  const right = await heading.boundingBox();
  expect(left && right && left.x + left.width < right.x).toBe(true);

  await first.click();
  await expect(page).toHaveURL(/\/bookmarks\/collections\/[0-9a-f-]+$/);
  await expect(collections).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(collections).toHaveCount(0);
  await expect(heading).toBeVisible();
  await page.setViewportSize({ width: 1024, height: 800 });
  await expect(collections).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

  await page.goBack();
  await expect(page).toHaveURL(/\/bookmarks\?filter=collections$/);
  await expect(tab).toHaveAttribute("aria-selected", "true");
  await page.reload();
  await expect(tab).toHaveAttribute("aria-selected", "true");
  await expect(heading).toBeVisible();
  expect(errors).toEqual([]);
});
