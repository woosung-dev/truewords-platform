import type { Page } from "@playwright/test";
import { expect, signInWithGoogle, test } from "./hoondok-test";

// 맞춤 말씀 앱 안 화면: 가입 직후 홈 → 홈 이번 주 말씀 카드 한 줄 → (안 골랐으면 정원 맨 아래 안내) → 설정에서 관심사 바꾸기.
// 로그인 상태라 답은 계정(API-HD-127 PUT)에 저장하고 카드는 기기에서 고른다(카드 목록은 시드 3장, topic "감사").
// 선택값은 계정 저장 요청 본문에만 실리고 주소나 다른 요청에는 실리지 않는다.
// 정적 경로(/family 등)와 겹치지 않게 쿼리·조각과 요청 본문만 본다
const SELECTION = /family|tired|thankful|interests|moods/;
function isPersonalSave(url: string, method: string): boolean {
  return method === "PUT" && new URL(url).pathname.endsWith("/hoondok/me/personal");
}
function carriesSelection(url: string, body: string | null, method: string): boolean {
  const { search, hash } = new URL(url);
  if (SELECTION.test(search + hash)) return true;
  return !isPersonalSave(url, method) && SELECTION.test(body ?? "");
}

async function signUp(page: Page, name: string) {
  await signInWithGoogle(page, { name, email: `e2e-personal-${Date.now()}@example.com` });
  // 가입 직후에는 질문 없이 바로 홈으로 간다
  await expect(page).toHaveURL(/^https?:\/\/[^/]+\/$/);
}

async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(
    0,
  );
}

test("가입 직후 홈은 이번 주 말씀 카드 한 줄이고, 고르기 안내는 정원 맨 아래 한 줄이다", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signUp(page, "건너뛴식구");
  const line = page.locator(".wk-line");
  await expect(line).toContainText("이번 주 말씀 카드");
  await expect(line).toHaveAttribute("href", "/bookmark");
  await noOverflow(page);
  await page.goto("/garden");
  await expect(page.getByRole("link", { name: /관심사와 마음을 아직 고르지 않았어요/ })).toHaveAttribute(
    "href",
    "/settings",
  );
  await noOverflow(page);
});

test("관심사와 마음을 고르면 계정에 저장되고, 홈에는 이번 주 말씀 카드 한 줄만 놓인다", async ({ page }) => {
  test.setTimeout(60_000);
  const leaks: string[] = [];
  page.on("request", (request) => {
    if (carriesSelection(request.url(), request.postData(), request.method())) leaks.push(request.url());
  });
  await signUp(page, "고른식구");
  // 홈: 이번 주 말씀 카드 한 줄. 까닭 줄·바꾸기는 홈에 두지 않는다(설정 "나에게 맞추기")
  await expect(page.locator(".wk-line")).toContainText("이번 주 말씀 카드");
  await noOverflow(page);

  // 관심사와 마음: 위기 선택지 없음 · 저장은 계정에
  await page.goto("/settings");
  await page.getByRole("link", { name: /^관심사와 마음/ }).click();
  await expect(page).toHaveURL(/\/garden\/interests$/);
  await expect(page.getByRole("button", { name: /많이 힘들어요/ })).toHaveCount(0);
  await page.getByRole("button", { name: "가정과 부부" }).click();
  await expect(page.getByRole("button", { name: "가정과 부부" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "감사해요" }).click();
  await page.getByRole("button", { name: "지쳤어요" }).click();
  await expect(page.getByText("고른 답은 내 계정에 남아요")).toBeVisible();
  // 고친 답이 실린 요청만 기다린다
  const saved = page.waitForResponse(
    (response) =>
      isPersonalSave(response.url(), response.request().method()) &&
      (response.request().postData() ?? "").includes('"tired"') &&
      response.ok(),
  );
  await page.getByRole("button", { name: "저장" }).click();
  await expect(page.getByRole("status").filter({ hasText: "저장했어요" })).toBeVisible();
  const stored = await (await saved).json();
  expect(stored.moods).toEqual(["thankful", "tired"]);
  // 로그인 상태에서는 기기 원본 키를 두지 않는다
  expect(await page.evaluate(() => localStorage.getItem("hoondok:personal:answers"))).toBeNull();
  await noOverflow(page);

  // 선택값을 주소와 계정 저장 밖의 요청에 싣지 않는다
  expect(leaks).toEqual([]);
});
