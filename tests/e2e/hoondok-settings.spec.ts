import type { BrowserContext, Locator, Page } from "@playwright/test";
import { completeMeditateToday, expect, signInWithGoogle, test } from "./hoondok-test";

// SCR-PWA-015 설정(계정·알림·설치) (PLAN-HD-002 W1-S). 계정을 지우는 흐름이라 **매번 새 계정**을 만든다 —
// 시드 사용자(hoondok@example.com)는 다른 spec 이 계속 쓰므로 절대 삭제하지 않는다.
const VIEWPORTS = [
  { name: "phone", width: 390, height: 844 },
  { name: "desktop", width: 1280, height: 900 },
] as const;

// 비로그인 방문의 `GET /hoondok/auth/me` 401 은 계약이다(API-HD-003) — 브라우저가 리소스 오류로 찍는다.
// 이 한 건만 제외하고 나머지는 0 을 단언한다 (hoondok.spec.ts 와 같은 필터).
function isAnonymousAuthProbe(text: string, url: string) {
  return /status of 401/.test(text) && url.includes("/hoondok/auth/me");
}

// 설정 화면의 `GET /hoondok/push/config` 404 도 계약대로 "준비 중" 으로 다뤄진다 (PLAN-HD-006 C,
// hoondok.spec.ts 와 같은 필터). sub-PR A 머지 뒤에는 200 이라 이 예외는 더 걸리지 않는다.
function isPushConfigProbe(text: string, url: string) {
  return /status of 404/.test(text) && url.includes("/hoondok/push/config");
}

function collectConsoleErrors(page: Page) {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    if (isAnonymousAuthProbe(message.text(), message.location().url)) return;
    if (isPushConfigProbe(message.text(), message.location().url)) return;
    errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

async function signUp(page: Page, email: string) {
  const identity = await signInWithGoogle(page, { name: "설정", email });
  // 가입 직후에는 바로 홈으로 간다
  await expect(page).toHaveURL(/^https?:\/\/[^/]+\/$/);
  // 하늘의 이름 인사 줄은 없앴다(D13) — 로그인 확인은 세션으로 본다
  expect((await page.request.get("/api/backend/hoondok/me/summary")).status()).toBe(200);
  return identity;
}

test("설정: 알림 준비 중 · 설치 안내 상시 · 내 데이터 삭제 행 없음", async ({ page }) => {
  const errors = collectConsoleErrors(page);
  const email = `e2e-settings-${Date.now()}@example.com`;
  await signUp(page, email);

  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "매일 훈독하기", exact: true })).toBeVisible();

  // 로컬 backend 에는 VAPID 가 없다 — 훈독하기도 비활성이고, 다른 알림 줄은 없다
  const toggle = page.getByRole("button", { name: "훈독하기 알림" });
  await expect(toggle).toBeDisabled();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  for (const label of ["기도하기 알림", "가정예배 알림", "공지 알림"]) {
    await expect(page.getByRole("button", { name: label })).toHaveCount(0);
  }
  await expect(page.getByText("기도하기 · 가정예배 · 공지")).toHaveCount(0);
  await expect(page.getByText("조용한 시간")).toHaveCount(0);
  // 훈독하기 한 줄뿐. 탭 내비의 준비 중 탭은 세지 않도록 본문(main) 안만 센다
  await expect(page.locator("main").getByText("준비 중")).toHaveCount(1);
  await expect(page.locator("main").getByText("4종")).toHaveCount(0);
  await expect(page.locator("main").getByText("알림함")).toHaveCount(0);

  // 설치 안내는 설정에 늘 있다. 헤드리스라 prompt 미캡처 → 일반 안내(manual)
  const install = page.getByRole("button", { name: "홈 화면에 추가" });
  await install.click();
  await expect(page.getByRole("dialog", { name: "홈 화면에 추가" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /홈 화면에 추가하면/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "나중에" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(install).toBeFocused();

  // 390 · 1280 두 폭에서 가로 넘침 0
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, viewport.name).toBeLessThanOrEqual(0);
  }

  // 내 데이터 삭제는 화면에서 뺐다 — 삭제는 개인정보 처리방침의 이메일 요청으로 받는다
  await expect(page.getByRole("button", { name: /내 데이터 삭제/ })).toHaveCount(0);

  expect(errors).toEqual([]);
});

// ---------- 훈독 시간 고르기 (추천 4칸 + 다른 시각 시트, API 변경 없음) ----------
// 로컬 backend 에는 VAPID 키가 없다 — 서버 설정은 가짜로 켜고, 권한·구독은 브라우저 안에서 흉내 낸다
// (hoondok.spec.ts stubPushBrowser 와 같은 방식). 설정 PUT(/hoondok/me/notifications) 은 실제 backend 로 간다.
const FAKE_VAPID_KEY = "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U";
const FAKE_ENDPOINT = "https://push.example/settings";

async function stubPushBrowser(page: Page, context: BrowserContext) {
  await context.grantPermissions(["notifications"]);
  await page.route("**/api/backend/hoondok/push/config", (route) =>
    route.fulfill({ json: { enabled: true, public_key: FAKE_VAPID_KEY } }),
  );
  await page.addInitScript(
    ({ endpoint }) => {
      const subscription = {
        endpoint,
        unsubscribe: async () => true,
        toJSON: () => ({ endpoint, keys: { p256dh: "fake-p256dh", auth: "fake-auth" } }),
      };
      PushManager.prototype.subscribe = async () => subscription as unknown as PushSubscription;
      PushManager.prototype.getSubscription = async () => subscription as unknown as PushSubscription;
      // 헤드리스 Chromium 은 grantPermissions 뒤에도 permission 을 "denied" 로 답한다 — 허용 이후의 계약만 본다
      Object.defineProperty(Notification, "permission", { get: () => "granted" });
      Notification.requestPermission = async () => "granted";
    },
    { endpoint: FAKE_ENDPOINT },
  );
  await page.route("**/api/backend/hoondok/me/push", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 201, json: { id: "e2e", endpoint: FAKE_ENDPOINT, created_at: "2026-09-29" } })
      : route.continue(),
  );
}

/** 설정 PUT 본문을 모은다 — "고르면 PUT 한 번" 을 센다. */
function collectPrefsPuts(page: Page) {
  const bodies: { read_enabled: boolean; read_time: string }[] = [];
  page.on("request", (request) => {
    if (request.method() === "PUT" && request.url().includes("/hoondok/me/notifications")) {
      bodies.push(request.postDataJSON());
    }
  });
  return bodies;
}

const prefsSaved = (page: Page) =>
  page.waitForResponse(
    (response) => response.url().includes("/hoondok/me/notifications") && response.request().method() === "PUT",
  );

/** 네이티브 라디오는 모양 칸(label) 안에 숨어 있다 — 사람처럼 칸을 누른다. */
function presetLabel(page: Page, name: RegExp) {
  return page.locator("label.tp-row").filter({ has: page.getByRole("radio", { name }) });
}

/** 시트의 오전·오후 / 시 / 분 칸도 라벨을 눌러 고른다. */
function sheetOption(sheet: Locator, name: string) {
  return sheet.getByRole("radio", { name, exact: true }).locator("xpath=ancestor::label[1]");
}

test("설정: 훈독 시간 — 06:00 은 직접 고른 시각 · 칸을 고르면 PUT 1회 · 화살표 이동 · 시트로 21:00 · 끄면 비활성", async ({
  page,
  context,
}) => {
  const errors = collectConsoleErrors(page);
  await stubPushBrowser(page, context);
  await page.setViewportSize({ width: 390, height: 844 });
  await signUp(page, `e2e-read-time-${Date.now()}@example.com`);
  const puts = collectPrefsPuts(page);

  await page.goto("/settings");
  const toggle = page.getByRole("button", { name: "훈독하기 알림" });
  await expect(toggle).toBeEnabled();
  const enabled = prefsSaved(page);
  await toggle.click();
  expect((await enabled).status()).toBe(200);
  await expect(toggle).toHaveAttribute("aria-pressed", "true");

  // ① 서버 기본 06:00 은 추천 칸에 없다 → 다섯째 줄이 '직접 고른 시각 오전 6:00'
  const group = page.getByRole("group", { name: "언제 알려 드릴까요?" });
  await expect(group.getByRole("radio")).toHaveCount(4);
  for (const radio of await group.getByRole("radio").all()) await expect(radio).not.toBeChecked();
  await expect(group.getByRole("button", { name: /직접 고른 시각\s*오전 6:00/ })).toBeVisible();
  const summary = page.getByRole("status").filter({ hasText: "에 알려드려요" });
  await expect(summary).toContainText("매일 오전 6:00에 알려드려요");
  // ⑤ 켤 수 있으면 '준비 중' 줄이 없다. 알림함·'4종'·'아침 훈독'·조용한 시간 문구도 없다
  await expect(page.locator("main").getByText("준비 중")).toHaveCount(0);
  await expect(page.locator("main").getByText("알림함")).toHaveCount(0);
  await expect(page.locator("main").getByText("4종")).toHaveCount(0);
  await expect(page.locator("main").getByText(/아침 훈독/)).toHaveCount(0);
  await expect(page.locator("main").getByText("조용한 시간")).toHaveCount(0);

  // ② 새벽 5:30 → PUT 한 번, '저장했어요'(status) · 요약 문장, 새로고침해도 그대로
  puts.length = 0;
  const saved = prefsSaved(page);
  await presetLabel(page, /새벽/).click();
  expect((await saved).status()).toBe(200);
  await expect(summary).toContainText("저장했어요");
  await expect(summary).toContainText("매일 오전 5:30에 알려드려요");
  expect(puts).toEqual([{ read_enabled: true, read_time: "05:30" }]);
  await page.reload();
  await expect(page.getByRole("radio", { name: /새벽/ })).toBeChecked();
  await expect(page.getByRole("status").filter({ hasText: "에 알려드려요" })).toContainText(
    "매일 오전 5:30에 알려드려요",
  );

  // ⑦ 키보드: 화살표로 다음 칸 → 그 칸이 선택되고 저장된다(포커스가 사라지지 않는다). 칸은 44px 이상
  for (const box of await Promise.all((await page.locator(".tp-row").all()).map((row) => row.boundingBox()))) {
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
  }
  puts.length = 0;
  await page.getByRole("radio", { name: /새벽/ }).focus();
  const arrowSaved = prefsSaved(page);
  await page.keyboard.press("ArrowRight");
  expect((await arrowSaved).status()).toBe(200);
  await expect(page.getByRole("radio", { name: /아침/ })).toBeChecked();
  await expect(page.getByRole("radio", { name: /아침/ })).toBeFocused();
  await expect(page.getByRole("status").filter({ hasText: "에 알려드려요" })).toContainText(
    "매일 오전 7:30에 알려드려요",
  );
  expect(puts).toEqual([{ read_enabled: true, read_time: "07:30" }]);

  // ③ 다른 시각: 시트를 열고 칸을 고르는 동안은 저장하지 않고, '이 시각으로 정하기' 에서 한 번 저장한다
  puts.length = 0;
  await group.getByRole("button", { name: /다른 시각/ }).click();
  const sheet = page.getByRole("dialog", { name: "몇 시에 알려 드릴까요?" });
  await expect(sheet).toBeVisible();
  await expect(sheet.locator(".tp-preview")).toContainText("오전 7:30");
  await sheetOption(sheet, "오후").click();
  await sheetOption(sheet, "9시").click();
  await sheetOption(sheet, "00분").click();
  await expect(sheet.locator(".tp-preview")).toContainText("오후 9:00");
  expect(puts).toEqual([]);
  const customSaved = prefsSaved(page);
  await sheet.getByRole("button", { name: "이 시각으로 정하기" }).click();
  expect((await customSaved).status()).toBe(200);
  await expect(sheet).toBeHidden();
  await expect(group.getByRole("button", { name: /직접 고른 시각\s*오후 9:00/ })).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "에 알려드려요" })).toContainText(
    "매일 오후 9:00에 알려드려요",
  );
  expect(puts.at(-1)).toEqual({ read_enabled: true, read_time: "21:00" });
  const prefs = await (await page.request.get("/api/backend/hoondok/me/notifications")).json();
  expect(prefs.read_time).toBe("21:00");

  // ⑧ 390 · 1280 가로 넘침 0
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, viewport.name).toBeLessThanOrEqual(0);
  }

  // ④ 끄면 칸이 모두 비활성이고 요약 문장이 사라진다
  const disabled = prefsSaved(page);
  await toggle.click();
  expect((await disabled).status()).toBe(200);
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  for (const radio of await page.getByRole("radio").all()) await expect(radio).toBeDisabled();
  await expect(group.getByRole("button", { name: /직접 고른 시각/ })).toBeDisabled();
  await expect(page.getByText("에 알려드려요")).toHaveCount(0);

  // 비로그인 온보딩 첫 로드의 /auth/me 401 은 정상 리소스 로그다 (hoondok.spec 알림 제안 테스트와 같은 필터)
  expect(errors.filter((message) => !/status of 401/.test(message))).toEqual([]);
});

test("알림 제안 카드: 지금(KST)과 가까운 칸을 미리 고르고, 버튼 문구 · PUT 시각이 그 칸과 같다", async ({
  page,
  context,
}) => {
  const errors = collectConsoleErrors(page);
  await stubPushBrowser(page, context);
  // 서비스 하루(KST 05시 시작) 07:40 으로 브라우저 시계를 고정한다 — 가장 가까운 칸은 아침 7:30.
  // 날짜는 서버와 같은 서비스 하루로 둔다. 새벽 0~5시에 달력 날짜를 쓰면 서버·브라우저 하루가 달라 홈이 hydration 에서 어긋난다.
  const todayKst = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(
    new Date(Date.now() - 5 * 3_600_000),
  );
  await page.clock.setFixedTime(new Date(`${todayKst}T07:40:00+09:00`));
  await signUp(page, `e2e-prompt-time-${Date.now()}@example.com`);
  // 알림 제안은 오늘 훈독을 마친 뒤의 홈에서만 묻는다
  await completeMeditateToday(page);
  await page.reload();

  const card = page.locator(".notice-slot");
  // 하단 안내 한 줄 → "시각 고르기" 로 펼쳐야 칸이 보인다
  await card.getByRole("button", { name: "시각 고르기" }).click();
  const group = card.getByRole("group", { name: "알림 받을 시각" });
  await expect(group.getByRole("radio")).toHaveCount(4);
  await expect(group.getByRole("radio", { name: /아침/ })).toBeChecked();
  const button = card.getByRole("button", { name: "오전 7:30에 알림 받기" });
  await expect(button).toBeVisible();

  const puts = collectPrefsPuts(page);
  const saved = prefsSaved(page);
  await button.click();
  expect((await saved).status()).toBe(200);
  expect(puts).toEqual([{ read_enabled: true, read_time: "07:30" }]);
  await expect(card).toContainText("내일 오전 7:30에 알려 드릴게요");

  // 설정에서도 같은 칸이 골라져 있다
  await page.goto("/settings");
  await expect(page.getByRole("radio", { name: /아침/ })).toBeChecked();
  await expect(page.getByRole("status").filter({ hasText: "에 알려드려요" })).toContainText(
    "매일 오전 7:30에 알려드려요",
  );
  expect(errors.filter((message) => !/status of 401/.test(message))).toEqual([]);
});
