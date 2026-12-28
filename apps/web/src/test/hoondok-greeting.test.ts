import { describe, expect, it } from "vitest";
import {
  CLOSING_NIGHT_GREETINGS,
  DONE_GREETINGS,
  NEW_MONTH_GREETING,
  NEW_MONTH_NIGHT_GREETING,
  pickGreeting,
  RETURN_GREETINGS,
  SKY_GREETINGS,
  SUNDAY_GREETING,
  visitOn,
} from "@/features/hoondok/greeting";
import type { SkySlot } from "@/features/hoondok/sky";

const SLOTS: SkySlot[] = ["dawn", "day", "dusk", "night"];
const THURSDAY = "2026-12-17";
const SUNDAY = "2026-12-20";
const FIRST_DAY = "2026-12-01";
// 1일이 일요일인 날
const FIRST_SUNDAY = "2026-11-01";
const ALL_MOMENTS = { isReturning: true, isDone: true };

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

  it("그 밖의 인사는 짧은 한 줄이다(밤은 더 짧다)", () => {
    for (const slot of SLOTS) {
      const limit = slot === "night" ? 12 : 16;
      for (const line of DONE_GREETINGS[slot]) {
        expect(line.length, line).toBeLessThanOrEqual(limit);
        expect(line).not.toContain("\n");
      }
    }
    for (const line of CLOSING_NIGHT_GREETINGS) expect(line.length, line).toBeLessThanOrEqual(12);
    for (const line of RETURN_GREETINGS) expect(line.length, line).toBeLessThanOrEqual(12);
    expect(SUNDAY_GREETING.length).toBeLessThanOrEqual(16);
    expect(NEW_MONTH_GREETING.length).toBeLessThanOrEqual(16);
  });

  it("매월 1일이 가장 먼저다 — 1일이 주일이어도, 돌아온 날·마친 뒤여도", () => {
    for (const slot of SLOTS) {
      expect(pickGreeting(slot, FIRST_DAY, ALL_MOMENTS)).toBe(NEW_MONTH_GREETING);
      expect(pickGreeting(slot, FIRST_SUNDAY)).toBe(NEW_MONTH_GREETING);
    }
  });

  it("1일이 토요일 밤(별자리가 보이는 때)이면 별자리 옆 한 줄에 맞춘 짧은 문장이다", () => {
    // 2027-05-01 은 토요일
    expect(pickGreeting("night", "2027-05-01", { isReturning: false, isDone: false, isClosingNight: true })).toBe(
      NEW_MONTH_NIGHT_GREETING,
    );
    expect(NEW_MONTH_NIGHT_GREETING.length).toBeLessThan(NEW_MONTH_GREETING.length);
    expect(pickGreeting("day", "2027-05-01")).toBe(NEW_MONTH_GREETING);
    expect(pickGreeting("night", FIRST_DAY, { isReturning: false, isDone: false, isClosingNight: true })).toBe(
      NEW_MONTH_GREETING,
    );
  });

  it("토요일 밤(별자리가 보이는 때)에는 짧은 한 줄 인사를 쓴다", () => {
    // 2026-12-19 는 토요일
    const closing = { isReturning: false, isDone: false, isClosingNight: true };
    expect(CLOSING_NIGHT_GREETINGS).toContain(pickGreeting("night", "2026-12-19", closing));
    expect(SKY_GREETINGS.night).toContain(pickGreeting("night", THURSDAY, closing));
    expect(SKY_GREETINGS.day).toContain(pickGreeting("day", "2026-12-19"));
  });

  it("일요일에는 시간대·돌아온 날·마친 뒤와 상관없이 주일 인사를 쓴다", () => {
    for (const slot of SLOTS) {
      expect(pickGreeting(slot, SUNDAY)).toBe(SUNDAY_GREETING);
      expect(pickGreeting(slot, SUNDAY, ALL_MOMENTS)).toBe(SUNDAY_GREETING);
    }
  });

  it("돌아온 날은 마친 뒤보다 먼저이고 하루 내내 같은 문장이다", () => {
    const line = pickGreeting("dawn", THURSDAY, ALL_MOMENTS);
    expect(RETURN_GREETINGS).toContain(line);
    for (const slot of SLOTS) {
      expect(pickGreeting(slot, THURSDAY, { isReturning: true, isDone: false })).toBe(line);
      expect(pickGreeting(slot, THURSDAY, ALL_MOMENTS)).toBe(line);
    }
  });

  it("마친 뒤에는 그 시간대의 마친 뒤 묶음에서 고른다", () => {
    for (const slot of SLOTS) {
      const line = pickGreeting(slot, THURSDAY, { isReturning: false, isDone: true });
      expect(DONE_GREETINGS[slot]).toContain(line);
      expect(pickGreeting(slot, THURSDAY, { isReturning: false, isDone: true })).toBe(line);
    }
  });

  it("아무 순간도 아니면 같은 날·같은 시간대에 같은 기본 인사를 그 시간대 묶음에서 고른다", () => {
    const line = pickGreeting("dawn", THURSDAY);
    expect(pickGreeting("dawn", THURSDAY, { isReturning: false, isDone: false })).toBe(line);
    expect(SKY_GREETINGS.dawn).toContain(line);
  });
});

describe("돌아온 날 판정", () => {
  it("기록이 없는 첫 방문은 돌아온 날이 아니다", () => {
    expect(visitOn(null, THURSDAY)).toEqual({ next: THURSDAY, isReturning: false });
  });

  it("2일 만은 돌아온 날이 아니고 3일 만은 돌아온 날이다", () => {
    expect(visitOn("2026-12-15", THURSDAY)).toEqual({ next: THURSDAY, isReturning: false });
    expect(visitOn("2026-12-14", THURSDAY)).toEqual({ next: "2026-12-17:back", isReturning: true });
  });

  it("돌아온 다음 날은 다시 평소다", () => {
    expect(visitOn("2026-12-16:back", THURSDAY)).toEqual({ next: THURSDAY, isReturning: false });
  });

  it("같은 날 다시 열어도 그날 첫 방문의 판정을 그대로 쓴다", () => {
    const first = visitOn("2026-12-01", THURSDAY);
    expect(first.isReturning).toBe(true);
    expect(visitOn(first.next, THURSDAY)).toEqual(first);
    expect(visitOn(THURSDAY, THURSDAY)).toEqual({ next: THURSDAY, isReturning: false });
  });

  it("달·해가 바뀌어도 날 수로 센다", () => {
    expect(visitOn("2026-12-29", "2027-01-01").isReturning).toBe(true);
    expect(visitOn("2026-12-30", "2027-01-01").isReturning).toBe(false);
  });

  it("깨진 기록이나 오늘보다 뒤의 기록은 첫 방문으로 본다", () => {
    expect(visitOn("garbage", THURSDAY)).toEqual({ next: THURSDAY, isReturning: false });
    expect(visitOn("2026-12-25", THURSDAY)).toEqual({ next: THURSDAY, isReturning: false });
  });
});
