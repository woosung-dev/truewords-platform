import { expect, hoondokDayIso, signInWithGoogleApi, test } from "./hoondok-test";

// 한 줄 기록 (API-HD-113~117 · ENT-HD-033 · SCR-PWA-035). 로그인한 사용자의 오늘의 한 줄은 계정에 남는다 —
// 기기 저장소 없이 쿠키만 가진 새 컨텍스트에서도 다시 보인다.
// 입력 칸은 네 단계 훈독 적용 단계에 있고 e2e 시드에는 오늘 편성(ai-daily)이 없으므로 저장은 API 로 한다.
const headers = { "X-Requested-With": "XMLHttpRequest" };

test("로그인해 적은 오늘의 한 줄이 계정에 남아 새 브라우저에서도 보인다", async ({ browser, page }) => {
  const { status } = await signInWithGoogleApi(page, { email: `e2e-notes-${Date.now()}@example.com`, name: "한줄" });
  expect(status).toBe("created");
  const text = `계정에 남는 한 줄 ${Date.now()}`;

  const saved = await page.request.put(`/api/backend/hoondok/me/notes/daily/${hoondokDayIso()}`, {
    headers,
    data: { text },
  });
  expect(saved.status()).toBe(200);

  // 같은 계정 쿠키만 옮긴 새 컨텍스트(기기 저장소 없음)
  const other = await browser.newContext({
    baseURL: test.info().project.use.baseURL,
    storageState: { cookies: await page.context().cookies(), origins: [] },
  });
  try {
    const fresh = await other.newPage();
    // 나의 한 줄(SCR-PWA-035)에서 다시 본다
    await fresh.goto("/records/notes");
    await expect(fresh.getByText(text)).toBeVisible();
  } finally {
    await other.close();
  }
});
