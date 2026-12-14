import { execFileSync } from "node:child_process";
import path from "node:path";
import type { Page } from "@playwright/test";
import { expect, test, waitPastKstDayStart } from "./hoondok-test";

// 편성 없는 날(C3 안 A). 시드는 KST 오늘부터 20일분이라 오늘 편성 행을 DB fixture 로 60일 뒤로 옮겨
// 진짜 빈 날(행 없음)을 만들고, 끝나면 반드시 되돌린다. 관리자 편성 API 는 제거했다(격리 truewords_e2e 에서만 돈다).
// workers=1 이라 다른 스펙과 겹치지 않는다. 합성 코퍼스 "말씀선집 355권"(seed_hoondok_journey.py)으로 이어 읽기 기록을 만든다.
const API_DIR = path.resolve(__dirname, "../../apps/api");
const volume = "말씀선집 355권";
const wordsPath = `/words/${encodeURIComponent(volume)}`;

// reading_date 가 from 인 편성 1행을 to 로 옮기고 옮긴 행 수를 출력한다.
const MOVE_PY = `
import asyncio, os, sys
from datetime import date
from urllib.parse import urlparse
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

url = os.environ["DATABASE_URL"]
if urlparse(url).path != "/truewords_e2e":
    raise SystemExit("e2e fixture 는 truewords_e2e 에서만 돈다")
src, dst = date.fromisoformat(sys.argv[1]), date.fromisoformat(sys.argv[2])

async def main():
    engine = create_async_engine(url)
    async with engine.begin() as conn:
        result = await conn.execute(text("UPDATE daily_readings SET reading_date = :dst WHERE reading_date = :src"), {"src": src, "dst": dst})
        print(result.rowcount)
    await engine.dispose()

asyncio.run(main())
`;

function kstToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function addDaysIso(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

function moveReading(from: string, to: string): number {
  const out = execFileSync("uv", ["run", "--frozen", "python", "-c", MOVE_PY, from, to], {
    cwd: API_DIR,
    stdio: "pipe",
    env: process.env,
  });
  return Number(out.toString().trim());
}

let moved: { from: string; to: string } | null = null;

function missionOrder(page: Page) {
  return page
    .locator(".missions > *")
    .evaluateAll((nodes) => nodes.map((node) => node.querySelector(".mission__kind")?.textContent ?? ""));
}

test.describe.configure({ mode: "serial" });

// biome-ignore lint/correctness/noEmptyPattern: Playwright hook 은 첫 인자를 구조 분해로 받아야 한다
test.beforeAll(async ({}, testInfo) => {
  // 오늘 편성을 옮긴 뒤 하루 경계(KST 05시)를 넘기면 빈 날이 아니게 된다 — 파일 전체(약 20초)와 테스트별 대기 창(2분)을 넘는 창으로 먼저 기다린다.
  await waitPastKstDayStart(240_000, testInfo);
  const today = kstToday();
  const later = addDaysIso(today, 60);
  // 시드 전제 — 오늘 편성이 있어야 비울 수 있다
  expect(moveReading(today, later)).toBe(1);
  moved = { from: today, to: later };
});

test.afterAll(() => {
  if (moved) moveReading(moved.to, moved.from);
});

test("기록 없음: 홈 실천은 이어 읽기 → 기도하기, 함께 읽기 숫자 없음 · 훈독하기는 서고가 주 버튼", async ({ page }) => {
  await page.goto("/");
  // 홈 맨 위 판은 오늘의 책갈피라 편성 유무와 무관하다 — 빈 날 안내는 /read 가 갖는다
  await expect(page.locator(".home-board")).toBeVisible();
  await expect(page.getByText("오늘은 정해진 말씀이 없어요")).toHaveCount(0);
  await expect.poll(() => missionOrder(page)).toEqual(["말씀 읽기 · 이어 읽기", "기도하기 · 1분 · 준비 중"]);
  await expect(page.locator('.missions a[href="/library"]')).toHaveCount(1);
  await expect(page.getByText(/기다리고 있어요|편성되면|오늘 말씀 대신/)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "함께 읽는 사람들" })).toHaveCount(0);

  await page.goto("/read");
  await expect(page.locator(".empty__title")).toHaveText("오늘은 정해진 말씀이 없어요");
  const primary = page.getByRole("link", { name: "말씀 서고에서 고르기" });
  await expect(primary).toHaveAttribute("href", "/library");
  await expect(page.locator(".scripture")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "훈독 완료" })).toHaveCount(0);
});

test("이 기기에서 읽던 곳이 있으면 홈 실천 첫 카드와 훈독하기 첫 행동이 이어 읽기다", async ({ page }) => {
  await page.goto(wordsPath);
  await expect(page.getByRole("article", { name: "원문 본문" })).toContainText("1번째 합성 문장");

  await page.goto("/");
  const first = page.locator(".missions > .mission").first();
  await expect(first.locator(".mission__meta")).toHaveText("1단락부터 이어 읽어요 · 이 기기에서 읽던 곳");

  await page.goto("/read");
  const resume = page.locator(".day-go .card.resume");
  await expect(resume).toContainText("1단락부터 이어 읽어요");
  await expect(page.getByRole("link", { name: "말씀 서고로 가기" })).toBeVisible();
  await resume.click();
  await expect(page).toHaveURL(/\/words\/.+\?at=0&from=resume$/);
  await expect(page.getByRole("status").filter({ hasText: "여기서부터 이어 읽어요" })).toBeVisible();
});
