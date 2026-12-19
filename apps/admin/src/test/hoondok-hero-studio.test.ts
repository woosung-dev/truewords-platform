import { describe, expect, it } from "vitest";
import { blankPrompt, buildPrompt } from "@/features/hoondok/hero/prompts";
import { sceneSets, slots } from "@/features/hoondok/hero/schedule";

describe("배경 제작", () => {
  const data = {
    ...blankPrompt,
    title: "관리자 내부 제목",
    scene: "해변의 소나무",
    style: "직접 지정한 목판화",
    dusk: "파도에 비친 보랏빛",
  };
  it("제작용 요청문에 내부 제목을 넣지 않고 화풍과 장면, 네 시간대를 순서대로 담는다", () => {
    const text = buildPrompt(data, "all");
    expect(text).not.toContain(data.title);
    expect(text).toContain(data.scene);
    expect(text).toContain(data.style);
    expect(text).toContain(data.composition);
    const positions = slots.map((slot) => text.indexOf(data[slot]));
    expect(positions[0]).toBeGreaterThan(0);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });
  it("화풍만 복사하면 기존 장면과 시간대가 포함되지 않는다", () => {
    expect(buildPrompt(data, "style")).toBe(data.style);
  });
  it("자유 작성은 구도 고정이나 출력 수를 덧붙이지 않는다", () => {
    const free = { ...data, method: "free" as const, scene: "다른 장소 네 곳을 그려 주세요." };
    expect(buildPrompt(free, "all")).toBe([data.style, free.scene].join("\n\n"));
    expect(buildPrompt(free, "style")).toBe(data.style);
  });
  it("화풍 전용 문서는 기본 복사에도 화풍만 담는다", () => {
    expect(buildPrompt({ ...data, method: "style", scene: "" }, "all")).toBe(data.style);
  });
  it("한 장을 다시 만들 때 다른 시간대 설명을 섞지 않는다", () => {
    const text = buildPrompt(data, "dusk");
    expect(text).toContain(data.dusk);
    expect(text).toContain(data.style);
    for (const slot of ["dawn", "day", "night"] as const) expect(text).not.toContain(data[slot]);
  });
  it("기본 장면과 이름이 같은 운영 세트도 별개로 유지한다", () => {
    const images = slots.map((slot) => ({ key: slot, scene: "호수", title: "호수", category: "3주", slot }));
    const groups = sceneSets(images, [
      { id: "saved", category: "3주", title: "호수", dawn: "a", day: "b", dusk: "c", night: "d" },
    ]);
    expect(groups).toHaveLength(2);
    expect(groups[0].images.night).toBe("d");
    expect(groups[1].images.night).toBe("night");
  });
});
