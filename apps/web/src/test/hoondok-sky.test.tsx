// 홈 "오늘의 하늘": 시간대는 그 달 서울 일출·일몰(KST)로 고르고, 이번 주 별자리 선은 연속으로 이어진 날끼리만 잇는다.
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { WeekConstellation } from "@/components/hoondok";
import { SKY_OWL } from "@/features/hoondok/components/home-sky";
import { constellationLinks, msUntilNextSlot, skySlotAt } from "@/features/hoondok/sky";

/** KST 시각 → Date */
const kst = (hhmm: string) => new Date(`2026-11-09T${hhmm}:00+09:00`);

describe("skySlotAt (월별 서울 일출·일몰)", () => {
  // 11월: 일출 07:10 · 일몰 17:25 → 새벽 06:10 · 낮 07:40 · 저녁 16:55 · 밤 18:25
  it.each([
    ["06:09", "night"],
    ["06:10", "dawn"],
    ["07:39", "dawn"],
    ["07:40", "day"],
    ["16:54", "day"],
    ["16:55", "dusk"],
    ["18:24", "dusk"],
    ["18:25", "night"],
    ["00:00", "night"],
  ] as const)("11월 KST %s 는 %s", (time, slot) => {
    expect(skySlotAt(kst(time))).toBe(slot);
  });

  it("계절마다 경계가 움직인다", () => {
    expect(skySlotAt(new Date("2026-06-15T19:00:00+09:00"))).toBe("day");
    expect(skySlotAt(new Date("2026-01-15T07:00:00+09:00"))).toBe("dawn");
    expect(skySlotAt(new Date("2026-12-15T18:30:00+09:00"))).toBe("night");
  });

  it("기기 시간대와 무관하게 KST 로 고른다 — UTC 22:50 은 KST 다음날 07:50 낮이다", () => {
    expect(skySlotAt(new Date("2026-11-08T22:50:00Z"))).toBe("day");
  });

  it("다음 경계까지 남은 시간을 KST 기준으로 센다(밤 → 다음날 새벽 포함)", () => {
    expect(msUntilNextSlot(kst("07:10"))).toBe(30 * 60_000);
    expect(msUntilNextSlot(kst("16:00"))).toBe(55 * 60_000);
    expect(msUntilNextSlot(kst("22:00"))).toBe((8 * 60 + 10) * 60_000);
    expect(msUntilNextSlot(kst("01:00"))).toBe((5 * 60 + 10) * 60_000);
  });

  it("달이 바뀌는 밤에는 다음 달 새벽 시작까지 센다 — 11/30 22:00 → 12/1 06:35", () => {
    expect(msUntilNextSlot(new Date("2026-11-30T22:00:00+09:00"))).toBe((8 * 60 + 35) * 60_000);
  });

  it("시간대별 부엉이는 시각으로만 정해진다", () => {
    expect(SKY_OWL).toEqual({ dawn: "welcome", day: "cheer", dusk: "rest", night: "reading" });
  });
});

describe("constellationLinks (연속일 선)", () => {
  it("연속으로 이어진 두 날끼리만 잇고 빈 날을 건너뛰지 않는다", () => {
    expect(constellationLinks([true, true, false, true, true, true, false])).toEqual([
      [0, 1],
      [3, 4],
      [4, 5],
    ]);
  });
  it("하루만 읽었거나 아무 날도 없으면 선이 없다", () => {
    expect(constellationLinks([false, false, true, false, false, false, false])).toEqual([]);
    expect(constellationLinks([])).toEqual([]);
  });
  it("일주일을 다 읽으면 여섯 선이 일→토로 이어진다", () => {
    expect(constellationLinks(Array(7).fill(true))).toHaveLength(6);
  });

  it("별자리는 연속 구간마다 선을 그리고 훈독한 날만 data-done 이다", () => {
    const { container } = render(
      <WeekConstellation todayWeekday={3} doneByDay={[true, true, false, true, false, false, false]} />,
    );
    // 좁은 화면·넓은 화면 두 벌 × 선 1개(일-월)
    expect(container.querySelectorAll(".week__lines--narrow line")).toHaveLength(1);
    expect(container.querySelectorAll(".week__lines--wide line")).toHaveLength(1);
    expect(container.querySelectorAll(".week__day[data-done]")).toHaveLength(3);
    expect(container.querySelector(".week__day[data-today]")).toHaveAttribute("aria-label", "수요일 · 훈독 완료");
  });
});
