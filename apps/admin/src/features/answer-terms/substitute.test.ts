import { describe, expect, it } from "vitest";
import { applyTermRules, substituteSegments } from "./substitute";

// 서버 엔진(tests/test_term_substitution.py)과 같은 사례 — 미리보기가 실제 답변과 어긋나지 않게 한다.
const RULES = [
  { source: "아멘", target: "아주" },
  { source: "하나님", target: "하늘 부모님" },
];

describe("applyTermRules", () => {
  it.each([
    ["아멘은 기도의 끝입니다.", "아주는 기도의 끝입니다."],
    ["아멘이 울렸다.", "아주가 울렸다."],
    ["아멘을 외쳤다.", "아주를 외쳤다."],
    ["아멘과 함께", "아주와 함께"],
    ["아멘으로 마친다", "아주로 마친다"],
    ["아멘이여!", "아주여!"],
    ["이것은 아멘이다.", "이것은 아주이다."],
    ["하나님은 사랑이시다.", "하늘 부모님은 사랑이시다."],
    ["“하나님의 뜻”이라고 하셨다.", "“하늘 부모님의 뜻”이라고 하셨다."],
  ])("%s → %s", (text, expected) => {
    expect(applyTermRules(text, RULES)).toBe(expected);
  });

  it("ㄹ 받침은 로를 쓴다", () => {
    expect(applyTermRules("아주로 간다", [{ source: "아주", target: "하늘" }])).toBe("하늘로 간다");
    expect(applyTermRules("하늘로 간다", [{ source: "하늘", target: "아멘" }])).toBe("아멘으로 간다");
  });

  it("긴 표현이 먼저이고 바꾼 결과를 다시 바꾸지 않는다", () => {
    const rules = [
      { source: "하나", target: "둘" },
      { source: "하나님", target: "하늘 부모님" },
      { source: "하늘", target: "땅" },
    ];
    expect(applyTermRules("하나님과 하나", rules)).toBe("하늘 부모님과 둘");
  });

  it("규칙이 없으면 그대로", () => {
    expect(applyTermRules("아멘", [])).toBe("아멘");
  });

  it("바뀐 조각은 원래 글을 기억한다", () => {
    expect(substituteSegments("아멘을 외쳤다", RULES)).toEqual([
      { text: "아주를", from: "아멘을" },
      { text: " 외쳤다" },
    ]);
  });
});
