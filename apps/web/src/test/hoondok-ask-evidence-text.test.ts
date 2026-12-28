import { describe, expect, it } from "vitest";
import { citedLines, readEvidence, reflowEvidence } from "@/features/hoondok/ask/evidence-text";

// 근거 글 다시 잇기·형광펜 고르기. 예문은 실제 검색 청크의 모양(PDF 줄바꿈·쪽 머리말·출처 괄호·절 번호)을 줄인 것이다.
const PDF = [
  "90    천일국 뜻길",
  "하는 훈독회의 시대를 여는 것이다. 그래서 24시간 어디에 가든지 말씀을 피할 ",
  "수 없는 환경을 만들어 놓아야 한다. (296-217, 1998.11.10)",
  "훈독(訓讀)이라는 글자를 아는가? 물은 높은 곳에서 낮은 곳으로 흘러간다. 형님으로부터 동",
  "생으로 흘러가야 된다. 천금만금 이상의 가치로서 전수해 주면 통일천하가 된다. 지상천",
  "국, 천상천국이 달성된다. (297-304, ",
  "1998.12.22)",
  "훈독회의 말씀은 선생님이 싸워 나온 전승의 기록, 승리한 전통의 기록이",
  "다. 여러분이 지상에 착지할 수 있는",
].join("\n");

describe("근거 글 다시 잇기", () => {
  it("쪽 머리말을 빼고, 줄 끝 공백이 있으면 띄우고 없으면 붙이며, 출처 괄호 뒤에서 문단을 나눈다", () => {
    expect(reflowEvidence(PDF)).toEqual([
      "하는 훈독회의 시대를 여는 것이다. 그래서 24시간 어디에 가든지 말씀을 피할 수 없는 환경을 만들어 놓아야 한다. (296-217, 1998.11.10)",
      "훈독(訓讀)이라는 글자를 아는가? 물은 높은 곳에서 낮은 곳으로 흘러간다. 형님으로부터 동생으로 흘러가야 된다. 천금만금 이상의 가치로서 전수해 주면 통일천하가 된다. 지상천국, 천상천국이 달성된다. (297-304, 1998.12.22)",
      "훈독회의 말씀은 선생님이 싸워 나온 전승의 기록, 승리한 전통의 기록이다. 여러분이 지상에 착지할 수 있는",
    ]);
  });

  it("문장이 끝난 짧은 줄 뒤에서 문단을 나눈다", () => {
    const text =
      "바다의 생수는 일년 십년을 가도 안 썩는 거예요. 움직여야 돼요, 물과 \n같이. \n훈독, ‘독(讀)’ 자는 ‘말씀 언(言)’ 변에 ‘팔 매(賣)’예요.";
    expect(reflowEvidence(text)).toEqual([
      "바다의 생수는 일년 십년을 가도 안 썩는 거예요. 움직여야 돼요, 물과 같이.",
      "훈독, ‘독(讀)’ 자는 ‘말씀 언(言)’ 변에 ‘팔 매(賣)’예요.",
    ]);
  });

  it("조판 줄바꿈이 없는 글(docx)은 줄마다 문단이고 절 번호·출처 괄호를 말씀과 나눈다", () => {
    const long = "훈독회는 눈물 없이는 할 수 없습니다. ".repeat(5).trim();
    const read = readEvidence(`23 ${long} (324-027, 2000.06.04)\n24 ${long} (292-216, 1998.04.17) p. 1364`);
    expect(read.paras.map((para) => para.verse)).toEqual(["23", "24"]);
    expect(read.paras[1].parts.at(-1)).toEqual({ text: "(292-216, 1998.04.17) p. 1364", kind: "ref" });
    expect(read.isCutBefore).toBe(false);
    expect(read.isCutAfter).toBe(false);
  });
});

describe("형광펜 고르기", () => {
  it("답이 이 근거를 설명한 줄과 가장 가까운 문장 둘에 치고, 글자는 그대로 둔다", () => {
    const hint =
      "[2] 천일국 뜻길 — 훈독회의 말씀은 참부모님께서 싸워 나오신 승리한 전통의 기록이며, 높은 곳에서 낮은 곳으로 흘려보내듯 전수할 때 지상천국과 천상천국이 달성된다고 말씀하십니다.";
    const read = readEvidence(PDF, hint);
    expect(read.marked).toEqual([
      "지상천국, 천상천국이 달성된다.",
      "훈독회의 말씀은 선생님이 싸워 나온 전승의 기록, 승리한 전통의 기록이다.",
    ]);
    expect(read.paras.map((para) => para.parts.map((part) => part.text).join(""))).toEqual(reflowEvidence(PDF));
    // 쪽 머리말 뒤 문장 가운데에서 시작하고, 마지막 문장은 끝나지 않았다
    expect(read.isCutBefore).toBe(true);
    expect(read.isCutAfter).toBe(true);
  });

  it("설명 줄이 없거나 어미만 겹치면 치지 않는다", () => {
    expect(readEvidence(PDF).marked).toEqual([]);
    expect(readEvidence("참사랑은 직단거리를 갑니다.", "정성은 기간을 정해 드리는 실천입니다 [1].").marked).toEqual([]);
  });

  it("답에서 근거 번호가 붙은 줄을 번호별로 모은다", () => {
    const lines = citedLines("머리말\n- [1] 천성경 — 첫 설명\n- [2] 평화경 — 둘째 설명\n맺음 [1, 2].");
    expect(lines.get(1)).toContain("첫 설명");
    expect(lines.get(1)).toContain("맺음");
    expect(lines.get(2)).not.toContain("첫 설명");
    expect(lines.get(3)).toBeUndefined();
  });
});
