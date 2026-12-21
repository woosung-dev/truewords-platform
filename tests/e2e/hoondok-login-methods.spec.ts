import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, setFakeGoogleIdentity, signInWithGoogle, signInWithPassword, test } from "./hoondok-test";

// 로그인 수단: 가입은 구글로만 열려 있다(비밀번호 가입 410). 가짜 제공자는 하네스(apps/api/tests/e2e_app.py)가 주입하지만
// start → 콜백 → 세션 쿠키 → /onboarding/done 은 실제 서버·웹 경로다. 매번 새 계정을 만들어 시드 사용자(hoondok@example.com)를 건드리지 않는다.
const API_DIR = path.resolve(__dirname, "../../apps/api");
const XHR = { "X-Requested-With": "XMLHttpRequest" } as const;
const PASSWORD = "test1234";

type Me = { user: { id: string; display_name: string; login_methods?: { provider: string; email?: string | null }[] } };

async function me(page: import("@playwright/test").Page): Promise<Me["user"]> {
  const response = await page.request.get("/api/backend/hoondok/auth/me");
  expect(response.status()).toBe(200);
  return ((await response.json()) as Me).user;
}

/** 예전 이메일 가입자를 하네스 시드 스크립트로 만든다(가입 API 는 닫혔다). make e2e 와 같은 DB env 를 상속한다. */
function seedPasswordUser(email: string, name: string) {
  execFileSync("uv", ["run", "--frozen", "python", "scripts/seed_hoondok_user.py", email, PASSWORD, "--name", name], {
    cwd: API_DIR,
    stdio: "pipe",
    env: process.env,
  });
}

test("비로그인 홈의 전체 메뉴에서 공지·훈독 알림·설정을 오가고 로그인 없이 돌아온다", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/");
  const menu = page.getByRole("button", { name: "전체 메뉴", exact: true });
  const open = async (name: string) => {
    await menu.click();
    await page.getByRole("navigation", { name: "바로가기" }).getByRole("link", { name, exact: true }).click();
    await expect(page.getByRole("dialog", { name: "전체 메뉴" })).toHaveCount(0);
  };
  await open("공지");
  await expect(page.getByRole("tab", { name: "공지", selected: true })).toBeVisible();
  await open("훈독 알림");
  await expect(page.getByRole("tab", { name: "알림", selected: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "로그인하고 알림 설정하기" })).toHaveAttribute(
    "href",
    "/onboarding?returnTo=%2Fnotifications",
  );
  await open("설정");
  await expect(page.getByRole("heading", { name: "설정", level: 1 })).toBeVisible();
  const login = page.getByRole("link", { name: "로그인", exact: true });
  await expect(login).toHaveAttribute("href", "/onboarding?returnTo=%2Fsettings");
  await login.click();
  await expect(page).toHaveURL(/\/onboarding\?returnTo=%2Fsettings$/);
  await page.getByRole("link", { name: "로그인 없이 돌아가기" }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByRole("link", { name: "훈독 사용법" })).toBeVisible();
});

test("계정 조회가 실패하면 홈에서 자동 반복하지 않고 다시 확인으로 복구한다", async ({ page }) => {
  let calls = 0;
  await page.route("**/api/backend/hoondok/auth/me", (route) => {
    calls += 1;
    return calls === 1
      ? route.fulfill({ status: 503, json: { message: "일시적으로 계정을 확인할 수 없습니다" } })
      : route.fulfill({ status: 401, json: { message: "로그인이 필요합니다" } });
  });
  await page.goto("/");
  const retry = page.getByRole("button", { name: "계정 상태 다시 확인", exact: true });
  const login = page.getByRole("link", { name: "로그인", exact: true });
  await expect(retry).toBeVisible();
  await page.getByRole("button", { name: "전체 메뉴", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "바로가기" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(retry).toBeVisible();
  await expect(login).toHaveCount(0);
  expect(calls).toBe(1);
  await retry.click();
  await expect(login).toBeVisible();
  expect(calls).toBe(2);
});

test("구글로 가입한 뒤 다시 로그인하면 같은 계정이다", async ({ page }) => {
  const identity = await signInWithGoogle(page, { name: "재로그인" });
  // 신규 가입의 첫 말씀을 건너뛰고 홈으로 들어온다
  await expect(page).toHaveURL(/^https?:\/\/[^/]+\/$/);
  const first = await me(page);
  expect(first.display_name).toBe("재로그인");
  expect(first.login_methods?.map((method) => method.provider)).toEqual(["google"]);

  expect((await page.request.post("/api/backend/hoondok/auth/logout", { headers: XHR })).status()).toBe(204);
  expect((await page.request.get("/api/backend/hoondok/auth/me")).status()).toBe(401);

  // 같은 구글 신원 → 새 계정이 아니라 기존 계정(signed_in)이고 returnTo(기본 홈)로 간다
  await setFakeGoogleIdentity(page, identity);
  await page.goto("/");
  const account = page.getByRole("link", { name: "로그인", exact: true });
  const menu = page.getByRole("button", { name: "전체 메뉴", exact: true });
  const search = page.getByRole("button", { name: "말씀 검색", exact: true });
  const widths = [1280, 390];
  const positions = new Map<number, (number | undefined)[]>();
  for (const width of widths) {
    await page.setViewportSize({ width, height: 844 });
    await expect(account).toBeVisible();
    const box = await account.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(68);
    expect(box?.height).toBeGreaterThanOrEqual(44);
    positions.set(width, [(await search.boundingBox())?.x, (await menu.boundingBox())?.x]);
  }
  await account.click();
  await expect(page.getByRole("heading", { name: "로그인", level: 1 })).toBeVisible();
  await expect(page).toHaveURL(/\/onboarding\?returnTo=%2F$/);
  await page.getByRole("button", { name: "Google로 계속하기" }).click();
  await expect(page).toHaveURL(/^https?:\/\/[^/]+\/$/);
  for (const width of widths) {
    await page.setViewportSize({ width, height: 844 });
    await expect(page.getByRole("link", { name: "설정", exact: true })).toBeVisible();
    await expect(account).toHaveCount(0);
    expect([(await search.boundingBox())?.x, (await menu.boundingBox())?.x]).toEqual(positions.get(width));
  }
  expect((await me(page)).id).toBe(first.id);

  // 다른 구글 신원은 다른 계정이다
  expect((await page.request.post("/api/backend/hoondok/auth/logout", { headers: XHR })).status()).toBe(204);
  await signInWithGoogle(page, { name: "다른식구" });
  expect((await me(page)).id).not.toBe(first.id);
});

test("가입 직후 이름 확인: 구글 이름을 고쳐 시작하면 계정에 저장되고 설정에서 다시 바꿀 수 있다", async ({ page }) => {
  await signInWithGoogle(page, { name: "  Google Name  ", returnTo: "/garden", stopAtNameConfirm: true });
  await expect(page).toHaveURL(/\/onboarding\/name\?returnTo=%2Fgarden$/);
  await expect(page.getByRole("heading", { name: "이렇게 불러 드릴까요?" })).toBeVisible();
  const input = page.getByLabel("이름", { exact: true });
  await expect(input).toHaveValue("Google Name");

  // 공백만이면 서버에 보내지 않고 머문다
  await input.fill("   ");
  await page.getByRole("button", { name: "이 이름으로 시작" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "이름을 입력해 주세요" })).toBeVisible();
  await expect(page).toHaveURL(/\/onboarding\/name/);
  expect((await me(page)).display_name).toBe("Google Name");

  await input.fill("  새벽이  ");
  await page.getByRole("button", { name: "이 이름으로 시작" }).click();
  // returnTo 가 있으면 그쪽으로 간다
  await page.waitForURL((url) => url.pathname === "/garden");
  expect((await me(page)).display_name).toBe("새벽이");

  // 설정의 이름 항목에서 다시 바꾼다
  await page.goto("/settings");
  // 계정 요약을 열어 이름을 바꾸면 닫은 뒤에도 요약에 반영된다.
  await expect(page.getByText("새벽이", { exact: true })).toHaveCount(1);
  await page.getByRole("button", { name: /계정 관리/ }).click();
  await page.getByRole("button", { name: "이름 바꾸기" }).click();
  await page.getByRole("form", { name: "이름 바꾸기" }).getByLabel("이름", { exact: true }).fill("아침이");
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.getByText("이름을 바꿨어요")).toBeVisible();
  await page.getByRole("dialog", { name: "계정 관리" }).getByRole("button", { name: "닫기" }).click();
  await expect(page.getByText("아침이", { exact: true })).toHaveCount(1);
  expect((await me(page)).display_name).toBe("아침이");

  // CSRF 헤더 없는 변경은 서버가 거절한다
  const noCsrf = await page.request.patch("/api/backend/hoondok/auth/me", { data: { display_name: "몰래" } });
  expect(noCsrf.status()).toBe(403);
  expect((await me(page)).display_name).toBe("아침이");
});

test("구글 로그인을 취소하면 온보딩에 안내가 뜨고 로그인되지 않는다", async ({ page }) => {
  // 신원 쿠키가 없으면 가짜 제공자는 사용자가 동의 화면에서 취소한 것처럼 error 로 돌려보낸다
  await page.context().clearCookies();
  await page.goto("/onboarding");
  await page.getByRole("button", { name: "Google로 계속하기" }).click();
  // Next 라우트 안내(__next-route-announcer)도 role=alert 라 문구로 좁힌다
  await expect(page.getByRole("alert").filter({ hasText: "구글 로그인을 취소했어요" })).toBeVisible();
  await expect(page).toHaveURL(/\/onboarding\?error=cancelled/);
  expect((await page.request.get("/api/backend/hoondok/auth/me")).status()).toBe(401);
});

test("설정: 로그인 수단이 구글 하나뿐이면 연결 해제 버튼이 비활성이다", async ({ page }) => {
  const identity = await signInWithGoogle(page, { name: "수단하나", email: `e2e-single-${Date.now()}@example.com` });
  await page.goto("/settings");
  await page.getByRole("button", { name: /계정 관리/ }).click();
  const account = page.getByRole("dialog", { name: "계정 관리" });
  // 구글이 연결돼 있으면 계정 관리에는 구글 줄에만 이메일을 표시한다.
  await expect(account.getByText(identity.email)).toHaveCount(1);
  const unlink = page.getByRole("button", { name: "구글 연결 해제" });
  await expect(unlink).toBeDisabled();
  await expect(page.getByText("마지막 로그인 수단은 해제할 수 없어요")).toBeVisible();
  // 이미 연결돼 있으니 연결 버튼은 없다
  await expect(page.getByRole("button", { name: "구글 계정 연결", exact: true })).toHaveCount(0);

  // 서버도 막는다 (409 LAST_LOGIN_METHOD) — 화면 비활성에만 기대지 않는다
  const [method] = (await me(page)).login_methods as unknown as { identity_id: string }[];
  const response = await page.request.delete(`/api/backend/hoondok/auth/identities/${method.identity_id}`, {
    headers: XHR,
  });
  expect(response.status()).toBe(409);
});

test("설정에서 구글 연결: 비밀번호 계정은 비밀번호를 다시 확인한 뒤 연결된다", async ({ page }) => {
  const email = `e2e-legacy-settings-${Date.now()}@example.com`;
  seedPasswordUser(email, "설정연결");
  await signInWithPassword(page, { email, password: PASSWORD });
  const before = await me(page);

  const stamp = Date.now();
  await setFakeGoogleIdentity(page, {
    sub: `e2e-sub-s-${stamp}`,
    email: `e2e-s-${stamp}@example.com`,
    name: "설정구글",
  });
  await page.goto("/settings");
  await page.getByRole("button", { name: /계정 관리/ }).click();
  await page.getByRole("button", { name: "구글 계정 연결", exact: true }).click();
  const form = page.getByRole("form", { name: "구글 연결을 위한 비밀번호 확인" });
  await form.getByLabel("비밀번호 확인", { exact: true }).fill(PASSWORD);
  await form.getByRole("button", { name: "구글 계정 연결 계속하기" }).click();
  await page.waitForURL((url) => url.pathname === "/settings");
  await expect(form).toBeHidden();
  await page.getByRole("button", { name: /계정 관리/ }).click();
  await expect(page.getByText("구글", { exact: true })).toBeVisible();
  // 연결 뒤에도 현재 브라우저는 로그인 상태(세션 쿠키 재발급)이고 같은 계정이다
  const after = await me(page);
  expect(after.id).toBe(before.id);
  expect(after.login_methods?.map((method) => method.provider)).toEqual(["google"]);
});
