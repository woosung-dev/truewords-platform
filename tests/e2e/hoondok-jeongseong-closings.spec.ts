import type { Page } from "@playwright/test";
import { expect, hoondokDayIso, signInWithGoogle, test } from "./hoondok-test";

// 정성 마치기 계정 저장 (API-HD-097~099) + 마친 정성 목록·상세 (DEC-PWA-037).

const headers = { "X-Requested-With": "XMLHttpRequest" };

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
  await signInWithGoogle(page, { name, email: `e2e-closings-${Date.now()}@example.com` });
  await expect(page).toHaveURL(/\/start$/);
  await page.getByRole("link", { name: "질문 없이 시작하기" }).click();
  await expect(page).toHaveURL(/^https?:\/\/[^/]+\/$/);
}

async function horizontalOverflow(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

test("일찍 마친 정성이 계정에 남고, 정원·마친 정성 목록·상세에서 다시 본다", async ({ page }) => {
  const errors = await collectConsoleErrors(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await signUp(page, "마치기");

  // 지난 날짜 시작은 서버가 막으므로 오늘 시작한 7일 정성을 "여기서 마치기"(그만하기 → 저장)로 마친다
  const created = await page.request.post("/api/backend/hoondok/me/jeongseong", {
    headers,
    data: { topic: "가정과 부부 · 감사해요", duration_days: 7, started_on: hoondokDayIso() },
  });
  expect(created.status()).toBe(201);
  const periodId = ((await created.json()) as { id: string }).id;

  await page.goto("/jeongseong/close");
  await expect(page.getByRole("heading", { name: "여기서 정성을 마쳐요" })).toBeVisible();
  await expect(page.getByText("내 계정에 남아요", { exact: true })).toBeVisible();
  await page.getByLabel(/지금 마음 한 줄/).fill("조급하던 마음이 조금 풀렸어요");

  const saved = page.waitForRequest(
    (request) => request.url().includes(`/hoondok/me/jeongseong/closings/${periodId}`) && request.method() === "PUT",
  );
  await page.getByRole("button", { name: "정성 마치기" }).click();
  // 마친 날은 서버가 채운다 — 화면은 보내지 않는다. 책갈피는 고르지 않는다(card_id 없음, D13)
  const body = (await saved).postDataJSON();
  expect(body).toEqual({ note: "조급하던 마음이 조금 풀렸어요", way: "keep" });
  await expect(page.getByRole("heading", { name: "정성을 여기서 마쳤어요" })).toBeVisible();
  await expect(page.getByRole("link", { name: "나의 정원 › 정성에 남겨 두었어요" })).toHaveAttribute(
    "href",
    "/garden/jeongseong",
  );
  // 새 마치기는 기기에 쓰지 않는다
  expect(await page.evaluate(() => window.localStorage.getItem("hoondok:jeongseong:closings"))).toBeNull();

  // 정원: 마친 것이 하나면 최근 줄만 있고 목록 입구("마친 정성 N개")는 없다
  await page.goto("/garden");
  const recent = page.getByRole("link", { name: /최근에 마친 정성/ });
  await expect(recent).toBeVisible();
  await expect(recent).toContainText("조급하던 마음이 조금 풀렸어요");
  await expect(page.getByRole("link", { name: /마친 정성 \d+개/ })).toHaveCount(0);

  await recent.click();
  await expect(page).toHaveURL(new RegExp(`/garden/jeongseong/${periodId}$`));
  await expect(page.getByRole("heading", { name: "7일 정성" })).toBeVisible();
  await expect(page.getByText(/에 시작 · .+에 마쳤어요/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "마치며 남긴 한 줄" })).toBeVisible();
  await expect(page.getByText("조급하던 마음이 조금 풀렸어요")).toBeVisible();
  // 고른 장이 없으면 "고른 한 장" 묶음을 두지 않는다
  await expect(page.getByRole("heading", { name: "고른 한 장" })).toHaveCount(0);
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

  await page.goto("/garden/jeongseong");
  await expect(page.getByText("마친 정성이 최근 순으로 남아요.")).toBeVisible();
  const year = page.getByRole("button", { name: new RegExp(`${hoondokDayIso().slice(0, 4)}년`) });
  await expect(year).toHaveAttribute("aria-expanded", "true");
  await expect(year).toContainText("1개");
  await expect(page.getByRole("link", { name: /7일 정성/ })).toHaveAttribute("href", `/garden/jeongseong/${periodId}`);
  await year.click();
  await expect(year).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("link", { name: /7일 정성/ })).toHaveCount(0);
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

  await page.setViewportSize({ width: 1280, height: 900 });
  await year.click();
  await expect(page.getByRole("link", { name: /7일 정성/ })).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

  expect(errors).toEqual([]);
});

test("비로그인은 마친 정성 화면에서 내쫓지 않고 로그인 안내만 본다", async ({ page }) => {
  await page.goto("/garden/jeongseong");
  await expect(page).toHaveURL(/\/garden\/jeongseong$/);
  await expect(page.getByRole("heading", { name: "로그인하면 마친 정성을 볼 수 있어요" })).toBeVisible();
});
