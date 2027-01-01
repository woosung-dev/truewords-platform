import { describe, expect, it } from "vitest";
import { heroClock, validHero } from "@/features/hoondok/hero";

const day = "2026-12-19";
const schedule: unknown = {
  day,
  periods: ["dawn", "day", "dusk", "night"].map((slot, i) => ({
    slot,
    image: `1A-${slot}`,
    starts_at: `${day}T${["05:00", "08:12", "16:45", "18:15"][i]}:00+09:00`,
  })),
};
describe("홈 배경 편성", () => {
  it("서버의 날짜별 경계를 사용하고 자정 이후에도 새벽 5시까지 같은 밤이다", () => {
    if (!validHero(schedule)) throw new Error("편성 검증 실패");
    expect(heroClock(schedule, new Date("2026-12-19T08:11:59+09:00"))).toEqual({ slot: "dawn", delay: 1000 });
    expect(heroClock(schedule, new Date("2026-12-19T08:12:00+09:00")).slot).toBe("day");
    expect(heroClock(schedule, new Date("2026-12-20T04:59:00+09:00"))).toEqual({ slot: "night", delay: 60000 });
    expect(heroClock(schedule, new Date("2026-12-20T05:00:00+09:00")).slot).toBe("dawn");
  });
  it("빈 편성이나 불완전한 응답은 사용하지 않는다", () => {
    if (!validHero(schedule)) throw new Error("편성 검증 실패");
    expect(validHero({ ...schedule, periods: schedule.periods.map((p) => ({ ...p, image: "../file" })) })).toBe(false);
    expect(
      validHero({
        ...schedule,
        periods: schedule.periods.map((p) => ({ ...p, starts_at: "2026-12-19T05:00:00+09:00" })),
      }),
    ).toBe(false);
    for (const focus of [-1, 101, 1.5, "78"])
      expect(validHero({ ...schedule, periods: schedule.periods.map((p) => ({ ...p, focus })) })).toBe(false);
    expect(validHero({ ...schedule, periods: schedule.periods.map((p) => ({ ...p, focus: 0 })) })).toBe(true);
    expect(validHero(null)).toBe(false);
    expect(validHero({ day, periods: [] })).toBe(false);
    expect(validHero({ day, periods: [null, null, null, null] })).toBe(false);
  });
});
