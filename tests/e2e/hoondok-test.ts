import { randomBytes } from "node:crypto";
import { test as base, expect, type Page, type TestInfo } from "@playwright/test";

export { expect };

// 훈독 스펙은 이 test 를 쓴다. 서버의 "오늘"(today_kst)은 실제 시계를 따르므로, 테스트 도중 KST 05시(하루 경계)를 넘으면
// 앞서 받은 오늘 카드·편성이 어제 것이 되어 화면이 바뀐다(예: "책갈피 다시 꺼내기" → "책갈피로 돌아가기").
// 경계 직전이면 경계를 넘긴 뒤 시작한다. 시드의 오늘 편성은 20일치라 다음 날로 넘어가도 비지 않는다.
const DAY_MS = 24 * 60 * 60 * 1000;
// KST(+9시간)에서 하루 시작(05시)을 뺀 만큼 옮기면 하루 경계가 0시가 된다.
const DAY_OFFSET_MS = (9 - 5) * 60 * 60 * 1000;
const GUARD_MS = 120_000; // 가장 긴 훈독 테스트(90초)보다 길게
const SETTLE_MS = 2_000;

/** 서버와 같은 훈독 날짜(KST 05시에 바뀐다) `YYYY-MM-DD`. 달력 날짜로 세면 KST 0~5시에 서버보다 하루 앞선다. */
export function hoondokDayIso(days = 0): string {
  return new Date(Date.now() + DAY_OFFSET_MS + days * DAY_MS).toISOString().slice(0, 10);
}

/** KST 05시(하루 경계)까지 windowMs 보다 적게 남았으면 경계를 넘길 때까지 기다린다. testInfo 를 주면 그만큼 시간 제한을 늘린다. */
export async function waitPastKstDayStart(windowMs: number, testInfo?: TestInfo): Promise<void> {
  const left = DAY_MS - ((Date.now() + DAY_OFFSET_MS) % DAY_MS);
  if (left >= windowMs) return;
  testInfo?.setTimeout(testInfo.timeout + left + SETTLE_MS);
  await new Promise((resolve) => setTimeout(resolve, left + SETTLE_MS));
}

export const test = base.extend<{ kstDayBoundary: undefined }>({
  extraHTTPHeaders: async ({ extraHTTPHeaders }, use) => {
    // 별도 방문자들이 loopback IP 한 개의 제한을 공유하지 않게 한다. 같은 테스트 안의 제한은 유지한다.
    const visitorIp = `2001:db8:${randomBytes(12)
      .toString("hex")
      .replace(/.{4}(?=.)/g, "$&:")}`;
    await use({ ...extraHTTPHeaders, "CF-Connecting-IP": visitorIp });
  },
  kstDayBoundary: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright fixture 는 첫 인자를 구조 분해로 받아야 한다
    async ({}, use) => {
      await waitPastKstDayStart(GUARD_MS);
      await use(undefined);
    },
    // 자기 시간 슬롯 — 기다린 시간이 테스트 시간 제한(본문의 test.setTimeout 포함)을 쓰지 않게.
    // beforeAll 은 이 fixture 보다 먼저 돈다. 거기서 오늘 데이터를 만지는 스펙은 waitPastKstDayStart 를 직접 부른다.
    { auto: true, timeout: GUARD_MS + SETTLE_MS + 10_000 },
  ],
});

// --- 구글 로그인 -----------------------------------------------------------------------------------------
// 이메일·비밀번호 가입은 닫혔다(410). 신규 계정은 구글 OIDC 로만 생긴다. 하네스 API(apps/api/tests/e2e_app.py)는 가짜 제공자를
// 주입해 실제 start → 콜백 → 세션 쿠키 경로를 그대로 태운다. 사용자는 웹 origin 의 `e2e_fake_google` 쿠키로 지정한다.
export type GoogleIdentity = { sub?: string; email?: string; name?: string };
export type ResolvedGoogleIdentity = Required<GoogleIdentity>;

const FAKE_IDENTITY_COOKIE = "e2e_fake_google";
const XHR = { "X-Requested-With": "XMLHttpRequest" } as const;

function resolveIdentity(identity: GoogleIdentity): ResolvedGoogleIdentity {
  const id = randomBytes(6).toString("hex");
  return {
    sub: identity.sub ?? `e2e-sub-${id}`,
    email: identity.email ?? `e2e-${id}@example.com`,
    name: identity.name ?? "구글식구",
  };
}

/** 다음 구글 로그인에 쓸 신원을 이 브라우저 컨텍스트에 지정한다. */
export async function setFakeGoogleIdentity(page: Page, identity: ResolvedGoogleIdentity): Promise<void> {
  const origin = test.info().project.use.baseURL ?? process.env.E2E_WEB_ORIGIN ?? "http://127.0.0.1:3000";
  await page
    .context()
    .addCookies([
      { name: FAKE_IDENTITY_COOKIE, value: Buffer.from(JSON.stringify(identity)).toString("base64url"), url: origin },
    ]);
}

const NAME_CONFIRM_PATH = "/onboarding/name";

/**
 * 실제 화면의 `Google로 계속하기` 로 가입·로그인한다 — start → (가짜 제공자) → 콜백 → /onboarding/done → 최종 화면.
 * 신규 계정은 이름 확인 화면(/onboarding/name)을 거친다 — 이름을 그대로 두고 `이 이름으로 시작` 을 눌러
 * 첫 말씀을 건너뛰고 returnTo(기본 홈)로 간다. 기존 계정이면 바로 returnTo로 도착한다.
 * stopAtStart 이면 이름 확인 뒤 첫 말씀을 건너뛰지 않는다.
 * stopAtNameConfirm 이면 신규 가입의 이름 확인 화면에서 멈춘다(호출자가 이름을 고치거나 시작을 누른다).
 */
export async function signInWithGoogle(
  page: Page,
  identity: GoogleIdentity & { returnTo?: string; stopAtNameConfirm?: boolean; stopAtStart?: boolean } = {},
): Promise<ResolvedGoogleIdentity> {
  const resolved = resolveIdentity(identity);
  await setFakeGoogleIdentity(page, resolved);
  await page.goto(identity.returnTo ? `/onboarding?returnTo=${encodeURIComponent(identity.returnTo)}` : "/onboarding");
  await page.getByRole("button", { name: "Google로 계속하기" }).click();
  // /onboarding/done 은 /me 를 부른 뒤 곧 이동한다 — 이름 확인 화면이나 온보딩 밖(최종 화면)에 도착할 때까지 기다린다
  await page.waitForURL((url) => url.pathname === NAME_CONFIRM_PATH || !url.pathname.startsWith("/onboarding"));
  if (new URL(page.url()).pathname === NAME_CONFIRM_PATH) {
    if (identity.stopAtNameConfirm) return resolved;
    await page.getByRole("button", { name: "이 이름으로 시작" }).click();
    await page.waitForURL((url) => !url.pathname.startsWith("/onboarding"));
    if (!identity.stopAtStart && new URL(page.url()).pathname === "/start") {
      await page.getByRole("link", { name: "질문 없이 시작하기" }).click();
      await page.waitForURL("/");
    }
  }
  return resolved;
}

/**
 * 화면 없이 같은 서버 경로(start → 콜백 → 세션 쿠키)를 request 컨텍스트로 탄다. 계정만 필요한 API 중심 스펙용이다.
 * 쿠키는 page 컨텍스트와 공유되므로 이후 page.goto 가 로그인 상태다.
 */
export async function signInWithGoogleApi(
  page: Page,
  identity: GoogleIdentity = {},
): Promise<ResolvedGoogleIdentity & { status: "created" | "signed_in" }> {
  const resolved = resolveIdentity(identity);
  await setFakeGoogleIdentity(page, resolved);
  const start = await page.request.post("/api/backend/hoondok/auth/oauth/google/start", {
    headers: XHR,
    data: { intent: "login" },
  });
  expect(start.status()).toBe(200);
  const { authorization_url } = (await start.json()) as { authorization_url: string };
  // 제공자 → 콜백은 둘 다 302 다. 리다이렉트를 직접 따라가 Set-Cookie(세션)를 컨텍스트에 남긴다
  const authorize = await page.request.get(authorization_url, { maxRedirects: 0 });
  expect(authorize.status()).toBe(302);
  const callback = await page.request.get(authorize.headers().location, { maxRedirects: 0 });
  expect(callback.status()).toBe(302);
  const status = new URL(callback.headers().location).searchParams.get("status");
  expect(callback.headers().location).toMatch(/\/onboarding\/done\?status=(created|signed_in)/);
  return { ...resolved, status: status as "created" | "signed_in" };
}

/**
 * 예전 이메일 가입자의 비밀번호 로그인. 화면의 비밀번호 폼은 없앴으므로 서버 API(유지)로 세션 쿠키만 받고 홈으로 간다.
 * 쿠키는 page 컨텍스트와 공유되므로 이후 page.goto 가 로그인 상태다.
 */
export async function signInWithPassword(page: Page, credentials: { email: string; password: string }): Promise<void> {
  const login = await page.request.post("/api/backend/hoondok/auth/login", { headers: XHR, data: credentials });
  expect(login.status()).toBe(200);
  await page.goto("/");
}

/**
 * 탭을 눌러 실제로 선택될 때까지 기다린다.
 * `page.goto` 직후에는 서버가 그린 탭이 먼저 보이고 하이드레이션 전이라 클릭이 무시될 수 있다.
 * 선택(aria-selected)이 될 때까지 클릭을 다시 시도한다 — 검사는 그대로, 타이밍만 견딘다.
 */
export async function selectTab(page: Page, name: string): Promise<void> {
  const tab = page.getByRole("tab", { name });
  await expect(async () => {
    await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true", { timeout: 1_000 });
  }).toPass();
}

/**
 * 오늘 훈독을 마친 상태로 만든다(API-HD-005, 네 단계 훈독 완료). 하단 안내 자리(설치·알림 안내)는 오늘 마친 뒤의 홈에서만 뜬다.
 * 이미 마쳤으면 409 라 둘 다 "오늘 1회" 다.
 */
export async function completeMeditateToday(page: Page): Promise<void> {
  const done = await page.request.post("/api/backend/hoondok/missions/meditate/complete", {
    headers: { "X-Requested-With": "XMLHttpRequest" },
  });
  expect([201, 409]).toContain(done.status());
}
