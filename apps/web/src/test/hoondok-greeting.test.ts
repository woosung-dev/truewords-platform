import { describe, expect, it } from "vitest";
import { CLOSING_NIGHT_GREETING, pickGreeting, SKY_GREETINGS, SUNDAY_GREETING } from "@/features/hoondok/greeting";
import type { SkySlot } from "@/features/hoondok/sky";

const SLOTS: SkySlot[] = ["dawn", "day", "dusk", "night"];
const THURSDAY = "2026-12-17";
const SUNDAY = "2026-12-20";
const SATURDAY = "2026-12-19";

// 시간대 기본 인사는 두 줄이고, 한 줄은 360px 화면에서 별·부엉이를 비킨 글자 칸에 들어가야 한다.
// 토요일 밤은 별자리(150px)가 오른쪽 위를 차지해 글자 칸이 더 좁아 짧은 한 줄을 쓴다.
describe("하늘 인사", () => {
  it("시간대 기본 인사는 두 줄이고 줄마다 글자 칸에 들어가는 길이다", () => {
    for (const slot of SLOTS) {
      for (const text of SKY_GREETINGS[slot]) {
        const lines = text.split(/\n|\{m\}/);
        expect(lines, text).toHaveLength(2);
        for (const line of lines) expect(line.replace("{pc}", "").trim().length, text).toBeLessThanOrEqual(17);
      }
    }
  });

  it("토요일 밤(별자리가 보이는 때)에만 짧은 한 줄 인사를 쓴다", () => {
    expect(CLOSING_NIGHT_GREETING.length).toBeLessThanOrEqual(12);
    expect(pickGreeting("night", SATURDAY)).toBe(CLOSING_NIGHT_GREETING);
    for (const slot of ["dawn", "day", "dusk"] as const) {
      expect(SKY_GREETINGS[slot]).toContain(pickGreeting(slot, SATURDAY));
    }
  });

  it("일요일에는 시간대와 상관없이 주일 인사를 쓴다", () => {
    expect(SUNDAY_GREETING.length).toBeLessThanOrEqual(16);
    for (const slot of SLOTS) expect(pickGreeting(slot, SUNDAY)).toBe(SUNDAY_GREETING);
  });

  it("평일은 매월 1일이어도 같은 날·같은 시간대에 같은 기본 인사를 그 시간대 묶음에서 고른다", () => {
    for (const date of [THURSDAY, "2026-12-01"]) {
      for (const slot of SLOTS) {
        const line = pickGreeting(slot, date);
        expect(SKY_GREETINGS[slot]).toContain(line);
        expect(pickGreeting(slot, date)).toBe(line);
      }
    }
  });
});
