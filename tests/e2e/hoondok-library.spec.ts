import { expect, signInWithGoogleApi, test } from "./hoondok-test";

const volume = "말씀선집 355권";
const wordsPath = `/words/${encodeURIComponent(volume)}`;
// 시드가 두 권을 `father_anthology` 로 묶는다 (apps/api/scripts/seed_hoondok_journey.py)
const workTitle = "문선명선생 말씀선집";
const seriesPath = "/library/father_anthology";
const headers = { "X-Requested-With": "XMLHttpRequest" };

async function signUp(page: import("@playwright/test").Page, prefix: string) {
  const { status } = await signInWithGoogleApi(page, { email: `${prefix}-${Date.now()}@example.com`, name: "서고" });
  expect(status).toBe("created");
}

for (const width of [375, 768, 1280]) {
  test(`말씀 실데이터 ${width}px: 서고 · 검색 · 원문`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const response = await page.goto("/library");
    expect(response?.status()).toBe(200);
    // 저작물 → 권 → 원문 3계층 (PLAN-HD-007)
    await page.getByRole("link", { name: `${workTitle} 원문 읽기`, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${seriesPath}$`));
    await expect(page.getByRole("link", { name: /^1권/ })).toBeVisible();
    await page.getByRole("link", { name: /355권/ }).click();
    await expect(page).toHaveURL(new RegExp(encodeURIComponent(volume)));
    await expect(page.getByText("미리보기 예시 데이터입니다")).toHaveCount(0);
    await page.goto("/search");
    await page.getByRole("searchbox").fill("감사");
    await page.getByRole("button", { name: "찾기" }).click();
    await expect(page.locator("main")).toContainText("합성 문장");
    await page.goto(wordsPath);
    await expect(page.locator("main")).toContainText("1번째 합성 문장");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(
      0,
    );
    // 공개 AI 요약이 없는 장은 "AI 요약" 도구와 "오늘 말씀 읽었습니다"를 보이지 않는다(시드 요약은 천성경에만 있다)
    await expect(page.getByRole("button", { name: "AI 요약" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /오늘 말씀 읽/ })).toHaveCount(0);
  });
}

test("요약이 있는 장: 오늘 말씀 읽었습니다 → 홈 말씀 읽기 완료", async ({ page }) => {
  // 시드 요약(천성경 E2E)은 본문 청크가 없어 원문을 읽을 수 없다 — 목록 응답만 이 권 1장(position 2)의 공개 요약 1건으로 바꾼다.
  // 읽음 기록과 홈 미션은 실제 경로 그대로다.
  await page.route(/\/api\/backend\/hoondok\/ai-summaries\?volume=/, (route) =>
    route.fulfill({
      json: [
        {
          id: "00000000-0000-5000-8000-000000000355",
          slug: "e2e-355-ch1",
          content_right_id: "00000000-0000-5000-8000-000000000356",
          work_title: workTitle,
          group_title: "제1편 감사의 길 · 1장 이웃을 듣는 마음",
          title: "이웃을 듣는 마음",
          lead: "E2E 합성 요약",
          position: 1,
          section_position: 2,
          book_series: "father_anthology",
        },
      ],
    }),
  );
  await page.goto(wordsPath);
  await expect(page.locator("main")).toContainText("1번째 합성 문장");
  // 그날 첫 기록 전에는 "오늘 말씀 읽었습니다" 한 번 누르기가 다음 구간보다 먼저다
  await page.getByRole("button", { name: "오늘 말씀 읽었습니다", exact: true }).click();
  await page.getByRole("button", { name: "이번엔 그냥 마칠게요" }).click();
  await page.goto("/");
  await expect(
    page
      .locator(".mission")
      .filter({ hasText: /말씀 (이어 )?읽기/ })
      .getByText("오늘 읽음"),
  ).toBeVisible();
});

test("공개 API: 기본 거부 · 검색 전용 · 목차 칸 구간 · 출처 직접 이동", async ({ request }) => {
  const library = await request.get("/api/backend/hoondok/library");
  expect(library.status()).toBe(200);
  const { items, works } = await library.json();
  // API-HD-014 확장 · 023 · 024 — 저작물 집계, 시리즈 404, 장 목차
  expect(works.find((work: { series: string }) => work.series === "father_anthology")).toMatchObject({
    allowed_count: 2,
    volume_count: 2,
  });
  const series = await request.get("/api/backend/hoondok/library/father_anthology");
  expect(series.status()).toBe(200);
  expect((await series.json()).volumes.map((item: { label: string }) => item.label)).toEqual(["1권", "355권"]);
  expect((await request.get("/api/backend/hoondok/library/없는시리즈")).status()).toBe(404);
  const sections = await request.get(`/api/backend/hoondok/sections/${encodeURIComponent(volume)}`);
  expect(sections.status()).toBe(200);
  expect((await sections.json()).sections).toHaveLength(3);
  expect(items.map((item: { volume: string }) => item.volume)).toContain(volume);
  expect(items.map((item: { volume: string }) => item.volume)).not.toContain("미승인 말씀");
  expect(items.map((item: { volume: string }) => item.volume)).not.toContain("철회 말씀");
  for (const denied of ["미승인 말씀", "철회 말씀", "검색전용 말씀"]) {
    expect((await request.get(`/api/backend/hoondok/words/${encodeURIComponent(denied)}`)).status()).toBe(404);
  }
  const first = await request.get(`/api/backend/hoondok${wordsPath}`);
  expect(first.status()).toBe(200);
  const firstPage = await first.json();
  // 구간은 목차 칸 경계에서 3청크 이하 — 칸 0~19 는 7구간(3·3·3·3·3·3·2), 칸 20~24 는 2구간(3·2)
  expect(firstPage.page_size).toBe(3);
  expect(firstPage.total_pages).toBe(9);
  expect([firstPage.section_part, firstPage.section_parts, firstPage.next_page_size]).toEqual([1, 7, 3]);
  expect(firstPage.chunks.map((chunk: { chunk_index: number }) => chunk.chunk_index)).toEqual([0, 1, 2]);
  const last = await request.get(`/api/backend/hoondok${wordsPath}?page=9`);
  const lastPage = await last.json();
  expect(lastPage.chunks.map((chunk: { chunk_index: number }) => chunk.chunk_index)).toEqual([23, 24]);
  expect(lastPage.next_page_size).toBeNull();
  const direct = await request.get(`/api/backend/hoondok${wordsPath}?chunk_id=${lastPage.chunks[0].chunk_id}`);
  expect((await direct.json()).page).toBe(9);
  const at = await request.get(`/api/backend/hoondok${wordsPath}?at=12`);
  expect((await at.json()).page).toBe(5);
  const search = await request.get("/api/backend/hoondok/search?q=감사&limit=50");
  expect(search.status()).toBe(200);
  const { results } = await search.json();
  expect(results.length).toBeGreaterThan(0);
  expect(results.every((result: { volume: string }) => !["미승인 말씀", "철회 말씀"].includes(result.volume))).toBe(
    true,
  );
  expect(results.find((result: { volume: string }) => result.volume === "검색전용 말씀")?.can_read_full_text).toBe(
    false,
  );
});

test("정성: 같은 날 유지 · 실제 완료 · 전날 이력 뒤 다른 말씀", async ({ page }) => {
  const { status } = await signInWithGoogleApi(page, { email: `journey-${Date.now()}@example.com`, name: "여정" });
  expect(status).toBe("created");
  const create = await page.request.post("/api/backend/hoondok/me/jeongseong", {
    headers,
    data: { topic: "감사", duration_days: 7 },
  });
  expect(create.status()).toBe(201);
  const first = await (await page.request.get("/api/backend/hoondok/me/jeongseong/today")).json();
  expect(first.status).toBe("available");
  expect(first.reading.body).toContain("합성 문장");
  // 정성 일차는 별 기준이라 네 단계 훈독(meditate) 기록으로 남긴다(read 는 전환일 ENT-HD-040 뒤로 세지 않는다)
  expect((await page.request.post("/api/backend/hoondok/missions/meditate/complete", { headers })).status()).toBe(201);
  const again = await (await page.request.get("/api/backend/hoondok/me/jeongseong/today")).json();
  expect(again.reading.id).toBe(first.reading.id);
  const previousDay = await page.request.post("/api/backend/__e2e/jeongseong/previous-day", { headers });
  expect(previousDay.status()).toBe(200);
  const next = await (await page.request.get("/api/backend/hoondok/me/jeongseong/today")).json();
  expect(next.status).toBe("available");
  expect(next.reading.body).not.toBe(first.reading.body);
  // 말씀 읽기 화면(/read)은 없앴다 — 둘째 날 완료도 API 로 남긴다
  expect((await page.request.post("/api/backend/hoondok/missions/meditate/complete", { headers })).status()).toBe(201);
  await page.goto("/");
  // 홈 정성 칩은 날짜 기준 일째만 적는다(읽은 날 분수 없음, DEC-PWA-023). 읽은 날 수는 아래 API 로 본다
  await expect(page.getByRole("link", { name: "정성 2일째 · 감사" })).toBeVisible();
  const current = await (await page.request.get("/api/backend/hoondok/me/jeongseong")).json();
  expect(current.period.duration_days).toBe(7);
  expect(current.period.progress.done_days).toBe(2);
  expect(current.period.progress.missed_days).toBe(0);
  const summary = await (await page.request.get("/api/backend/hoondok/me/summary")).json();
  expect(summary.streak_days).toBe(2);
  expect(summary.today.meditate).toBe(true);
});

test("AI 질문의 실제 응답 근거에서 인용한 원문 구간으로 이동한다", async ({ page }) => {
  // AI 질문은 훈독 로그인이 필요하다(DEC-PWA-025 2차)
  await signUp(page, "ask-source");
  await page.goto("/ask/new");
  await page.getByLabel("무엇이 궁금하세요?").fill("감사의 의미를 알려주세요");
  await page.getByRole("button", { name: "보내기", exact: true }).click();
  await expect(page.locator("main p").filter({ hasText: "참사랑은 함께 실천하는 사랑입니다." })).toBeVisible();
  // 답이 끝나면 임시 주소(/ask/live-…)가 대화 주소로 바뀌며 화면을 다시 그린다 — 바뀐 뒤에 근거를 연다
  await expect(page).toHaveURL(/\/ask\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  // 근거 카드는 전문 시트를 열고, 원문 링크는 시트 안에 있다
  await page.getByRole("button", { name: /^근거 1 .+ 말씀 전문 보기$/ }).click();
  await page.getByRole("dialog").getByRole("link", { name: "원문 보기", exact: true }).click();
  await expect(page).toHaveURL(/\/words\/.+\?chunk_id=/);
  await expect(page.getByText("인용한 말씀이 포함된 원문 구간이에요.")).toBeVisible();
  await expect(page.getByRole("article", { name: "원문 본문" })).toContainText("1번째 합성 문장");
});

// 기기 기록은 본문·검색어를 남기지 않고 실제 원문 구간으로 복귀해야 한다.
test("장 목차로 이동하고 기기 이어 읽기로 마지막 구간에 복귀한다", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(wordsPath);
  const toc = page.getByRole("complementary", { name: "목차" });
  await expect(toc.getByRole("link", { name: "제1편 감사의 길" })).toBeVisible();
  await expect(toc.getByRole("link", { name: "1장 이웃을 듣는 마음" })).toHaveAttribute("aria-current", "page");
  await toc.getByRole("link", { name: "제2편 참사랑의 실천" }).click();
  await expect(page.getByRole("article", { name: "원문 본문" })).toContainText("21번째 합성 문장");
  await expect
    .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("hoondok:read:last") ?? "null")))
    .toMatchObject({ volume, chunk_index: 20 });
  await page.goto("/library");
  await page.getByRole("link", { name: "21단락부터 이어 읽기" }).click();
  await expect(page).toHaveURL(/\?at=20&from=resume$/);
  await expect(page.getByRole("article", { name: "원문 본문" })).toContainText("21번째 합성 문장");
});

// 기록(형광펜·이어 읽기)은 로그인 계정에 남고 새로고침·다른 화면에서도 같은 값을 본다.
test("단락 형광펜은 새로고침 뒤에도 남고 이어 읽기는 서고에 모인다", async ({ page }) => {
  await signUp(page, "library");
  await page.goto(wordsPath);
  await page.getByRole("button", { name: "단락 1 표시하기" }).click();
  // 단락 시트의 "단락 전체 칠하기" 는 끌어서 고르기 어려운 사람을 위한 경로다 (API-HD-053)
  const whole = page.getByRole("dialog").getByRole("group", { name: "단락 전체 칠하기" });
  await whole.getByRole("button", { name: "초록 형광펜" }).click();
  await expect(whole.getByRole("button", { name: "초록 형광펜" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("dialog").getByRole("button", { name: "닫기" }).click();
  await page.reload();
  await expect(page.locator("mark.hl-2")).toContainText("1번째 합성 문장");

  await page.goto("/library");
  // 이어 읽기는 서버 값으로 바뀐다 — 원문을 연 페이지의 첫 단락이 기준이다(홈 카드와 같은 문구)
  await expect(page.getByRole("link", { name: "1단락부터 이어 읽기", exact: true })).toBeVisible();
  // 로그인 계정은 최근 읽은 말씀 목록에도 같은 자리가 모인다(결정 17)
  await expect(
    page.getByRole("region", { name: "최근 읽은 말씀" }).getByRole("link", { name: /355권 1단락부터 이어 읽기/ }),
  ).toBeVisible();
});

test("북마크는 노트 시트와 나의 기록에 모이고, 누르면 그 구간으로 가며, 다시 누르면 빠진다", async ({ page }) => {
  await signUp(page, "bookmark");
  const mark = page.getByRole("button", { name: "이 구간 북마크" });
  await page.goto(`${wordsPath}?page=2`);
  await mark.click();
  await expect(page.getByText("북마크했어요")).toBeVisible();
  await page.goto(wordsPath);
  await expect(mark).toHaveAttribute("aria-pressed", "false"); // 다른 구간

  // 노트는 탭이 아니라 시트다
  await page.getByLabel("읽기 도구").getByRole("button", { name: "노트" }).filter({ visible: true }).click();
  await page
    .getByRole("dialog", { name: "노트" })
    .getByRole("link", { name: /단락 4/ })
    .click();
  await expect(page.getByRole("article", { name: "원문 본문" })).toContainText("4번째 합성 문장");
  await expect(mark).toHaveAttribute("aria-pressed", "true");

  await page.goto("/garden");
  await page.getByRole("link", { name: "북마크", exact: true }).click();
  await expect(page).toHaveURL(/\/records\?tab=bookmark$/);
  await page.getByRole("tabpanel").getByRole("link").click();
  await expect(mark).toHaveAttribute("aria-pressed", "true");
  await mark.click();
  await expect(page.getByText("북마크를 뺐어요")).toBeVisible();
  await page.reload();
  await expect(mark).toBeEnabled();
  await expect(mark).toHaveAttribute("aria-pressed", "false");
});

// 형광펜 단위는 사용자가 고른 구절이다. 헤드리스에서 길게 누르기·끌기를 흉내 내지 않고 Range 로 선택을 만든다.
test("본문에서 고른 구절만 칠해지고 새로고침 뒤에도 그 구절만 남는다", async ({ page }) => {
  const phrase = "이웃의 이야기를 끝까지 듣고";
  await signUp(page, "passage");
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(wordsPath);
  await expect(page.getByRole("article", { name: "원문 본문" })).toContainText("1번째 합성 문장");
  await page.evaluate((text) => {
    const paragraph = document.querySelector(".verse__para");
    if (!paragraph) throw new Error("본문 문단이 없어요");
    const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = node.textContent?.indexOf(text) ?? -1;
      if (at < 0) continue;
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + text.length);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
      return;
    }
    throw new Error("고를 구절을 찾지 못했어요");
  }, phrase);

  const toolbar = page.getByRole("toolbar", { name: "고른 구절" });
  await expect(toolbar).toBeVisible();
  const saved = page.waitForResponse(
    (response) => response.url().includes("/hoondok/me/highlights") && response.request().method() === "POST",
  );
  await toolbar.getByRole("button", { name: "노랑 형광펜" }).click();
  expect((await saved).status()).toBe(201);
  await expect(page.locator("mark.hl-1")).toHaveText(phrase);

  await page.reload();
  await expect(page.locator("mark.hl")).toHaveCount(1);
  await expect(page.locator("mark.hl-1")).toHaveText(phrase);
});

// PLAN-HD-011 AI 낭독 목소리. E2E 서버에는 Google 키가 없어(enabled=false) 목록·단락 음성을 route 로 스텁한다 —
// 실제 Google 호출 0. 단락 음성은 견본 정적 파일을 대신 돌려준다.
test("원문 듣기: 목소리 시트에서 고르면 그 목소리로 단락 음성을 받는다", async ({ page }) => {
  await signUp(page, "voice");
  await page.route("**/api/backend/hoondok/tts/voices", (route) =>
    route.fulfill({
      json: {
        enabled: true,
        limit_reached: false,
        default_voice: "sulafat",
        voices: [
          { id: "sulafat", label: "차분한 여성", description: "따뜻하고 낮은 톤" },
          { id: "aoede", label: "맑은 여성", description: "밝고 가벼운 톤" },
          { id: "algieba", label: "부드러운 남성", description: "매끄럽고 편안한 톤" },
          { id: "iapetus", label: "또렷한 남성", description: "단정하고 분명한 톤" },
        ],
      },
    }),
  );
  const requested: string[] = [];
  await page.route("**/api/backend/hoondok/tts/chunks/**", async (route) => {
    requested.push(new URL(route.request().url()).searchParams.get("voice") ?? "");
    const sample = await page.request.get("/hoondok/voices/aoede.mp3");
    await route.fulfill({ body: await sample.body(), contentType: "audio/mpeg" });
  });
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto(wordsPath);

  const chip = page.getByRole("button", { name: "낭독 목소리 차분한 여성, 듣는 시간 10분, 바꾸기" });
  await chip.click();
  const sheet = page.getByRole("dialog", { name: "듣기 설정" });
  await expect(sheet.getByRole("radio")).toHaveCount(4);
  await sheet.getByRole("radio", { name: /맑은 여성/ }).click();
  await expect(sheet.getByRole("radio", { name: /맑은 여성/ })).toHaveAttribute("aria-checked", "true");
  await sheet.getByRole("button", { name: "1.2배" }).click();
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  const picked = page.getByRole("button", { name: "낭독 목소리 맑은 여성, 듣는 시간 10분, 1.2배, 바꾸기" });
  await expect(picked).toBeFocused();
  // 터치 대상 44px
  expect((await picked.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(
    0,
  );

  await page.getByRole("button", { name: "듣기 시작" }).click();
  await expect.poll(() => requested[0]).toBe("aoede");
  // 기기에 기억한다 — 새로고침 뒤에도 같은 목소리
  await page.reload();
  await expect(
    page.getByRole("button", { name: "낭독 목소리 맑은 여성, 듣는 시간 10분, 1.2배, 바꾸기" }),
  ).toBeVisible();
});

// 구간이 끝나면 다음 구간으로 저절로 이어지고 화면이 따라간다. 고른 시간이 지나면 문장 끝에서 멈춘다.
test("원문 듣기: 구간을 넘어 이어 듣고, 10분이 지나면 멈춘다", async ({ page }) => {
  await signUp(page, "listen");
  await page.route("**/api/backend/hoondok/tts/voices", (route) =>
    route.fulfill({
      json: {
        enabled: true,
        limit_reached: false,
        default_voice: "sulafat",
        voices: [{ id: "sulafat", label: "차분한 여성", description: "따뜻하고 낮은 톤" }],
      },
    }),
  );
  // 문장마다 0.4초 무음 — 단락마다 문장 1개
  const rate = 8000;
  const samples = rate * 0.4;
  const wav = Buffer.alloc(44 + samples, 128);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + samples, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate, 28);
  wav.writeUInt16LE(1, 32);
  wav.writeUInt16LE(8, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(samples, 40);
  await page.route("**/api/backend/hoondok/tts/chunks/**", (route) =>
    route.fulfill({ body: wav, contentType: "audio/wav", headers: { "X-Tts-Sentence-Count": "1" } }),
  );
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto(wordsPath);
  await page.getByRole("button", { name: "듣기 시작" }).click();
  await expect(page.locator(".verse--speaking")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "일시정지", exact: true })).toBeVisible();
  await expect.poll(() => Number(new URL(page.url()).searchParams.get("page"))).toBeGreaterThanOrEqual(3);

  // 시계만 10분 앞으로 — 다음 문장 끝에서 멈춘다
  await page.evaluate(() => {
    const real = Date.now;
    Date.now = () => real() + 10 * 60_000;
  });
  await expect(page.getByText("10분 동안 듣고 멈췄어요.")).toBeInViewport(); // 듣는 동안 접힌 듣기 바를 펴서 보여 준다
  await page.getByRole("button", { name: "이어 듣기", exact: true }).click();
  await expect(page.getByText("10분 동안 듣고 멈췄어요.")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "일시정지", exact: true })).toBeVisible();
});
