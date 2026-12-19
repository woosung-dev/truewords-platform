import { describe, expect, it } from "vitest";
import { pickGreeting, SKY_GREETINGS, SUNDAY_GREETING } from "@/features/hoondok/greeting";
import type { SkySlot } from "@/features/hoondok/sky";

const SLOTS: SkySlot[] = ["dawn", "day", "dusk", "night"];

// 하늘 인사는 390px 화면에서 별·부엉이를 비켜 한 줄에 들어가야 한다(결정 5).
// 밤은 토요일 별자리(150px)가 오른쪽 위를 차지해 글자 칸이 더 좁다.
describe("하늘 한 줄 인사", () => {
  it("모든 인사가 짧은 한 줄이다(밤은 더 짧다)", () => {
    for (const slot of SLOTS) {
      const limit = slot === "night" ? 11 : 14;
      for (const line of SKY_GREETINGS[slot]) {
        expect(line.length, line).toBeLessThanOrEqual(limit);
        expect(line).not.toContain("\n");
      }
    }
    expect(SUNDAY_GREETING.length).toBeLessThanOrEqual(14);
  });

  it("일요일에는 시간대와 상관없이 주일 인사를 쓴다", () => {
    for (const slot of SLOTS) expect(pickGreeting(slot, "2026-12-20")).toBe(SUNDAY_GREETING);
  });

  it("같은 날·같은 시간대면 같은 인사, 그 시간대 풀에서 고른다", () => {
    const line = pickGreeting("dawn", "2026-12-17");
    expect(pickGreeting("dawn", "2026-12-17")).toBe(line);
    expect(SKY_GREETINGS.dawn).toContain(line);
  });
});
