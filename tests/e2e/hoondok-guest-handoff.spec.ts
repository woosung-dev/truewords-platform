import type { Page } from "@playwright/test";
import { expect, signInWithGoogle, signInWithGoogleApi, test } from "./hoondok-test";

// 로그인 전에 남긴 값(관심사·최근 검색·마음 한 장 한 줄)은 새로 가입할 때만 그 계정으로 옮긴다.
// 이미 있는 계정으로 로그인하면 섞이지 않게 올리지 않고 이 기기·이 탭에서 지운다(identity device-owner).
const XHR = { "X-Requested-With": "XMLHttpRequest" };

/** 로그인 전 화면 동작은 계정 API(/hoondok/me/*)를 부르지 않는다 */
function watchAccountCalls(page: Page): string[] {
  const calls: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/backend/hoondok/me/")) calls.push(new URL(request.url()).pathname);
  });
  return calls;
}

async function guestSearch(page: Page, query: string) {
  await page.goto("/search");
  await page.getByRole("searchbox").fill(query);
  await page.getByRole("button", { name: "찾기" }).click();
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("hoondok:guest:search:recent"))).toContain(query);
}

async function guestKeys(page: Page): Promise<string[]> {
  return page.evaluate(() => Object.keys(sessionStorage).filter((key) => key.startsWith("hoondok:guest:")));
}

async function recentQueries(page: Page): Promise<string[]> {
  const response = await page.request.get("/api/backend/hoondok/me/recent-searches", { headers: XHR });
  expect(response.status()).toBe(200);
  return ((await response.json()) as { items: { query: string }[] }).items.map((item) => item.query);
}

test("비로그인으로 고른 관심사·최근 검색은 새로 가입하면 계정에 남아 새 브라우저에서도 보인다", async ({
  browser,
  page,
}) => {
  test.setTimeout(60_000);
  const accountCalls = watchAccountCalls(page);

  await page.goto("/garden/interests");
  await page.getByRole("button", { name: "가정과 부부" }).click();
  await page.getByRole("button", { name: "저장" }).click();
  await expect(page.getByRole("status").filter({ hasText: "저장했어요" })).toBeVisible();
  await guestSearch(page, "감사");
  expect(accountCalls).toEqual([]);

  // 새 가입이어도 기기에서 답을 이미 골랐으면 질문을 건너뛰고 홈으로 간다
  await signInWithGoogle(page, {
    name: "옮김식구",
    email: `e2e-handoff-new-${Date.now()}@example.com`,
    stopAtStart: true,
  });
  await expect(page).toHaveURL(/^https?:\/\/[^/]+\/$/);

  await expect.poll(() => recentQueries(page)).toEqual(["감사"]);
  await expect
    .poll(async () => {
      const response = await page.request.get("/api/backend/hoondok/me/personal", { headers: XHR });
      return ((await response.json()) as { interests: string[] }).interests;
    })
    .toEqual(["family"]);
  await expect.poll(() => guestKeys(page)).toEqual([]);

  // 같은 계정 쿠키만 옮긴 새 컨텍스트(기기 저장소 없음)
  const other = await browser.newContext({
    baseURL: test.info().project.use.baseURL,
    storageState: { cookies: await page.context().cookies(), origins: [] },
  });
  try {
    const fresh = await other.newPage();
    await fresh.goto("/garden/interests");
    await expect(fresh.getByRole("button", { name: "가정과 부부" })).toHaveAttribute("aria-pressed", "true");
    await fresh.goto("/search");
    await expect(fresh.getByRole("button", { name: "최근 검색 감사 지우기" })).toBeVisible();
  } finally {
    await other.close();
  }
});

test("비로그인으로 남긴 최근 검색·마음 한 장 한 줄은 이미 있는 계정으로 로그인하면 섞이지 않고 지워진다", async ({
  browser,
  page,
}) => {
  test.setTimeout(60_000);
  // 다른 브라우저에서 먼저 만든 계정 — 이 브라우저에는 주인 표시가 없다
  const setup = await browser.newContext({ baseURL: test.info().project.use.baseURL });
  let identity: { sub: string; email: string; name: string };
  try {
    const created = await signInWithGoogleApi(await setup.newPage(), {
      name: "있던식구",
      email: `e2e-handoff-old-${Date.now()}@example.com`,
    });
    expect(created.status).toBe("created");
    identity = { sub: created.sub, email: created.email, name: created.name };
  } finally {
    await setup.close();
  }

  const accountCalls = watchAccountCalls(page);
  await guestSearch(page, "감사");
  await page.goto("/pray");
  await page.getByRole("radio", { name: "감사해요" }).click();
  await page.getByRole("button", { name: "말씀 받기" }).click();
  await page.getByRole("button", { name: "한 줄 적기" }).click();
  const line = `손님 한 줄 ${Date.now()}`;
  await page.getByRole("textbox", { name: "내 메모" }).fill(line);
  await page.getByRole("button", { name: "다음" }).click();
  expect(await guestKeys(page)).toEqual(expect.arrayContaining(["hoondok:guest:search:recent", "hoondok:guest:pray"]));
  expect(accountCalls).toEqual([]);

  await signInWithGoogle(page, identity);
  await expect(page).toHaveURL(/^https?:\/\/[^/]+\/$/);
  // 로그인하자마자 이 탭 임시본이 지워진다
  expect(await guestKeys(page)).toEqual([]);

  await page.goto("/records/notes");
  await expect(page.getByText("마음 한 장에서 적은 한 줄이 여기에 모여요.")).toBeVisible();
  await expect(page.getByText(line)).toHaveCount(0);
  expect(await recentQueries(page)).toEqual([]);
  const pray = await page.request.get("/api/backend/hoondok/me/notes/pray", { headers: XHR });
  expect(((await pray.json()) as { items: unknown[] }).items).toEqual([]);
  expect(await guestKeys(page)).toEqual([]);
});
