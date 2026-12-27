import type { Page } from "@playwright/test";
import { expect, signInWithGoogle, test } from "./hoondok-test";

// 훈독을 마치고 남긴 카드 (API-HD-107~112). 내 카드 탭의 빈 상태를 보고,
// 오늘 편성 글이 있을 때만 마친 기록·카드를 API 로 만들어 내 카드 → 시트 → 모음에 담기 → 모음 상세를 확인한다.
// e2e 시드(seed_hoondok_*)에는 오늘 편성(ai-daily)이 없다 — 편성이 있는 개발 DB 에서만 두 번째 테스트가 돈다.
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

async function signUp(page: Page) {
  await signInWithGoogle(page, {
    name: "내카드",
    email: `e2e-my-cards-${Date.now()}@example.com`,
    returnTo: "/bookmarks",
  });
  await expect(page).toHaveURL(/\/bookmarks$/);
  await page.goto("/bookmarks?filter=shared");
}

async function overflow(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

test("내 카드: 새 계정은 빈 상태와 오늘의 말씀 카드 입구, 390/1280 넘침 0", async ({ page }) => {
  const errors = await collectConsoleErrors(page);
  await signUp(page);
  await expect(page.getByRole("tab", { name: "내 카드" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText("아직 남은 카드가 없어요")).toBeVisible();
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await overflow(page)).toBe(0);
  }
  expect(errors).toEqual([]);
});

test("내 카드에서 긴 구절의 출처가 잘리지 않고 목록과 상세에 원문이 남는다", async ({ page }) => {
  const errors = await collectConsoleErrors(page);
  const paragraph = "마음을 기울여 듣는 연습을 해 봅니다. ".repeat(100).slice(0, 2000);
  const items = [paragraph.slice(0, 127), paragraph].map((sentence, index) => ({
    record_id: `a12c214b-0f6c-4433-808f-7ed52a30f7e${index}`,
    sentence,
    source_label: `예시 말씀 ${index + 1}권`,
    work_title: "예시 말씀",
    open_date: "2026-12-18",
    kept_at: "2026-12-18T10:00:00Z",
    shared_at: null,
    include_vow: false,
    vow: null,
    collection_ids: [],
  }));
  await page.route("**/api/backend/hoondok/me/meditate/record/cards", (route) => route.fulfill({ json: { items } }));
  await page.setViewportSize({ width: 1440, height: 940 });
  await signUp(page);
  const gallery = page.getByRole("tabpanel");
  const cards = gallery.getByRole("button", { name: /훈독 카드, 아직 보내지 않음/ });
  await expect(cards).toHaveCount(2);
  await page.evaluate(() => document.fonts.ready);
  const photo = cards.first().locator(".pc");
  const foot = await photo.locator(".pc__foot").boundingBox();
  const frame = await photo.boundingBox();
  expect(frame && foot && foot.y + foot.height <= frame.y + frame.height).toBe(true);
  await expect(cards.last()).toContainText("예시 말씀 2권");
  await gallery.getByRole("button", { name: "목록으로 보기" }).click();
  await expect(cards.last().locator(".bks-gal__q")).toHaveText(paragraph);
  await cards.last().click();
  const dialog = page.getByRole("dialog", { name: "훈독 카드" });
  await expect(dialog.locator(".pc__text")).toHaveText(paragraph);
  await dialog.getByText("예시 말씀 2권").scrollIntoViewIfNeeded();
  await expect(dialog.getByText("예시 말씀 2권")).toBeInViewport();
  const close = dialog.getByRole("button", { name: "닫기" });
  await expect(close).toBeInViewport();
  await close.click();
  await expect(dialog).toHaveCount(0);
  expect(await overflow(page)).toBe(0);
  expect(errors).toEqual([]);
});

test("내 카드: 마치고 남긴 훈독 카드를 시트로 열어 모음에 담고, 모음 상세에서 함께 본다", async ({ page }) => {
  const errors = await collectConsoleErrors(page);
  await signUp(page);

  const todayResponse = await page.request.get("/api/backend/hoondok/ai-daily/today");
  expect(todayResponse.status()).toBe(200);
  const today = (await todayResponse.json()) as { id: string; content: { key_sentence: string } } | null;
  test.skip(today === null, "오늘 편성이 없는 DB(e2e 시드)에서는 마친 기록을 만들 수 없다");
  if (!today) return;

  const saved = await page.request.put("/api/backend/hoondok/me/meditate/record", {
    headers,
    data: {
      content_id: today.id,
      source: "user",
      progress: {
        v: 2,
        at: 4,
        short: true,
        completed: [1, 4],
        skipped: [],
        choice: { find: null, act: null },
        lines: { find: "", act: "" },
        prayed: true,
        finished: true,
        marks: [],
      },
    },
  });
  expect(saved.status()).toBe(200);
  const kept = await page.request.put("/api/backend/hoondok/me/meditate/record/card", {
    headers,
    data: { content_id: today.id, sentence: today.content.key_sentence, include_vow: false },
  });
  // 핵심 문장이 원문과 맞지 않는 날(quote_ok=false)은 서버가 422 로 막는다 — 그날은 확인할 카드가 없다
  test.skip(kept.status() === 422, "오늘 핵심 문장을 카드로 남길 수 없는 날");
  expect(kept.status()).toBe(200);

  await page.reload();
  const card = page.getByRole("button", { name: /훈독 카드, 아직 보내지 않음/ });
  await expect(card).toBeVisible();
  await page.getByRole("button", { name: /보낸 카드\s*0/ }).click();
  await expect(page.getByText("아직 보낸 카드가 없어요.")).toBeVisible();
  await page.getByRole("button", { name: /아직 안 보낸 카드\s*1/ }).click();

  await card.click();
  const sheet = page.getByRole("dialog", { name: "훈독 카드" });
  await expect(sheet.getByRole("button", { name: "보내기" })).toBeVisible();
  await sheet.getByRole("button", { name: "모음에 담기" }).click();
  const collect = page.getByRole("dialog", { name: "모음에 담기" });
  await expect(collect.getByRole("checkbox", { name: /다시 읽고 싶은 말씀/ })).toBeChecked();
  await collect.getByRole("button", { name: "담기" }).click();
  await expect(collect).toHaveCount(0);

  await page.goto("/bookmarks?filter=collections");
  await page.getByRole("link", { name: /다시 읽고 싶은 말씀/ }).click();
  await expect(page.getByText("모음에서 빼도 말씀 카드는 책장에, 훈독 카드는 내 카드에 그대로 있어요.")).toBeVisible();
  const collected = page.getByRole("main").getByRole("listitem");
  await expect(collected).toHaveCount(1);
  await expect(collected).toContainText(today.content.key_sentence);
  await expect(collected.getByText(/훈독$/)).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  expect(errors).toEqual([]);
});
