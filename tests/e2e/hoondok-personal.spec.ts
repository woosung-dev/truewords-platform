import type { Page } from "@playwright/test";
import { expect, signInWithGoogle, test } from "./hoondok-test";

// 맞춤 말씀 앱 안 화면: 가입 직후 질문 흐름 → 홈 오늘의 책갈피 판 아래 한 줄(고르기 / 까닭·바꾸기) → 관심사 바꾸기.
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
  await expect(page).toHaveURL(/\/start$/);
}

async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(
    0,
  );
}

test("질문 없이 시작하면 홈 책갈피 아래 '고르기' 줄이 질문 흐름으로 이어진다", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signUp(page, "건너뛴식구");
  await page.getByRole("link", { name: "질문 없이 시작하기" }).click();
  await expect(page).toHaveURL(/^https?:\/\/[^/]+\/$/);
  await expect(page.getByRole("heading", { level: 2, name: "오늘의 책갈피" })).toBeVisible();
  await expect(page.getByRole("link", { name: /나의 책갈피/ })).toHaveAttribute("href", "/bookmarks");
  await expect(page.getByText("관심 주제를 고르면 내일 책갈피부터 맞춘 장이 꽂혀요")).toBeVisible();
  const pick = page.getByRole("link", { name: "관심 주제 고르기" });
  await expect(pick).toHaveAttribute("href", "/start");
  expect((await pick.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  await noOverflow(page);
});

test("고르고 시작하면 홈 책갈피에 까닭 줄이 붙고, 바꾸기에서 고친 답이 계정에 저장된다", async ({ page }) => {
  test.setTimeout(60_000);
  const leaks: string[] = [];
  page.on("request", (request) => {
    if (carriesSelection(request.url(), request.postData(), request.method())) leaks.push(request.url());
  });
  await signUp(page, "고른식구");
  await page.getByRole("button", { name: "시작하기" }).click();
  await page.getByRole("checkbox", { name: /가정과 부부/ }).click();
  await page.getByRole("button", { name: "다음" }).click();
  await page.getByRole("checkbox", { name: "감사해요" }).click();
  await page.getByRole("button", { name: "다음" }).click();
  await page.getByRole("button", { name: "첫 말씀 보기" }).click();
  await expect(page.getByText("앱이 고른 원문 단락이에요. 공식 해설이나 지금 하신 말씀은 아니에요.")).toBeVisible();
  await page.getByRole("link", { name: "오늘 훈독으로" }).click();
  await expect(page).toHaveURL(/^https?:\/\/[^/]+\/$/);

  // 홈: 맞춘 카드 + 고른 이름을 인용한 까닭 한 줄 + 바꾸기(44px)
  await expect(page.getByText(/고르셔서 꽂아 둔 장이에요/)).toBeVisible();
  await expect(page.getByText("관심 주제를 고르면 내일 책갈피부터 맞춘 장이 꽂혀요")).toHaveCount(0);
  const change = page.getByRole("link", { name: "관심사와 마음 바꾸기" });
  expect((await change.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  await noOverflow(page);

  // 관심사와 마음: 위기 선택지 없음 · 저장은 계정에
  await change.click();
  await expect(page).toHaveURL(/\/garden\/interests$/);
  await expect(page.getByRole("button", { name: /많이 힘들어요/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "가정과 부부" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "지쳤어요" }).click();
  await expect(page.getByText("고른 답은 내 계정에 남아요")).toBeVisible();
  // 질문 흐름에서 고른 답의 늦은 PUT(800ms 뒤 보내기·기기 답 올리기)이 먼저 올 수 있어 고친 답이 실린 요청만 기다린다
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
