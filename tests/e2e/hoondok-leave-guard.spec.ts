import type { Page } from "@playwright/test";
import { expect, setFakeGoogleIdentity, signInWithGoogleApi, test } from "./hoondok-test";

// 쓰던 글이 있으면 나가기 전에 한 번 묻는다(useLeaveGuard). 뒤로 가기를 받으려고 기록 한 칸을 넣으므로,
// 나간 뒤 뒤로 가기를 한 번 더 눌러야 하거나 다른 화면으로 잘못 가지 않는지까지 실제 기록으로 본다.
const wordsPath = `/words/${encodeURIComponent("말씀선집 355권")}`;

async function signUp(page: Page, prefix: string) {
  const { status } = await signInWithGoogleApi(page, { email: `${prefix}-${Date.now()}@example.com`, name: "나가기" });
  expect(status).toBe("created");
}

/** 지워지는 것마다 질문이 다르다 — 이름을 꼭 넘겨야 "묻지 않는다" 단언이 헛통과하지 않는다 */
const confirmOf = (page: Page, name: string) => page.getByRole("dialog", { name });

const REFLECTION = "되새길 물음";
/** 공개된 AI 요약(seed_hoondok_summaries.py)을 목록에서 열어 되새길 물음까지 넘기고 첫 답 칸을 돌려준다 */
async function openReflection(page: Page) {
  await page.goto("/summaries");
  await page.getByRole("link", { name: /하나님의 실존/ }).click();
  await page.getByRole("button", { name: REFLECTION }).click();
  return page.getByRole("region", { name: REFLECTION }).getByRole("textbox").first();
}

const SIZES = [
  { label: "모바일", viewport: { width: 390, height: 844 } },
  { label: "PC", viewport: { width: 1280, height: 900 } },
];

for (const { label, viewport } of SIZES) {
  test.describe(label, () => {
    test.use({ viewport });

    test("새 질문: 뒤로 가기와 닫기가 묻고, 계속 쓰면 글이 남고, 나가면 앞 화면이다", async ({ page }) => {
      const title = "쓰던 질문을 지우고 나갈까요?";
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
      await expect(confirmOf(page, title)).toBeVisible();
      await expect(page).toHaveURL(/\/ask\/new$/);
      await page.getByRole("button", { name: "계속 쓰기" }).click();
      await expect(confirmOf(page, title)).toHaveCount(0);
      await expect(box).toHaveValue("감사하는 마음은");

      // 두 번째 뒤로 가기도 묻는다
      await page.goBack();
      await expect(confirmOf(page, title)).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(confirmOf(page, title)).toHaveCount(0);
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
      const title = "쓰던 질문을 지우고 나갈까요?";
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
      await expect(confirmOf(page, title)).toBeVisible();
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
      const title = "쓰던 의견을 지우고 나갈까요?";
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
        await expect(confirmOf(page, title)).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(confirmOf(page, title)).toHaveCount(0);
        await expect(box).toHaveValue("글자가 작아요");
      }
      await page.goBack();
      await expect(confirmOf(page, title)).toBeVisible();
      await page.getByRole("button", { name: "지우고 나가기" }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(page).toHaveURL(/\/library$/);
      await page.goBack();
      await expect(page).toHaveURL(/\/settings$/);
    });

    test("원문 노트: 바깥을 눌러도 묻고, 저장하면 묻지 않으며 뒤로 가기 한 번에 앞 화면으로 간다", async ({ page }) => {
      const title = "쓰던 노트를 지우고 나갈까요?";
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
      await expect(confirmOf(page, title)).toBeVisible();
      await page.getByRole("button", { name: "계속 쓰기" }).click();
      await expect(box).toHaveValue("먼저 듣기");
      await page.goBack();
      await expect(confirmOf(page, title)).toBeVisible();
      await page.getByRole("button", { name: "계속 쓰기" }).click();
      await page.getByRole("button", { name: "저장", exact: true }).click();
      await expect(page.getByText("노트를 내 계정에 저장했어요")).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`${wordsPath.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
      await page.goBack();
      await expect(page).toHaveURL(/\/library$/);
    });

    test("정성: 시작 시트의 한 줄은 뒤로 가기에서 묻고, 마치기의 한 줄은 하단 탭에서 묻는다", async ({ page }) => {
      const title = "쓰던 한 줄을 지우고 나갈까요?";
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
      await expect(confirmOf(page, title)).toBeVisible();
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
      await expect(confirmOf(page, title)).toBeVisible();
      await page.getByRole("button", { name: "계속 쓰기" }).click();
      await expect(note).toHaveValue("마음이 모였어요");
      await tab.click();
      await page.getByRole("button", { name: "지우고 나가기" }).click();
      await expect(page).toHaveURL(/\/ask$/);
    });

    test("모음 이름: 적다 닫으면 묻고, 만들면 묻지 않으며 뒤로 가기 한 번에 앞 화면이다", async ({ page }) => {
      const title = "쓰던 모음 이름을 지우고 나갈까요?";
      await signUp(page, "leave-collection");
      await page.goto("/garden");
      await page.goto("/bookmarks?filter=collections");
      await page.getByRole("button", { name: "새 모음 만들기" }).click();
      const create = page.getByRole("dialog", { name: "새 모음 만들기" });
      const name = page.getByRole("textbox", { name: "모음 이름" });
      await name.pressSequentially("아침 말씀");
      await page.goBack();
      await expect(confirmOf(page, title)).toBeVisible();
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

    test("묵상: 가입하고 이름을 고쳐 돌아와도 글이 남고, 돌아온 화면은 나갈 때만 한 번 묻는다", async ({ page }) => {
      test.setTimeout(60_000);
      const title = "쓰던 묵상을 지우고 나갈까요?";
      const box = await openReflection(page);
      const summary = page.url();
      await box.pressSequentially("양심이 붙잡았어요");
      await page.getByRole("button", { name: "로그인하고 저장하기" }).first().click();
      const email = `leave-meditate-${Date.now()}@example.com`;
      await setFakeGoogleIdentity(page, { sub: email, email, name: "나가기" });
      const login = page.getByRole("dialog", { name: "묵상을 저장할까요?" });
      await login.getByRole("button", { name: "로그인하고 저장하기" }).click();
      await page.getByRole("button", { name: "Google로 계속하기" }).click();
      // 이름을 고쳐야 이름 화면도 기록 한 칸을 넣는다 — 그 칸을 치우고 돌아온 화면이 곧바로 자기 칸을 넣는다
      await page.getByRole("textbox", { name: "이름", exact: true }).fill("아침이");
      await page.getByRole("button", { name: "이 이름으로 시작" }).click();
      await expect(page).toHaveURL(summary);
      // 묻는 창이 잘못 떠 있으면 카드를 넘기지 못한다
      await page.getByRole("button", { name: REFLECTION }).click();
      await expect(box).toHaveValue("양심이 붙잡았어요");
      await expect(page.getByRole("dialog")).toHaveCount(0);

      await page.goBack();
      await expect(confirmOf(page, title)).toBeVisible();
      await page.getByRole("button", { name: "계속 쓰기" }).click();
      await expect(box).toHaveValue("양심이 붙잡았어요");
      if (label === "PC") {
        await page.getByRole("navigation", { name: "위치" }).getByRole("link", { name: "말씀", exact: true }).click();
        await expect(confirmOf(page, title)).toBeVisible();
        await page.getByRole("button", { name: "지우고 나가기" }).click();
        await expect(page).toHaveURL(/\/library$/);
        await page.goBack();
        await expect(page).toHaveURL(summary);
        await page.getByRole("button", { name: REFLECTION }).click();
        await expect(box).toHaveValue("");
        await page.goBack();
      } else {
        await page.goBack();
        await page.getByRole("button", { name: "지우고 나가기" }).click();
      }
      // 돌아온 화면 앞은 로그인 화면이고, 그 앞은 적던 요약과 목록이다 — 로그인하러 떠날 때 넣어 둔 칸이 남지 않는다
      await expect(page).toHaveURL(/\/onboarding\?returnTo=/);
      // 다시 읽는 문서라 화면이 다 뜬 뒤에 뒤로 간다 — 그 전에 가면 hydration 이 어긋난다
      await expect(page.getByText("이미 로그인돼 있어요")).toBeVisible();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await page.goBack();
      await expect(page).toHaveURL(summary);
      await page.goBack();
      await expect(page).toHaveURL(/\/summaries$/);
    });

    test("묵상: 로그인 화면에서 뒤로 온 뒤 [지우고 나가기] 한 번에 앞 화면이다", async ({ page }) => {
      const box = await openReflection(page);
      const summary = page.url();
      await box.pressSequentially("양심이 붙잡았어요");
      await page.getByRole("button", { name: "로그인하고 저장하기" }).first().click();
      const login = page.getByRole("dialog", { name: "묵상을 저장할까요?" });
      await login.getByRole("button", { name: "로그인하고 저장하기" }).click();
      await expect(page).toHaveURL(/\/onboarding\?returnTo=/);

      await page.goBack();
      await expect(page).toHaveURL(summary);
      await page.getByRole("button", { name: REFLECTION }).click();
      await expect(box).toHaveValue("양심이 붙잡았어요");
      await page.goBack();
      await expect(confirmOf(page, "쓰던 묵상을 지우고 나갈까요?")).toBeVisible();
      await page.getByRole("button", { name: "지우고 나가기" }).click();
      await expect(page).toHaveURL(/\/summaries$/);
    });

    test("묵상: 앱 안 링크는 묻고, 근거 미리보기는 묻지 않으며 글이 남는다", async ({ page }) => {
      const title = "쓰던 묵상을 지우고 나갈까요?";
      await signUp(page, "leave-reflection");
      const box = await openReflection(page);
      const summary = page.url();
      await box.pressSequentially("공기를 잊고 지냈어요");
      const next = page.getByRole("link", { name: /^(전체 요약|다음 요약)$/ });
      await next.click();
      await expect(confirmOf(page, title)).toBeVisible();
      await page.getByRole("button", { name: "계속 쓰기" }).click();

      const evidence = "근거 확인하기";
      await page.getByRole("button", { name: evidence }).click();
      await page.getByRole("region", { name: evidence }).getByRole("link").first().click();
      await expect(page.getByRole("navigation", { name: "근거 넘기기" })).toBeVisible();
      await expect(page).toHaveURL(`${summary}?ev=1`);
      await expect(confirmOf(page, title)).toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(page).toHaveURL(summary);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await page.getByRole("button", { name: REFLECTION }).click();
      await expect(box).toHaveValue("공기를 잊고 지냈어요");

      await next.click();
      await page.getByRole("button", { name: "지우고 나가기" }).click();
      await expect(page).not.toHaveURL(summary);
      await page.goBack();
      await expect(page).toHaveURL(summary);
      await page.goBack();
      await expect(page).toHaveURL(/\/summaries$/);
    });

    test("질문 상세: 이어 쓰던 글이 있으면 다시 묻기 전에 묻고, 나가면 빈 칸의 새 답으로 간다", async ({ page }) => {
      const title = "쓰던 질문을 지우고 나갈까요?";
      const answerUrl = /\/ask\/[0-9a-f-]{36}$/;
      await signUp(page, "leave-again");
      await page.goto("/ask/new");
      await page.getByRole("textbox", { name: "무엇이 궁금하세요?" }).pressSequentially("정성은 무엇인가요");
      await page.getByRole("button", { name: "보내기" }).click();
      await expect(page).toHaveURL(answerUrl);
      const answer = page.url();
      const follow = page.getByRole("textbox", { name: "이어서 질문하기" });
      await expect(follow).toBeEnabled();
      await follow.pressSequentially("한 가지 더");
      const again = page.getByRole("button", { name: "다시 묻기", exact: true });
      await again.click();
      await expect(confirmOf(page, title)).toBeVisible();
      await page.getByRole("button", { name: "계속 쓰기" }).click();
      await expect(follow).toHaveValue("한 가지 더");
      await expect(page).toHaveURL(answer);

      await again.click();
      await page.getByRole("button", { name: "지우고 나가기" }).click();
      await expect(page).not.toHaveURL(answer);
      await expect(page).toHaveURL(answerUrl);
      await expect(follow).toBeEnabled();
      await expect(follow).toHaveValue("");
      await page.goBack();
      await expect(page).toHaveURL(answer);
    });

    test("설정의 이름 바꾸기: 고치다 닫으면 묻고, 버리고 다시 열면 원래 이름이다", async ({ page }) => {
      const title = "쓰던 이름을 지우고 나갈까요?";
      await signUp(page, "leave-name");
      await page.goto("/garden");
      await page.goto("/settings");
      const close = page.getByRole("dialog", { name: "계정 관리" }).getByRole("button", { name: "닫기" });
      const name = page.getByRole("textbox", { name: "이름", exact: true });
      const openName = async () => {
        await page.getByRole("button", { name: /계정 관리/ }).click();
        await page.getByRole("button", { name: "이름 바꾸기" }).click();
      };

      await openName();
      await name.fill("아침이");
      await close.click();
      await expect(confirmOf(page, title)).toBeVisible();
      await page.getByRole("button", { name: "계속 쓰기" }).click();
      await expect(name).toHaveValue("아침이");
      await close.click();
      await page.getByRole("button", { name: "지우고 나가기" }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);

      await openName();
      await expect(name).toHaveValue("나가기");
      await close.click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await page.goBack();
      await expect(page).toHaveURL(/\/garden$/);
    });
  });
}
