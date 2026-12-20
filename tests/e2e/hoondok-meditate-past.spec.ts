import type { Page } from "@playwright/test";
import { expect, signInWithGoogle, test } from "./hoondok-test";

// 지난 훈독(/garden/past · /garden/past/{date}, API-HD-095·096). 새 계정으로 빈 상태를 보고,
// 오늘 편성 글이 있을 때만 네 단계를 마친 기록을 API 로 만들어 목록·하루 보기를 확인한다.
// e2e 시드(seed_hoondok_*)에는 오늘 편성(ai-daily)이 없다 — 편성이 있는 개발 DB 에서만 두 번째 테스트가 돈다.
// 기록 본문은 화면에만 그린다. 여기서도 로그로 찍지 않는다.
const headers = { "X-Requested-With": "XMLHttpRequest" };
const ACT_LINE = "점심에 어머니께 전화";

async function signUp(page: Page, returnTo: string) {
  await signInWithGoogle(page, { name: "지난훈독", email: `e2e-past-${Date.now()}@example.com`, returnTo });
  await expect(page).toHaveURL(new RegExp(`${returnTo}$`));
}

test("지난 훈독: 비로그인은 로그인 안내 · 새 계정은 빈 상태와 오늘 훈독 입구", async ({ page }) => {
  await page.goto("/garden/past");
  await expect(page.getByRole("heading", { name: "로그인하면 지난 훈독을 볼 수 있어요" })).toBeVisible();
  await expect(page.getByRole("link", { name: "시작하기" })).toHaveAttribute(
    "href",
    "/onboarding?returnTo=%2Fgarden%2Fpast",
  );
  // 읽기 화면은 자동으로 내쫓지 않는다
  await expect(page).toHaveURL(/\/garden\/past$/);

  // 하루 보기도 같다 — 로그인 뒤 그 날짜로 돌아오게 returnTo 를 싣는다
  await page.goto("/garden/past/2026-12-01");
  await expect(page.getByRole("heading", { name: "로그인하면 지난 훈독을 볼 수 있어요" })).toBeVisible();
  await expect(page.getByRole("link", { name: "시작하기" })).toHaveAttribute(
    "href",
    "/onboarding?returnTo=%2Fgarden%2Fpast%2F2026-12-01",
  );

  await signUp(page, "/garden/past");
  await expect(page.getByRole("heading", { name: "아직 남은 훈독이 없어요" })).toBeVisible();
  await expect(page.getByRole("link", { name: "오늘 훈독 하러 가기" })).toHaveAttribute("href", "/meditate");

  // 기록이 없는 날·잘못된 날짜는 안내만 보인다
  await page.goto("/garden/past/2026-12-01");
  await expect(page.getByRole("heading", { name: "이날 남은 훈독이 없어요" })).toBeVisible();
  await expect(page.getByRole("link", { name: "지난 훈독 목록" })).toHaveAttribute("href", "/garden/past");
  await page.goto("/garden/past/not-a-date");
  await expect(page.getByRole("heading", { name: "이날 남은 훈독이 없어요" })).toBeVisible();

  // 정원 "모아 보기" 의 입구 줄에서 들어온다
  await page.goto("/garden");
  await page
    .getByRole("main")
    .getByRole("link", { name: /^지난 훈독/ })
    .click();
  await expect(page).toHaveURL(/\/garden\/past$/);
});

test("지난 훈독: 오늘 네 단계를 마치면 목록에 그날이 나오고 하루 보기가 열린다", async ({ page }) => {
  await signUp(page, "/garden/past");

  const todayResponse = await page.request.get("/api/backend/hoondok/ai-daily/today");
  expect(todayResponse.status()).toBe(200);
  const today = (await todayResponse.json()) as { id: string; open_date: string } | null;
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
        short: false,
        completed: [1, 2, 3, 4],
        skipped: [],
        choice: { find: null, act: 3 },
        lines: { find: "", act: ACT_LINE },
        prayed: true,
        finished: true,
        marks: [],
      },
    },
  });
  expect(saved.status()).toBe(200);

  await page.goto("/garden/past");
  const row = page.locator(`a[href="/garden/past/${today.open_date}"]`);
  await expect(row).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "아직 남은 훈독이 없어요" })).toHaveCount(0);
  await expect(row).toContainText("실천 · 기도");

  await row.click();
  await expect(page).toHaveURL(new RegExp(`/garden/past/${today.open_date}$`));
  await expect(page.getByRole("heading", { name: "기도", level: 3 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "오늘 해 볼 작은 실천" })).toBeVisible();
  await expect(page.getByText(ACT_LINE)).toBeVisible();
  await expect(page.getByText("고른 답과 적은 글은 내 계정에 저장돼요.", { exact: true })).toBeVisible();

  // 뒤로 가면 목록으로 돌아온다
  await page.goBack();
  await expect(page).toHaveURL(/\/garden\/past$/);
  await expect(row).toHaveCount(1);
});
