import type { Page } from "@playwright/test";
import { expect, signInWithGoogle, test } from "./hoondok-test";

// 맞춤 말씀 앱 안 화면: 비로그인 로그인 안내 → 가입 직후 질문 흐름(두 가지) → 홈 오늘의 책갈피 판 아래 한 줄 → 관심사 바꾸기.
// 관심 주제·요즘 마음은 계정(API-HD-093)에 저장하고 카드는 기기에서 고른다(카드 목록은 시드 3장, topic "감사").
const PERSONALIZATION = "/api/backend/hoondok/me/personalization";
const LEGACY_KEY = "hoondok:personal:answers";

async function signUp(page: Page, name: string) {
  await signInWithGoogle(page, { name, email: `e2e-personal-${Date.now()}-${Math.random()}@example.com` });
  await expect(page).toHaveURL(/\/start$/);
}

async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(
    0,
  );
}

async function accountAnswers(page: Page) {
  const response = await page.request.get(PERSONALIZATION);
  expect(response.status()).toBe(200);
  return (await response.json()) as { interests: string[]; moods: string[]; updated_at: string | null };
}

test("비로그인: 홈은 공통 책갈피 + 로그인 한 줄, 고르는 화면은 로그인 안내이고 '마음 한 장'은 없다", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const personalCalls: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/me/personalization")) personalCalls.push(request.url());
  });

  await page.goto("/");
  await expect(page.getByRole("heading", { level: 2, name: "오늘의 책갈피" })).toBeVisible();
  await expect(page.getByText("로그인하면 나에게 맞춘 책갈피를 받아요")).toBeVisible();
  const login = page.getByRole("link", { name: "로그인하고 나에게 맞춘 책갈피 받기" });
  await expect(login).toHaveAttribute("href", "/onboarding?returnTo=%2F");
  expect((await login.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  await expect(page.getByRole("link", { name: "관심 주제 고르기" })).toHaveCount(0);
  await noOverflow(page);

  await page.goto("/start");
  await expect(page.getByRole("link", { name: "로그인하고 시작하기" })).toHaveAttribute(
    "href",
    "/onboarding?returnTo=%2Fstart",
  );
  await expect(page.getByRole("button", { name: "시작하기" })).toHaveCount(0);

  await page.goto("/garden/interests");
  await expect(page.getByRole("link", { name: "로그인하고 고르기" })).toHaveAttribute(
    "href",
    "/onboarding?returnTo=%2Fgarden%2Finterests",
  );
  await expect(page.getByRole("button", { name: "가정과 부부" })).toHaveCount(0);

  await page.goto("/garden");
  await expect(page.getByRole("link", { name: /관심사와 마음/ })).toContainText("로그인하면 고를 수 있어요");
  await expect(page.getByText("마음 한 장")).toHaveCount(0);

  await page.goto("/pray");
  await expect(page).toHaveURL(/^https?:\/\/[^/]+\/$/);

  expect(personalCalls).toEqual([]);
});

test("질문 없이 시작하면 홈 책갈피 아래 '고르기' 줄이 질문 흐름으로 이어진다", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signUp(page, "건너뛴식구");
  await page.getByRole("link", { name: "질문 없이 시작하기" }).click();
  await expect(page).toHaveURL(/^https?:\/\/[^/]+\/$/);
  await expect(page.getByRole("heading", { level: 2, name: "오늘의 책갈피" })).toBeVisible();
  await expect(page.getByRole("link", { name: /나의 책갈피/ })).toHaveAttribute("href", "/bookmarks");
  await expect(page.getByText("관심 주제를 고르면 맞춘 장이 꽂혀요")).toBeVisible();
  const pick = page.getByRole("link", { name: "관심 주제 고르기" });
  await expect(pick).toHaveAttribute("href", "/start");
  expect((await pick.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  await noOverflow(page);
});

test("두 가지를 고르면 계정에 저장되고(기기에는 없음) 홈 책갈피에 까닭 줄이 붙고, 바꾸기도 계정에 쓴다", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await signUp(page, "고른식구");
  await page.getByRole("button", { name: "시작하기" }).click();
  await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuetext", "질문 2개 중 1번째");
  await page.getByRole("checkbox", { name: /가정과 부부/ }).click();
  await page.getByRole("button", { name: "다음" }).click();
  await expect(page.getByRole("checkbox", { name: "많이 힘들어요" })).toHaveCount(0);
  await page.getByRole("checkbox", { name: "감사해요" }).click();
  await page.getByRole("button", { name: "첫 말씀 보기" }).click();
  await expect(page.getByText("앱이 고른 원문 단락이에요. 공식 해설이나 지금 하신 말씀은 아니에요.")).toBeVisible();
  expect(await accountAnswers(page)).toMatchObject({ interests: ["family"], moods: ["thankful"] });
  expect(await page.evaluate((key) => localStorage.getItem(key), LEGACY_KEY)).toBeNull();

  await page.getByRole("link", { name: "오늘 훈독으로" }).click();
  await expect(page).toHaveURL(/^https?:\/\/[^/]+\/$/);
  // 홈: 맞춘 카드 + 고른 이름을 인용한 까닭 한 줄 + 바꾸기(44px)
  await expect(page.getByText(/고르셔서 꽂아 둔 장이에요/)).toBeVisible();
  await expect(page.getByText("관심 주제를 고르면 맞춘 장이 꽂혀요")).toHaveCount(0);
  const change = page.getByRole("link", { name: "관심사와 마음 바꾸기" });
  expect((await change.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  await noOverflow(page);

  // 관심사와 마음: 위기 선택지 없음 · 저장은 계정에
  await change.click();
  await expect(page).toHaveURL(/\/garden\/interests$/);
  await expect(page.getByText("고른 답은 계정에 저장돼요")).toBeVisible();
  await expect(page.getByRole("button", { name: /많이 힘들어요/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "가정과 부부" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "지쳤어요" }).click();
  await page.getByRole("button", { name: "저장" }).click();
  await expect(page.getByRole("status").filter({ hasText: "저장했어요" })).toBeVisible();
  expect((await accountAnswers(page)).moods).toEqual(["thankful", "tired"]);
  expect(await page.evaluate((key) => localStorage.getItem(key), LEGACY_KEY)).toBeNull();
  await noOverflow(page);
});

test("가입 전 이 기기에 남은 예전 답은 새 계정으로 한 번 옮기고 기기 키를 지운다", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(
    (key) =>
      localStorage.setItem(
        key,
        JSON.stringify({ interests: ["prayer"], moods: ["joy"], readingTime: "dawn", readingLength: "short" }),
      ),
    LEGACY_KEY,
  );
  await signUp(page, "옮긴식구");
  // 환영 화면은 계정 값을 읽은 뒤에 나온다 — 그때 이미 옮겨져 있다
  await expect(page.getByRole("button", { name: "시작하기" })).toBeVisible();
  await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), LEGACY_KEY)).toBeNull();
  const saved = await accountAnswers(page);
  expect(saved).toMatchObject({ interests: ["prayer"], moods: ["joy"] });
  expect(saved.updated_at).not.toBeNull();
  // 읽는 때·길이는 서버에 가지 않는다
  expect(Object.keys(saved).sort()).toEqual(["interests", "moods", "updated_at"]);
});
