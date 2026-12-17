// 홈 "오늘의 하늘": 새벽은 05시에 시작하고 나머지 시간대는 그 달 서울 일출·일몰(KST)로 고르며, 평소에는 오늘의 별 하나, 토요일 밤에는 이번 주 켠 별을 이은 별자리다.
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { WeekConstellation } from "@/components/hoondok";
import { SKY_OWL } from "@/features/hoondok/components/home-sky";
import { litChain, msUntilNextSlot, skySlotAt } from "@/features/hoondok/sky";

/** KST 시각 → Date */
const kst = (hhmm: string) => new Date(`2026-11-09T${hhmm}:00+09:00`);

describe("skySlotAt (월별 서울 일출·일몰)", () => {
  // 11월: 일출 07:10 · 일몰 17:25 → 새벽 05:00(고정) · 낮 07:40 · 저녁 16:55 · 밤 18:25
  it.each([
    ["04:59", "night"],
    ["05:00", "dawn"],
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
    expect(msUntilNextSlot(kst("22:00"))).toBe(7 * 60 * 60_000);
    expect(msUntilNextSlot(kst("01:00"))).toBe(4 * 60 * 60_000);
  });

  it("달이 바뀌는 밤에도 다음 날 05시 새벽까지 센다 — 11/30 22:00 → 12/1 05:00", () => {
    expect(msUntilNextSlot(new Date("2026-11-30T22:00:00+09:00"))).toBe(7 * 60 * 60_000);
  });

  it("시간대별 부엉이는 시각으로만 정해진다", () => {
    expect(SKY_OWL).toEqual({ dawn: "welcome", day: "welcome", dusk: "rest", night: "rest" });
  });
});

describe("litChain (토요일 밤 별자리 선)", () => {
  it("켠 별만 요일 순서대로 잇고 빈 날은 건너 잇는다", () => {
    expect(litChain([true, true, false, true, true, false, true])).toEqual([
      [0, 1],
      [1, 3],
      [3, 4],
      [4, 6],
    ]);
  });
  it("하루만 켰거나 아무 날도 없으면 선이 없다", () => {
    expect(litChain([false, false, true, false, false, false, false])).toEqual([]);
    expect(litChain([])).toEqual([]);
  });
  it("일주일을 다 켜면 여섯 선이 일→토로 이어진다", () => {
    expect(litChain(Array(7).fill(true))).toHaveLength(6);
  });
});

describe("WeekConstellation (하늘의 별)", () => {
  const week = [true, true, false, true, false, false, false];

  it("평소에는 오늘의 별 하나만 두고 선·요일 글자가 없다", () => {
    const { container } = render(<WeekConstellation todayWeekday={3} doneByDay={week} />);
    const days = container.querySelectorAll(".week__day");
    expect(days).toHaveLength(1);
    expect(days[0]).toHaveAttribute("aria-label", "오늘 · 훈독 완료");
    expect(days[0]).toHaveAttribute("data-today");
    expect(container.querySelectorAll(".week__lines")).toHaveLength(0);
    expect(container.querySelector("ol")).toHaveAttribute("aria-label", "오늘의 별");
    expect(container).not.toHaveTextContent(/[일월화수목금토]/);
  });

  it("훈독 전 오늘의 별은 빈 별이다", () => {
    const { container } = render(<WeekConstellation todayWeekday={2} doneByDay={week} />);
    const day = container.querySelector(".week__day");
    expect(day).toHaveAttribute("aria-label", "오늘");
    expect(day).not.toHaveAttribute("data-done");
  });

  it("토요일 밤에는 이번 주 켠 별을 이어 별자리를 그린다", () => {
    const { container } = render(
      <WeekConstellation todayWeekday={6} doneByDay={[...week.slice(0, 6), true]} isWeekShown />,
    );
    expect(container.querySelector("ol")).toHaveAttribute("aria-label", "이번 주 별자리");
    // 켠 별 4개(일·월·수·토), 좁은 화면·넓은 화면 두 벌 × 선 3개
    expect(container.querySelectorAll(".week__day[data-done]")).toHaveLength(4);
    expect(container.querySelectorAll(".week__lines--narrow line")).toHaveLength(3);
    expect(container.querySelectorAll(".week__lines--wide line")).toHaveLength(3);
    expect(container.querySelector(".week__day[data-today]")).toHaveAttribute("aria-label", "오늘 · 훈독 완료");
  });

  it("토요일 밤이라도 켠 별이 하나면 선 없이 별만 둔다", () => {
    const { container } = render(
      <WeekConstellation todayWeekday={6} doneByDay={[false, false, true, false, false, false, false]} isWeekShown />,
    );
    expect(container.querySelectorAll(".week__day")).toHaveLength(2);
    expect(container.querySelectorAll(".week__lines")).toHaveLength(0);
  });
});
