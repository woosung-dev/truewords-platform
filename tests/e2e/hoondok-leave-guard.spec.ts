import type { Page } from "@playwright/test";
import { expect, signInWithGoogleApi, test } from "./hoondok-test";

// 쓰던 글이 있으면 나가기 전에 한 번 묻는다(useLeaveGuard). 뒤로 가기를 받으려고 기록 한 칸을 넣으므로,
// 나간 뒤 뒤로 가기를 한 번 더 눌러야 하거나 다른 화면으로 잘못 가지 않는지까지 실제 기록으로 본다.
const CONFIRM = "쓰던 글을 지우고 나갈까요?";
const wordsPath = `/words/${encodeURIComponent("말씀선집 355권")}`;

async function signUp(page: Page, prefix: string) {
  const { status } = await signInWithGoogleApi(page, { email: `${prefix}-${Date.now()}@example.com`, name: "나가기" });
  expect(status).toBe("created");
}

const confirmOf = (page: Page, name = CONFIRM) => page.getByRole("dialog", { name });

const SIZES = [
  { label: "모바일", viewport: { width: 390, height: 844 } },
  { label: "PC", viewport: { width: 1280, height: 900 } },
];

for (const { label, viewport } of SIZES) {
  test.describe(label, () => {
    test.use({ viewport });

    test("새 질문: 뒤로 가기와 닫기가 묻고, 계속 쓰면 글이 남고, 나가면 앞 화면이다", async ({ page }) => {
      await signUp(page, "leave-ask");
      await page.goto("/garden");
      await page.goto("/ask");
      const open = page.getByRole("link", { name: /질문하기/ }).first();
      const box = page.getByRole("textbox", { name: "무엇이 궁금하세요?" });

      // 적은 것이 없으면 묻지 않는다
      await open.click();
      await expect(box).toBeVisible();
      await page.goBack();
      await expect(page).toHaveURL(/\/ask$/);

      await open.click();
      await box.pressSequentially("감사하는 마음은");
      await page.goBack();
      await expect(confirmOf(page)).toBeVisible();
      await expect(page).toHaveURL(/\/ask\/new$/);
      await page.getByRole("button", { name: "계속 쓰기" }).click();
      await expect(confirmOf(page)).toHaveCount(0);
      await expect(box).toHaveValue("감사하는 마음은");

      // 두 번째 뒤로 가기도 묻는다
      await page.goBack();
      await expect(confirmOf(page)).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(confirmOf(page)).toHaveCount(0);
      await expect(box).toHaveValue("감사하는 마음은");

      await page.getByRole("button", { name: "닫기", exact: true }).click();
      await page.getByRole("button", { name: "지우고 나가기" }).click();
      await expect(page).toHaveURL(/\/ask$/);
      await page.goBack();
      await expect(page).toHaveURL(/\/garden$/);
    });

    test("새 질문: 뒤로 가기에서 나가기를 고르면 바로 앞 화면이고, 보낸 뒤 뒤로 가면 새 질문 화면이 남지 않는다", async ({
      page,
    }) => {
      await signUp(page, "leave-send");
      await page.goto("/ask");
      const open = page.getByRole("link", { name: /질문하기/ }).first();
      const box = page.getByRole("textbox", { name: "무엇이 궁금하세요?" });

      await open.click();
      await box.pressSequentially("지울 글");
      await page.goBack();
      await page.getByRole("button", { name: "지우고 나가기" }).click();
      await expect(page).toHaveURL(/\/ask$/);

      await open.click();
      await expect(box).toHaveValue("");
      await box.pressSequentially("정성은 무엇인가요");
      await page.getByRole("button", { name: "보내기" }).click();
      await expect(page).toHaveURL(/\/ask\/[0-9a-f-]{36}$/);

      // 이어 묻는 칸도 앱 안 링크와 뒤로 가기 앞에서 묻는다
      const follow = page.getByRole("textbox", { name: "이어서 질문하기" });
      await expect(follow).toBeEnabled();
      await follow.pressSequentially("한 가지 더");
      await page.getByRole("link", { name: "설정", exact: true }).click();
      await expect(confirmOf(page)).toBeVisible();
      await page.getByRole("button", { name: "계속 쓰기" }).click();
      await expect(follow).toHaveValue("한 가지 더");
      await page.goBack();
      await page.getByRole("button", { name: "지우고 나가기" }).click();
      await expect(page).toHaveURL(/\/ask$/);
    });

    test("관심사: ←와 앱바 링크가 묻고, 저장한 뒤에는 묻지 않고 기록도 남지 않는다", async ({ page }) => {
      const title = "저장하지 않고 나갈까요?";
      await signUp(page, "leave-interests");
      await page.goto("/settings");
      await page.getByRole("link", { name: /^관심사와 마음/ }).click();
      await expect(page).toHaveURL(/\/garden\/interests$/);
      const chip = page.getByRole("group", { name: "읽는 때" }).getByRole("button").first();
      await chip.click();
      await page.getByRole("link", { name: "뒤로" }).click();
      await expect(confirmOf(page, title)).toBeVisible();
      await page.getByRole("button", { name: "저장하지 않고 나가기" }).click();
      await expect(page).toHaveURL(/\/settings$/);

      await page.getByRole("link", { name: /^관심사와 마음/ }).click();
      await expect(chip).toHaveAttribute("aria-pressed", "false");
      await chip.click();
      const settings = page.getByRole("link", { name: "설정", exact: true });
      await settings.click();
      await expect(confirmOf(page, title)).toBeVisible();
      await page.getByRole("button", { name: "계속 고르기" }).click();
      await page.getByRole("button", { name: "저장", exact: true }).click();
      await settings.click();
      await expect(page).toHaveURL(/\/settings$/);
      await page.goBack();
      await expect(page).toHaveURL(/\/garden\/interests$/);
      await expect(chip).toHaveAttribute("aria-pressed", "true");
      await page.goBack();
      await expect(page).toHaveURL(/\/settings$/);
    });

    test("도움의 의견: Esc 를 거듭 눌러도 글이 남고, 뒤로 가기는 화면이 아니라 창을 닫는다", async ({ page }) => {
      await signUp(page, "leave-feedback");
      await page.goto("/settings");
      await page.goto("/library");
      await page.getByRole("button", { name: "부엉이 도우미 열기" }).click();
      await page.getByRole("button", { name: /질문이나 의견이 있어요/ }).click();
      const box = page.getByRole("textbox");
      await box.pressSequentially("글자가 작아요");
      // 브라우저는 누른 적 없이 이어지는 Esc 의 취소를 막지 못하게 한다 — 그래도 글이 남고 확인 창이 맨 위에 보여야 한다
      for (let turn = 0; turn < 6; turn += 1) {
        await page.keyboard.press("Escape");
        await expect(confirmOf(page)).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(confirmOf(page)).toHaveCount(0);
        await expect(box).toHaveValue("글자가 작아요");
      }
      await page.goBack();
      await expect(confirmOf(page)).toBeVisible();
      await page.getByRole("button", { name: "지우고 나가기" }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(page).toHaveURL(/\/library$/);
      await page.goBack();
      await expect(page).toHaveURL(/\/settings$/);
    });

    test("원문 노트: 바깥을 눌러도 묻고, 저장하면 묻지 않으며 뒤로 가기 한 번에 앞 화면으로 간다", async ({ page }) => {
      const phrase = "이웃의 이야기를 끝까지 듣고";
      await signUp(page, "leave-memo");
      await page.goto("/library");
      await page.goto(wordsPath);
      await expect(page.getByRole("article", { name: "원문 본문" })).toContainText("1번째 합성 문장");
      await page.evaluate((text) => {
        const paragraph = document.querySelector(".verse__para");
        const walker = document.createTreeWalker(paragraph as Element, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const at = node.textContent?.indexOf(text) ?? -1;
          if (at < 0) continue;
          const range = document.createRange();
          range.setStart(node, at);
          range.setEnd(node, at + text.length);
          window.getSelection()?.removeAllRanges();
          window.getSelection()?.addRange(range);
          document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
          return;
        }
        throw new Error("고를 구절을 찾지 못했어요");
      }, phrase);
      await page.getByRole("toolbar", { name: "고른 구절" }).getByRole("button", { name: /노트/ }).click();
      const box = page.getByRole("textbox", { name: "노트" });
      await box.pressSequentially("먼저 듣기");
      await page.mouse.click(195, 20);
      await expect(confirmOf(page)).toBeVisible();
      await page.getByRole("button", { name: "계속 쓰기" }).click();
      await expect(box).toHaveValue("먼저 듣기");
      await page.goBack();
      await expect(confirmOf(page)).toBeVisible();
      await page.getByRole("button", { name: "계속 쓰기" }).click();
      await page.getByRole("button", { name: "저장", exact: true }).click();
      await expect(page.getByText("노트를 내 계정에 저장했어요")).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`${wordsPath.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
      await page.goBack();
      await expect(page).toHaveURL(/\/library$/);
    });

    test("정성: 시작 시트의 한 줄은 뒤로 가기에서 묻고, 마치기의 한 줄은 하단 탭에서 묻는다", async ({ page }) => {
      await signUp(page, "leave-jeongseong");
      await page.goto("/garden");
      const start = page.getByRole("main").getByRole("link", { name: "정성 시작하기" });
      const sheet = page.getByRole("dialog").first();
      const vow = page.getByRole("textbox", { name: /한 줄/ });
      const openVow = async () => {
        await start.click();
        await sheet.getByRole("button", { name: "가족을 위해" }).click();
        await sheet.getByRole("button", { name: "다음" }).click();
        await vow.pressSequentially("먼저 듣기");
      };

      await openVow();
      await page.goBack();
      await expect(confirmOf(page)).toBeVisible();
      await page.getByRole("button", { name: "계속 쓰기" }).click();
      await expect(vow).toHaveValue("먼저 듣기");
      await sheet.getByLabel("닫기").click();
      await page.getByRole("button", { name: "지우고 나가기" }).click();
      await expect(page).toHaveURL(/\/garden$/);
      await expect(page.getByRole("dialog")).toHaveCount(0);

      // 시작하면 묻지 않고, 넣어 둔 기록도 남지 않아 홈에서 뒤로 가면 시트가 다시 열리지 않는다
      await openVow();
      await sheet.getByRole("button", { name: "오늘부터 시작" }).click();
      await expect(page).toHaveURL(/^https?:\/\/[^/]+\/$/);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await page.goBack();
      await expect(page).toHaveURL(/\/garden$/);

      await page.goto("/jeongseong/close");
      const note = page.getByRole("textbox", { name: /한 줄/ });
      await note.pressSequentially("마음이 모였어요");
      const tab = page.getByRole("navigation", { name: "주 메뉴" }).getByRole("link", { name: "AI 질문" });
      await tab.click();
      await expect(confirmOf(page)).toBeVisible();
      await page.getByRole("button", { name: "계속 쓰기" }).click();
      await expect(note).toHaveValue("마음이 모였어요");
      await tab.click();
      await page.getByRole("button", { name: "지우고 나가기" }).click();
      await expect(page).toHaveURL(/\/ask$/);
    });

    test("모음 이름: 적다 닫으면 묻고, 만들면 묻지 않으며 뒤로 가기 한 번에 앞 화면이다", async ({ page }) => {
      await signUp(page, "leave-collection");
      await page.goto("/garden");
      await page.goto("/bookmarks?filter=collections");
      await page.getByRole("button", { name: "새 모음 만들기" }).click();
      const create = page.getByRole("dialog", { name: "새 모음 만들기" });
      const name = page.getByRole("textbox", { name: "모음 이름" });
      await name.pressSequentially("아침 말씀");
      await page.goBack();
      await expect(confirmOf(page)).toBeVisible();
      await page.getByRole("button", { name: "계속 쓰기" }).click();
      await expect(name).toHaveValue("아침 말씀");
      await create.getByRole("button", { name: "만들기" }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(page.getByRole("link", { name: /아침 말씀/ })).toBeVisible();
      if (label === "PC") {
        // 넓은 화면은 만든 모음을 바로 펼친다
        await expect(page).toHaveURL(/\/bookmarks\/collections\//);
        await page.goBack();
        await expect(page).toHaveURL(/\/bookmarks\?filter=collections$/);
      }
      await page.goBack();
      await expect(page).toHaveURL(/\/garden$/);
    });
  });
}
