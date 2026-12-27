import type { Page } from "@playwright/test";
import { expect, test } from "./hoondok-test";

// 관리자: 저장하지 않은 내용이 있으면 떠나기 전에 한 번 묻는다. 긴 편집 화면은 가운데 확인 창(leave-guard),
// 창은 아래 띠(unsaved-footer)다. 화면은 뒤로 가기를 받으려고 기록 한 칸을 넣으므로, 나간 뒤 뒤로 가기를
// 한 번 더 눌러야 하거나 다른 화면으로 잘못 가지 않는지까지 실제 기록으로 본다.
// 사전 조건은 admin-flow.spec.ts 와 같다. 공지는 시드에 없어 화면으로 초안을 만든다(게시하지 않아 사용자 앱에 안 보인다).

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL || "demo-admin@example.com";
const QUESTION = "저장하지 않은 내용이 있습니다.";
const NOTICE_LIST = /\/hoondok\/notices$/;
const CHATBOTS = /\/chatbots$/;

async function login(page: Page) {
  await page.goto("/login");
  await page.locator("#email").click();
  await page.locator("#email").pressSequentially(ADMIN_EMAIL, { delay: 10 });
  await page.locator("#password").click();
  await page.locator("#password").pressSequentially("test1234", { delay: 10 });
  await page.getByRole("button", { name: "로그인" }).click();
  await page.waitForURL("**/dashboard", { timeout: 10_000 });
}

const question = (page: Page) => page.getByRole("alertdialog", { name: QUESTION });
const keep = (page: Page) => page.getByRole("button", { name: "계속 고치기" });
const discard = (page: Page) => page.getByRole("button", { name: "저장하지 않기" });
/** 확인 창이 뜨고 처음 초점은 머무는 버튼에 있다 */
async function expectAsked(page: Page) {
  await expect(question(page)).toBeVisible();
  await expect(keep(page)).toBeFocused();
}
const titleBox = (page: Page) => page.getByLabel("제목", { exact: true });
const menu = (page: Page, name: string) =>
  page.getByRole("navigation", { name: "관리자 메뉴" }).getByRole("link", { name, exact: true });

/** 초안 공지를 만들고 기록을 챗봇 → 공지 목록 → 공지 고치기로 쌓는다 */
async function openNotice(page: Page) {
  const title = `나가기 시험 ${Date.now()}`;
  await login(page);
  await page.goto("/hoondok/notices/new");
  await titleBox(page).fill(title);
  await page.getByLabel("본문", { exact: true }).fill("본문입니다.");
  await page.getByRole("button", { name: "초안 저장" }).click();
  await expect(page).toHaveURL(/\/hoondok\/notices\/[0-9a-f-]{36}$/);

  await page.goto("/chatbots");
  await page.goto("/hoondok/notices");
  await page.getByRole("row", { name: title }).getByRole("link", { name: "고치기" }).click();
  await expect(titleBox(page)).toHaveValue(title);
  return { title, url: page.url() };
}

/** 저장이 끝날 때까지 기다린다. [저장]은 저장 중에도 꺼지므로, 저장 중에만 꺼지는 [삭제]가 다시 켜진 뒤에 본다 */
async function saveNotice(page: Page) {
  const save = page.getByRole("button", { name: "저장", exact: true });
  await save.click();
  await expect(save).toBeDisabled();
  await expect(page.getByRole("button", { name: "삭제", exact: true })).toBeEnabled();
  await expect(save).toBeDisabled();
}

test.describe("공지 고치기", () => {
  test("왼쪽 메뉴: 묻고, 계속 고치면 글이 남고, 버리면 옮겨 가며 다시 열면 저장된 글이다", async ({ page }) => {
    const { title, url } = await openNotice(page);
    await titleBox(page).fill("고치던 제목");
    await menu(page, "챗봇").click();
    await expectAsked(page);
    await keep(page).click();
    await expect(question(page)).toHaveCount(0);
    await expect(page).toHaveURL(url);
    await expect(titleBox(page)).toHaveValue("고치던 제목");

    await menu(page, "챗봇").click();
    await discard(page).click();
    await expect(page).toHaveURL(CHATBOTS);
    await page.goBack();
    await expect(page).toHaveURL(url);
    await expect(titleBox(page)).toHaveValue(title);
    await page.goBack();
    await expect(page).toHaveURL(NOTICE_LIST);
  });

  test("뒤로 가기: 거듭 눌러도 묻고, 버리면 한 번에 앞 화면이다", async ({ page }) => {
    const { url } = await openNotice(page);
    await titleBox(page).fill("고치던 제목");
    await page.goBack();
    await expectAsked(page);
    await expect(page).toHaveURL(url);
    await keep(page).click();
    await expect(question(page)).toHaveCount(0);
    await expect(titleBox(page)).toHaveValue("고치던 제목");

    await page.goBack();
    await expectAsked(page);
    await discard(page).click();
    await expect(page).toHaveURL(NOTICE_LIST);
    await page.goBack();
    await expect(page).toHaveURL(CHATBOTS);
  });

  test("저장한 뒤에는 메뉴도 뒤로 가기도 묻지 않고, 넣어 둔 기록 칸이 남지 않는다", async ({ page }) => {
    const { title, url } = await openNotice(page);
    await titleBox(page).fill(`${title} 하나`);
    await saveNotice(page);
    await menu(page, "챗봇").click();
    await expect(page).toHaveURL(CHATBOTS);
    await page.goBack();
    await expect(page).toHaveURL(url);
    await expect(titleBox(page)).toHaveValue(`${title} 하나`);

    await titleBox(page).fill(`${title} 둘`);
    await saveNotice(page);
    await page.goBack();
    await expect(page).toHaveURL(NOTICE_LIST);
    await expect(page.getByRole("row", { name: `${title} 둘` })).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(CHATBOTS);
  });

  test("메뉴 검색과 로그아웃도 묻는다", async ({ page }) => {
    const { url } = await openNotice(page);
    await titleBox(page).fill("고치던 제목");
    await page.keyboard.press("ControlOrMeta+k");
    const search = page.getByRole("combobox", { name: "메뉴 검색" });
    await expect(search).toBeFocused();
    await search.fill("챗봇");
    await page.keyboard.press("Enter");
    await expectAsked(page);
    await keep(page).click();
    await expect(question(page)).toHaveCount(0);

    const logout = async () => {
      await page.getByRole("button", { name: "관리자 계정 메뉴" }).click();
      await page.getByRole("menuitem", { name: "로그아웃" }).click();
      await expectAsked(page);
    };
    await logout();
    await keep(page).click();
    await expect(question(page)).toHaveCount(0);
    await expect(page).toHaveURL(url);
    await expect(titleBox(page)).toHaveValue("고치던 제목");

    await logout();
    await discard(page).click();
    await expect(page).toHaveURL(/\/login$/);
  });

  test("처음 글로 되돌리면 메뉴도 뒤로 가기도 묻지 않는다", async ({ page }) => {
    const { title, url } = await openNotice(page);
    await titleBox(page).fill("고치던 제목");
    await titleBox(page).fill(title);
    await menu(page, "챗봇").click();
    await expect(page).toHaveURL(CHATBOTS);
    await page.goBack();
    await expect(page).toHaveURL(url);
    await expect(titleBox(page)).toHaveValue(title);

    await titleBox(page).fill("고치던 제목");
    await titleBox(page).fill(title);
    await page.goBack();
    await expect(page).toHaveURL(NOTICE_LIST);
    await expect(question(page)).toHaveCount(0);
    await page.goBack();
    await expect(page).toHaveURL(CHATBOTS);
  });
});

test("권리 수정 창: 바꾼 것이 없으면 바로 닫히고, 바꿨으면 띠로 묻고 띠의 저장 한 번으로 닫힌다", async ({ page }) => {
  await login(page);
  await page.goto("/hoondok/rights");
  const edit = page.getByRole("button", { name: "말씀선집 355권 수정" });
  const dialog = page.getByRole("dialog", { name: "권리 수정" });
  const note = dialog.getByLabel("승인 근거 · 메모");
  const band = dialog.getByRole("alert");

  await edit.click();
  await expect(dialog).toBeVisible();
  await page.mouse.click(5, 5);
  await expect(dialog).toHaveCount(0);
  await edit.click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  const memo = `나가기 시험 메모 ${Date.now()}`;
  await edit.click();
  await note.fill(memo);
  await page.keyboard.press("Escape");
  await expect(band).toContainText(QUESTION);
  await expect(keep(page)).toBeFocused();
  await keep(page).click();
  await expect(band).toHaveCount(0);
  await expect(note).toBeFocused();

  await page.mouse.click(5, 5);
  await expect(band).toContainText(QUESTION);
  await expect(keep(page)).toBeFocused();
  await keep(page).click();
  // 바깥을 눌러 띄웠어도 고치던 칸에 이어 쳐진다
  await page.keyboard.type(" 이어서");
  await expect(note).toHaveValue(`${memo} 이어서`);

  // [계속 고치기] 뒤 곧바로 Esc 를 눌러도 다시 뜬 띠가 초점을 지킨다(늦게 도는 초점 되돌리기에 빼앗기지 않는다)
  await page.mouse.click(5, 5);
  await keep(page).click();
  await page.keyboard.press("Escape");
  await expect(band).toContainText(QUESTION);
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await expect(keep(page)).toBeFocused();
  // 띠가 뜬 뒤에는 Esc 를 거듭 눌러도 창과 글이 남는다
  for (let turn = 0; turn < 3; turn += 1) {
    await page.keyboard.press("Escape");
    await expect(band).toContainText(QUESTION);
    await expect(note).toHaveValue(`${memo} 이어서`);
  }
  await band.getByRole("button", { name: "저장", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("권리 기록을 저장했습니다.")).toBeVisible();
  await edit.click();
  await expect(note).toHaveValue(`${memo} 이어서`);
});
