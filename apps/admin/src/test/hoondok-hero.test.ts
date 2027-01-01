import type { HeroImage, HeroPeriod } from "@truewords/api-client-ts/types";
import { describe, expect, it } from "vitest";
import { changesFor, previewImage, sceneSets, slots } from "@/features/hoondok/hero/schedule";

const period: HeroPeriod = {
  slot: "night",
  starts_at: "2026-12-19T18:15:00+09:00",
  image: "today",
  source: "date",
  default_image: "original",
  weekly_image: "weekly",
  weekly_override: true,
  focus: 78,
};

describe("홈 배경 편성", () => {
  it("날짜 해제는 주차 편성, 주차 해제는 기본 그림을 미리 보여준다", () => {
    expect(previewImage(period, "date", {})).toBe("today");
    expect(previewImage(period, "week", {})).toBe("weekly");
    expect(previewImage(period, "date", { night: null })).toBe("weekly");
    expect(previewImage(period, "week", { night: null })).toBe("original");
  });
  it("해제와 수정만 전송하고, 원래대로 되돌린 시간대와 손대지 않은 시간대는 유지한다", () => {
    const periods: HeroPeriod[] = slots.map((slot) => ({ ...period, slot }));
    expect(changesFor(periods, "date", { dawn: "today", dusk: "new", night: null })).toEqual([
      { slot: "dusk", image: "new" },
      { slot: "night", image: null },
    ]);
    expect(changesFor(periods, "week", { night: "weekly" })).toEqual([]);
  });
  it("주차 그림과 같은 날짜 지정도 명시적으로 지정하면 이후 주차 변경의 영향을 받지 않는다", () => {
    const inherited: HeroPeriod = { ...period, source: "week", image: "weekly" };
    expect(changesFor([inherited], "date", { night: "weekly" })).toEqual([{ slot: "night", image: "weekly" }]);
    expect(changesFor([inherited], "date", { night: null })).toEqual([]);
  });
  it("네 시간대가 있는 장면만 묶고 같은 이름의 업로드는 섞지 않는다", () => {
    const images: HeroImage[] = slots.map((slot) => ({
      key: slot,
      category: "1주",
      title: "호수",
      slot,
      scene: "호수",
    }));
    expect(sceneSets(images.slice(1))).toEqual([]);
    const sets = sceneSets([...images.reverse(), { key: "custom", title: "호수", category: "1주" }]);
    expect(sets).toHaveLength(1);
    expect(sets[0].images).toEqual({ dawn: "dawn", day: "day", dusk: "dusk", night: "night" });
  });
});
