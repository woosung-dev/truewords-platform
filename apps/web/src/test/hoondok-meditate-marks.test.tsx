import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { Verses } from "@/features/hoondok/meditate/components/meditate-word";
import { addMark, markedTexts, mergeRanges, rangesByVerse, removeMark } from "@/features/hoondok/meditate/marks";
import { parseProgress } from "@/features/hoondok/meditate/progress";
import { parseVerses } from "@/features/hoondok/meditate/text";

// 새김 자유 밑줄 — 글자 범위 저장·합치기·지우기·예전 문장 키 호환, 그리고 실제 DOM 선택으로 긋기·지우기.
const VERSES = parseVerses(
  ["1 하나님은 사랑이시다. 사랑은 주는 것이다. (1-1, 59.01.01)", "2 참사랑은 위하여 사는 것이다."],
  1,
  "사랑은 주는 것이다.",
);
// 절 0 본문: "하나님은 사랑이시다. 사랑은 주는 것이다."

describe("marks (글자 범위)", () => {
  it("겹치거나 맞닿은 범위는 하나로 합친다", () => {
    expect(
      mergeRanges([
        { start: 5, end: 8 },
        { start: 0, end: 3 },
        { start: 3, end: 4 },
        { start: 7, end: 10 },
      ]),
    ).toEqual([
      { start: 0, end: 4 },
      { start: 5, end: 10 },
    ]);
  });

  it("긋기는 앞뒤 공백을 빼고, 겹치는 밑줄과 합쳐 한 키로 쓴다", () => {
    let marks = addMark(VERSES, [], 0, { start: 4, end: 11 }); // " 사랑이시다."
    expect(marks).toEqual(["0:5-11"]);
    marks = addMark(VERSES, marks, 0, { start: 9, end: 15 });
    expect(marks).toEqual(["0:5-15"]);
    expect(markedTexts(VERSES, marks)).toEqual(["사랑이시다. 사랑은"]);
    expect(addMark(VERSES, marks, 0, { start: 11, end: 12 })).toEqual(marks); // 공백뿐이면 그대로
  });

  it("지우기는 걸친 부분만 잘라 낸다", () => {
    const marks = removeMark(VERSES, ["0:0-15"], 0, { start: 5, end: 8 });
    expect(rangesByVerse(VERSES, marks).get(0)).toEqual([
      { start: 0, end: 5 },
      { start: 8, end: 15 },
    ]);
  });

  it("예전 문장 키는 그 문장 범위로 읽고, 그 절을 고치면 새 키로 바뀐다", () => {
    expect(markedTexts(VERSES, ["0-1", "1-0"])).toEqual(["사랑은 주는 것이다.", "참사랑은 위하여 사는 것이다."]);
    const next = addMark(VERSES, ["0-1", "1-0"], 0, { start: 0, end: 4 });
    expect(next.sort()).toEqual(["0:0-4", "0:12-23", "1-0"].sort());
  });

  it("원문 밖 범위·없는 절은 버린다", () => {
    expect(markedTexts(VERSES, ["0:100-200", "9:0-3", "5-0"])).toEqual([]);
    expect(markedTexts(VERSES, ["0:19-999"])).toEqual(["것이다."]);
  });

  it("저장본은 새 키와 예전 키를 모두 받고 잘못된 키는 버린다", () => {
    const raw = JSON.stringify({ ...parseProgress(null), marks: ["0:1-4", "0-1", "x", "0:1-4", 7] });
    expect(parseProgress(raw).marks).toEqual(["0:1-4", "0-1"]);
  });
});

function Harness({ initial = [] as string[] }) {
  const [marks, setMarks] = useState(initial);
  return (
    <>
      <Verses verses={VERSES} marks={marks} onChange={setMarks} />
      <output data-testid="marks">{marks.join(",")}</output>
    </>
  );
}

function selectIn(el: Element, start: number, end: number) {
  const text = el.firstChild?.firstChild ?? el.firstChild;
  if (!text) throw new Error("no text");
  const range = document.createRange();
  range.setStart(text, start);
  range.setEnd(text, end);
  const selection = document.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  act(() => {
    document.dispatchEvent(new Event("selectionchange"));
  });
}

describe("Verses (끌어 긋기)", () => {
  it("고른 글자에 밑줄을 긋고, 밑줄을 눌러 지운다", () => {
    const { container } = render(<Harness />);
    const verse = container.querySelector('[data-v="0"]');
    if (!verse) throw new Error("no verse");
    selectIn(verse, 0, 4);
    fireEvent.click(screen.getByRole("button", { name: "고른 글자에 밑줄" }));
    expect(screen.getByTestId("marks").textContent).toBe("0:0-4");
    const mark = screen.getByText("하나님은");
    expect(mark.tagName).toBe("MARK");

    fireEvent.click(mark);
    expect(screen.queryByRole("button", { name: "고른 글자에 밑줄" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "밑줄 지우기" }));
    expect(screen.getByTestId("marks").textContent).toBe("");
    expect(screen.queryByRole("toolbar")).toBeNull();
  });
});

// 밑줄 모드 — jsdom 은 글자 배치가 없어 좌표 → 글자 위치를 가짜로 꽂는다: x 10px 이 첫 절 글자 하나다
function stubCaret(container: HTMLElement) {
  const text = container.querySelector('[data-v="0"]')?.firstChild?.firstChild;
  if (!text) throw new Error("no text");
  const doc = document as unknown as { caretRangeFromPoint?: (x: number, y: number) => Range | null };
  doc.caretRangeFromPoint = (x: number) => {
    const range = document.createRange();
    range.setStart(text, Math.min(Math.round(x / 10), text.textContent?.length ?? 0));
    return range;
  };
  return () => {
    delete doc.caretRangeFromPoint;
  };
}

function drag(target: Element, fromX: number, toX: number) {
  const base = { pointerId: 1, isPrimary: true, button: 0, pointerType: "touch", clientY: 5 };
  fireEvent.pointerDown(target, { ...base, clientX: fromX });
  fireEvent.pointerMove(target, { ...base, clientX: toX });
  fireEvent.pointerUp(target, { ...base, clientX: toX });
}

describe("Verses (밑줄 모드)", () => {
  it("밑줄 긋기를 켜면 기본 선택을 끄고, 그은 글자에 바로 밑줄을 긋는다", () => {
    const { container } = render(<Harness />);
    const root = container.querySelector(".md-verses");
    if (!root) throw new Error("no root");
    const restore = stubCaret(container);
    try {
      fireEvent.click(screen.getByRole("button", { name: "밑줄 긋기" }));
      // 켜면 떠 있던 버튼 자리에 밑줄 모드 막대가 뜬다
      expect(screen.queryByRole("button", { name: "밑줄 긋기" })).toBeNull();
      expect(root).toHaveAttribute("data-pen");
      expect(screen.getByRole("toolbar", { name: "밑줄 모드" })).toBeInTheDocument();

      act(() => drag(root, 40, 0)); // 거꾸로 그어도 앞에서 뒤로 잡는다
      expect(screen.getByTestId("marks").textContent).toBe("0:0-4");
      expect(screen.queryByRole("button", { name: "고른 글자에 밑줄" })).toBeNull();

      fireEvent.click(screen.getByRole("button", { name: "마치기" }));
      expect(root).not.toHaveAttribute("data-pen");
      expect(screen.queryByRole("toolbar", { name: "밑줄 모드" })).toBeNull();
      expect(screen.getByRole("button", { name: "밑줄 긋기" })).toBeInTheDocument();
    } finally {
      restore();
    }
  });

  it("조금만 움직이고 떼면 긋지 않는다(누르기)", () => {
    const { container } = render(<Harness />);
    const root = container.querySelector(".md-verses");
    if (!root) throw new Error("no root");
    const restore = stubCaret(container);
    try {
      fireEvent.click(screen.getByRole("button", { name: "밑줄 긋기" }));
      act(() => drag(root, 0, 3));
      expect(screen.getByTestId("marks").textContent).toBe("");
    } finally {
      restore();
    }
  });
});
