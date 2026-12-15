import { expect, signInWithGoogleApi, test } from "./hoondok-test";

// 한 줄 기록 (API-HD-113~117 · ENT-HD-033 · SCR-PWA-035). 로그인한 사용자의 오늘의 한 줄은 계정에 남는다 —
// 기기 저장소 없이 쿠키만 가진 새 컨텍스트에서도 다시 보인다.
test("로그인해 적은 오늘의 한 줄이 계정에 남아 새 브라우저에서도 보인다", async ({ browser, page }) => {
  const { status } = await signInWithGoogleApi(page, { email: `e2e-notes-${Date.now()}@example.com`, name: "한줄" });
  expect(status).toBe("created");
  const text = `계정에 남는 한 줄 ${Date.now()}`;

  await page.goto("/read");
  await expect(page.getByText("내 계정에 남아요", { exact: true })).toBeVisible();
  const note = page.getByRole("textbox", { name: "오늘의 한 줄" });
  const saved = page.waitForResponse(
    (response) => response.url().includes("/hoondok/me/notes/daily/") && response.request().method() === "PUT",
  );
  await note.fill(text);
  expect((await saved).status()).toBe(200);
  await expect(page.getByTestId("note-saved")).toHaveText("저장됨");
  // 로그인 상태의 새 글은 기기에 쓰지 않는다
  expect(
    await page.evaluate(() => Object.keys(window.localStorage).filter((key) => key.startsWith("hoondok:note:"))),
  ).toEqual([]);

  // 같은 계정 쿠키만 옮긴 새 컨텍스트(기기 저장소 없음)
  const other = await browser.newContext({
    baseURL: test.info().project.use.baseURL,
    storageState: { cookies: await page.context().cookies(), origins: [] },
  });
  try {
    const fresh = await other.newPage();
    await fresh.goto("/read");
    await expect(fresh.getByRole("textbox", { name: "오늘의 한 줄" })).toHaveValue(text);

    // 나의 한 줄(SCR-PWA-035)에서 다시 본다
    await fresh.goto("/records/notes");
    await expect(fresh.getByText(text)).toBeVisible();
  } finally {
    await other.close();
  }
});
