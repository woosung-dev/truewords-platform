import type { Page } from "@playwright/test";
import { expect, hoondokDayIso, signInWithGoogle, test } from "./hoondok-test";

// 정성 (DEC-PWA-037 · SCR-PWA-004 시작 시트 시안 11 + 홈 정성 칩·한 줄 + 살펴보기·마치기).
// 시드 사용자는 이미 정성이 있을 수 있어(409) 매 실행 새 계정을 만든다.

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

/** 새 구글 계정으로 가입해 홈으로 돌아온다 (hoondok.spec.ts 의 가입 흐름). */
async function signUp(page: Page, name: string) {
  await signInWithGoogle(page, { name, email: `e2e-jeongseong-${Date.now()}@example.com` });
  // 가입 직후에는 바로 홈으로 간다
  await expect(page).toHaveURL(HOME_URL);
}

const HOME_URL = /^https?:\/\/[^/]+\/$/;

async function horizontalOverflow(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

/** 훈독 날짜 오늘 + days → `YYYY-MM-DD` (서버 today_kst 와 같은 기준 — KST 05시에 바뀐다) */
const kstIso = hoondokDayIso;

function addDays(iso: string, days: number) {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** 다음 주일 — 오늘이 주일이면 한 주 뒤 (화면의 nextSundayIso 와 같다) */
function nextSunday(iso: string) {
  return addDays(iso, 7 - new Date(`${iso}T00:00:00Z`).getUTCDay());
}

/** `2026-09-05` → `9월 5일` */
function monthDay(iso: string) {
  return `${Number(iso.slice(5, 7))}월 ${Number(iso.slice(8, 10))}일`;
}

/** `2026-09-05` → `9월 5일(토)` */
function monthDayWeekday(iso: string) {
  return `${monthDay(iso)}(${"일월화수목금토"[new Date(`${iso}T00:00:00Z`).getUTCDay()]})`;
}

// 빠진 날을 셀 수 있는 표시 — 읽은 날 수·분수·퍼센트·D-day·고정 "새벽" (DEC-PWA-023)
const MISSED_DAY_HINTS = ["진행한 날", "/ 21일", "/21일", "%", "D-", "새벽", "밀린 날"];

test("정원에서 연 시작 시트는 닫을 때마다 정원으로 돌아가고, 시작하면 홈에 남는다", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signUp(page, "정원정성");
  await page.goto("/garden");
  const start = page.getByRole("main").getByRole("link", { name: "정성 시작하기" });
  const dialog = page.getByRole("dialog");
  for (let times = 0; times < 2; times += 1) {
    await start.click();
    await dialog.getByLabel("닫기").click();
    await expect(page).toHaveURL(/\/garden$/);
    await expect(dialog).toHaveCount(0);
  }
  await start.click();
  await dialog.getByRole("button", { name: "가족을 위해" }).click();
  await dialog.getByRole("button", { name: "다음" }).click();
  await dialog.getByRole("button", { name: "오늘부터 시작" }).click();
  await expect(page).toHaveURL(HOME_URL);
  await expect(dialog).toHaveCount(0);
});

test("시작 시트(시안 11): 주제 → 한 줄·언제부터·기간, 오늘부터 시작하면 하늘 칩이 1일째가 된다", async ({ page }) => {
  const errors = await collectConsoleErrors(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await signUp(page, "정성");

  // 정성이 없으면 홈 땅 아래 한 줄이 시트로 보낸다. 하늘 칩은 없다
  const region = page.getByRole("region", { name: "정성" });
  await expect(region.getByRole("link", { name: "정성 시작하기" })).toBeVisible();
  await expect(page.getByRole("link", { name: /^정성 \d+일째/ })).toHaveCount(0);
  await region.getByRole("link", { name: "정성 시작하기" }).click();
  await expect(page).toHaveURL(/^https?:\/\/[^/]+\/\?sheet=jeongseong$/);

  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "무엇을 위한 정성인가요?" })).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

  // ≥1024px 은 중앙 모달 520px (DES-PWA-003 §2.7). 닫기 = URL 에서 sheet 를 지우는 것 하나
  await page.setViewportSize({ width: 1280, height: 900 });
  const box = await page.locator(".sheet__panel").boundingBox();
  expect(box?.width).toBeGreaterThan(500);
  expect(box?.width).toBeLessThan(540);
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);
  // 머리의 X(aria-label "닫기")로 닫는다 — 아래 "닫기" 글자 버튼과 이름이 같다
  await dialog.getByLabel("닫기").click();
  await expect(page).toHaveURL(HOME_URL);
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/?sheet=jeongseong");
  // 1단계: 주제를 골라야 다음으로 간다
  await expect(dialog.getByRole("button", { name: "주제를 골라 주세요" })).toBeDisabled();
  await dialog.getByRole("button", { name: "가족을 위해" }).click();
  await dialog.getByRole("button", { name: "다음" }).click();

  // 2단계: 기본은 오늘부터 · 21일. 한 줄은 50자 · 내 계정에 남아요
  await expect(dialog.getByRole("radio", { name: /오늘부터/ })).toBeChecked();
  await expect(dialog.getByRole("radio", { name: /^21/ })).toBeChecked();
  const vow = dialog.getByRole("textbox", { name: /한 줄/ });
  await expect(vow).toHaveAttribute("maxlength", "50");
  await expect(dialog.getByText("0/50")).toBeVisible();
  await expect(dialog.getByText("내 계정에 남아요", { exact: true })).toBeVisible();
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

  // 한 줄을 비워 두면 보내지 않는다. 알림 시각도 보내지 않는다(훈독하기 알림 한 곳)
  const created = page.waitForRequest(
    (request) => request.url().endsWith("/hoondok/me/jeongseong") && request.method() === "POST",
  );
  await dialog.getByRole("button", { name: "오늘부터 시작" }).click();
  expect((await created).postDataJSON()).toEqual({ topic: "가족을 위해", duration_days: 21, started_on: kstIso() });

  // 시트가 닫히고 하늘 칩 "정성 1일째 · 가정을 위해"(칩 글자만 바꾸고 저장값은 "가족을 위해") + 땅 아래 살펴보기 한 줄. 막대·남은 날은 없다
  await expect(page).toHaveURL(HOME_URL);
  const chip = page.getByRole("link", { name: "정성 1일째 · 가정을 위해" });
  await expect(chip).toBeVisible();
  await expect(chip).toHaveAttribute("href", "/jeongseong");
  const row = region.getByRole("link", { name: /가족을 위해/ });
  await expect(row).toHaveAttribute("href", "/jeongseong");
  await expect(row).toContainText(`${monthDay(kstIso())} 시작 · ${monthDay(addDays(kstIso(), 20))}까지`);
  await expect(region.getByRole("progressbar")).toHaveCount(0);
  for (const hint of MISSED_DAY_HINTS) {
    await expect(chip).not.toContainText(hint);
    await expect(region).not.toContainText(hint);
  }

  // 사용자당 active 1건 (API-HD-009) — 같은 계정의 재요청은 409
  const again = await page.request.post("/api/backend/hoondok/me/jeongseong", {
    headers,
    data: { topic: "감사", duration_days: 21 },
  });
  expect(again.status()).toBe(409);

  expect(errors).toEqual([]);
});

test("다음 주일부터 · 직접 정하기 100일로 시작하면 예정 정성이 되고, 시작일과 기간이 보인다 → 그만하기", async ({
  page,
}) => {
  const errors = await collectConsoleErrors(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await signUp(page, "예정");
  const sunday = nextSunday(kstIso());
  const startText = `${monthDay(sunday)} 주일부터 시작`;

  await page.goto("/?sheet=jeongseong");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "감사" }).click();
  await dialog.getByRole("button", { name: "다음" }).click();
  // 시작일을 바꾸면 버튼 문구가 따라온다
  await dialog.locator(".js-opt").filter({ hasText: "다음 주일부터" }).click();
  await expect(dialog.getByRole("button", { name: startText })).toBeEnabled();

  // 직접 정하기는 접혀 있다가 펼친다 — 1~365일 밖이면 시작할 수 없다
  await dialog.getByRole("button", { name: /직접 정하기/ }).click();
  const days = dialog.getByRole("spinbutton", { name: /직접 정하기/ });
  await days.fill("366");
  await expect(dialog.getByRole("button", { name: startText })).toBeDisabled();
  await days.fill("100");
  await expect(dialog.getByText(`${monthDay(addDays(sunday, 99))}까지`)).toBeVisible();

  const created = page.waitForResponse(
    (response) => response.url().endsWith("/hoondok/me/jeongseong") && response.request().method() === "POST",
  );
  await dialog.getByRole("button", { name: startText }).click();
  const response = await created;
  expect(response.status()).toBe(201);
  expect(response.request().postDataJSON()).toEqual({ topic: "감사", duration_days: 100, started_on: sunday });

  // 예정 정성: 칩·한 줄·정원·살펴보기 시작일을 표시한다(일째·막대 없음)
  await expect(page).toHaveURL(HOME_URL);
  await expect(page.getByRole("link", { name: `정성 예정 · ${monthDay(sunday)}부터` })).toBeVisible();
  const region = page.getByRole("region", { name: "정성" });
  await expect(region.getByRole("link", { name: /감사/ })).toContainText(`${monthDayWeekday(sunday)}부터 100일간`);

  await page.goto("/garden");
  await expect(page.getByRole("link", { name: /곧 시작할 정성/ })).toContainText(
    `감사 · ${monthDayWeekday(sunday)}부터 시작해요`,
  );

  await page.goto("/jeongseong");
  await expect(page.getByText("시작 전", { exact: true })).toBeVisible();
  await expect(page.getByText(`${monthDayWeekday(sunday)}부터 시작해요 · 100일 정성`)).toBeVisible();
  await expect(page.getByRole("progressbar")).toHaveCount(0);

  for (const path of ["/", "/garden", "/jeongseong"]) {
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      await expect(page.getByText(new RegExp(`${monthDay(sunday)}`)).first()).toBeVisible();
      expect(await horizontalOverflow(page), `${path} ${width}px 가로 넘침`).toBeLessThanOrEqual(0);
    }
  }

  // 그만하기 — 한 번 더 묻고 서버 기간을 지운 뒤 홈으로 간다
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/jeongseong");
  await page.getByRole("button", { name: "정성 그만하기" }).click();
  await expect(page.getByText("이 정성을 여기서 그만할까요?")).toBeVisible();
  const abandoned = page.waitForResponse(
    (r) => r.url().endsWith("/hoondok/me/jeongseong") && r.request().method() === "DELETE",
  );
  await page.getByRole("button", { name: "그만하기", exact: true }).click();
  expect((await abandoned).status()).toBe(204);
  await expect(page).toHaveURL(HOME_URL);
  await expect(page.getByRole("region", { name: "정성" }).getByRole("link", { name: "정성 시작하기" })).toBeVisible();

  expect(errors).toEqual([]);
});

test("1일 정성은 시작한 날이 마지막 날 — 한 줄을 남기고 마치면 다 채웠다고 말하고 칩이 사라진다", async ({ page }) => {
  const errors = await collectConsoleErrors(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await signUp(page, "하루");
  const VOW = "하루를 말씀으로 먼저 시작하기";
  const NOTE = "하루였지만 마음이 모였어요";

  const created = await page.request.post("/api/backend/hoondok/me/jeongseong", {
    headers,
    data: { topic: "가족을 위해 · 감사", duration_days: 1, started_on: kstIso(), resolution: VOW },
  });
  expect(created.status()).toBe(201);
  const periodId = ((await created.json()) as { id: string }).id;

  // 마지막 날 마치기는 오늘 훈독을 마친 뒤에 열린다 — 오늘 편성이 있으면 마친 기록을 먼저 남긴다
  const todayContent = (await (await page.request.get("/api/backend/hoondok/ai-daily/today")).json()) as {
    id: string;
  } | null;
  if (todayContent) {
    const progress = {
      v: 2,
      at: 4,
      short: false,
      completed: [1, 2, 3, 4],
      skipped: [],
      choice: { find: null, act: null },
      lines: { find: "", act: "" },
      prayed: true,
      finished: true,
      marks: [],
    };
    const meditated = await page.request.put("/api/backend/hoondok/me/meditate/record", {
      headers,
      data: { content_id: todayContent.id, progress, source: "user" },
    });
    expect(meditated.ok()).toBe(true);
  }

  await page.goto("/");
  await expect(page.getByRole("link", { name: "정성 1일째 · 가정을 위해" })).toBeVisible();

  // 살펴보기: 처음 정한 마음과 한 줄, 마지막 날이라 마치기 입구가 있다
  await page.goto("/jeongseong");
  await expect(page.getByText("1일 중 1일째", { exact: true })).toBeVisible();
  await expect(page.getByText(VOW)).toBeVisible();
  await page.getByRole("link", { name: "오늘은 마치는 날이에요 · 정성 마치기" }).click();
  await expect(page).toHaveURL(/\/jeongseong\/close$/);

  // 마치기: 사진 머리 카드(주제를 이은 제목·나의 한 줄) + 한 줄(선택) + 정성 마치기 하나. 책갈피는 고르지 않는다
  await expect(page.getByRole("heading", { name: "오늘이 마지막 날" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "가족을 위해 · 감사" })).toBeVisible();
  await expect(page.getByText(VOW)).toBeVisible();
  await expect(page.getByRole("heading", { name: "고른 한 장" })).toHaveCount(0);
  await page.getByRole("textbox", { name: /지금 마음 한 줄/ }).fill(NOTE);

  const methods: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/hoondok/me/jeongseong")) methods.push(request.method());
  });
  const saved = page.waitForRequest(
    (request) => request.url().endsWith(`/hoondok/me/jeongseong/closings/${periodId}`) && request.method() === "PUT",
  );
  await page.getByRole("button", { name: "정성 마치기" }).click();
  expect((await saved).postDataJSON()).toEqual({ note: NOTE, way: "keep" });

  await expect(page.getByRole("heading", { name: "1일 정성을 다 채웠어요" })).toBeVisible();
  await expect(page.getByRole("link", { name: "나의 정원 › 정성에 남겨 두었어요" })).toHaveAttribute(
    "href",
    "/garden/jeongseong",
  );
  // 다 채운 정성은 서버 기간을 그만하지 않는다(DELETE 없음)
  expect(methods).not.toContain("DELETE");
  expect(await horizontalOverflow(page)).toBeLessThanOrEqual(0);

  // 홈: 칩은 사라지고 땅 아래 한 줄이 오늘 마쳤다고 말한다
  await page.goto("/");
  await expect(
    page.getByRole("region", { name: "정성" }).getByRole("link", { name: /오늘 정성을 마쳤어요/ }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: /^정성 \d+일째/ })).toHaveCount(0);

  expect(errors).toEqual([]);
});
