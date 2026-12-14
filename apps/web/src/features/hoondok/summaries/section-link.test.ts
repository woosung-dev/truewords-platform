import { describe, expect, it } from "vitest";
import { leafTitle, summariesAt, summaryHome, summaryPositionSet } from "./section-link";

// 운영 목차 모양을 줄인 것: 참부모경은 장(2단계) 아래 절(3단계) 칸이 있고, 천성경·평화경·창조원리는 2단계까지다.
const sec = (position: number, level: number, title: string, start: number, end: number) => ({
  position,
  level,
  title,
  start_chunk_index: start,
  end_chunk_index: end,
});
const CHAMBUMO = [
  sec(1, 1, "참부모님 현현과 참부모시대", 15, 400),
  sec(3, 2, "참부모의 복귀섭리사적 의미", 15, 111),
  sec(4, 3, "참부모는 인류의 참시조", 15, 27),
  sec(5, 3, "재림주 참아버지와 성신실체 참어머니", 28, 67),
];
const CHANGJO = [
  sec(1, 1, "창조원리", 0, 45),
  sec(2, 2, "하나님의 이성성상과 피조세계", 0, 12),
  sec(3, 3, "하나님의 이성성상", 0, 9),
];

describe("요약 ↔ 목차 칸 연결", () => {
  it("절 제목의 번호·날짜를 뗀다", () => {
    expect(leafTitle("제1편 · 제1장 · 1절 참부모는 인류의 참시조")).toBe("참부모는 인류의 참시조");
    expect(leafTitle("제1장 창조원리 · 제1절 하나님의 이성성상과 피조세계")).toBe("하나님의 이성성상과 피조세계");
    expect(leafTitle("제1편 · 2. 인간에 대한 하나님의 소망 (1973.10.20)")).toBe("인간에 대한 하나님의 소망");
  });
  it("참부모경 절 요약은 하위 절 칸에 붙고, 장 칸은 절 요약을 모두 모은다", () => {
    const items = [
      { id: "a", section_position: 3, group_title: "제1편 · 제1장 · 1절 참부모는 인류의 참시조" },
      { id: "b", section_position: 3, group_title: "제1편 · 제1장 · 2절 재림주 참아버지와 성신실체 참어머니" },
    ];
    expect(summaryHome(items[0], CHAMBUMO)).toBe(4);
    expect(summariesAt(items, CHAMBUMO, 4)).toEqual({ items: [items[0]], scope: "절" });
    expect(summariesAt(items, CHAMBUMO, 3)).toEqual({ items, scope: "장" });
    expect([...summaryPositionSet(items, CHAMBUMO)].sort()).toEqual([3, 4, 5]);
  });
  it("하위 칸 제목이 다르면(창조원리·천성경) section_position 칸 그대로다", () => {
    const item = { section_position: 2, group_title: "제1장 창조원리 · 제1절 하나님의 이성성상과 피조세계" };
    expect(summaryHome(item, CHANGJO)).toBe(2);
    expect(summariesAt([item], CHANGJO, 2).items).toHaveLength(1);
    expect(summariesAt([item], CHANGJO, 3).items).toHaveLength(0);
    expect(summaryHome({ section_position: 9, group_title: "x" }, CHANGJO)).toBe(9);
  });
});
