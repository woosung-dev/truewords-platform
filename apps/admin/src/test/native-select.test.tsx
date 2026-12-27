import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { NativeSelect } from "@/components/ui/native-select";
import { bookLabel } from "@/features/hoondok/summaries/book-label";

// 기본 <select> 대신 DOM 안에 목록을 그리는 공용 드롭다운의 동작 검증.
function Fixture({ onChange = vi.fn(), disabled = false, many = false }) {
  const [value, setValue] = useState("b");
  return (
    <>
      <label htmlFor="fruit">과일</label>
      <NativeSelect
        id="fruit"
        disabled={disabled}
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          onChange(e.target.value);
        }}
      >
        <option value="">고르세요</option>
        <option value="a">사과</option>
        <option value="b">바나나</option>
        <option value="x" disabled>
          품절
        </option>
        <optgroup label="열대">
          <option value="c">체리</option>
        </optgroup>
        {many &&
          Array.from({ length: 30 }, (_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: 테스트용 고정 목록
            <option key={i} value={`n${i}`}>
              번호 {i}
            </option>
          ))}
      </NativeSelect>
    </>
  );
}

describe("NativeSelect", () => {
  it("라벨로 찾고, 눌러서 목록을 열어 항목을 고른다", () => {
    const onChange = vi.fn();
    render(<Fixture onChange={onChange} />);
    const trigger = screen.getByRole("combobox", { name: "과일" });
    expect(trigger).toHaveTextContent("바나나");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    const list = screen.getByRole("listbox", { name: "과일" });
    expect(within(list).getByRole("option", { name: "바나나" })).toHaveAttribute("aria-selected", "true");
    expect(within(list).getByText("열대")).toBeInTheDocument();
    fireEvent.click(within(list).getByRole("option", { name: "사과" }));
    expect(onChange).toHaveBeenCalledWith("a");
    expect(trigger).toHaveTextContent("사과");
    expect(trigger).toHaveAttribute("data-value", "a");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("키보드로 열고 위·아래로 움직이며(비활성 항목은 건너뜀) Enter 로 고르고 Esc 로 닫는다", () => {
    const onChange = vi.fn();
    render(<Fixture onChange={onChange} />);
    const trigger = screen.getByRole("combobox", { name: "과일" });
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    fireEvent.keyDown(trigger, { key: "ArrowDown" }); // 품절은 건너뛰고 체리
    fireEvent.keyDown(trigger, { key: "Enter" });
    expect(onChange).toHaveBeenLastCalledWith("c");

    fireEvent.keyDown(trigger, { key: "Enter" });
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    fireEvent.keyDown(trigger, { key: "Escape" });
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();

    // 닫힌 상태에서 글자를 치면 그 글자로 시작하는 항목으로 바로 바뀐다.
    fireEvent.keyDown(trigger, { key: "사" });
    expect(onChange).toHaveBeenLastCalledWith("a");
  });

  it("비활성 상태에서는 열리지 않는다", () => {
    render(<Fixture disabled />);
    const trigger = screen.getByRole("combobox", { name: "과일" });
    expect(trigger).toBeDisabled();
    fireEvent.click(trigger);
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("항목이 많으면 검색 입력으로 거르고 Enter 로 첫 결과를 고른다", () => {
    const onChange = vi.fn();
    render(<Fixture onChange={onChange} many />);
    fireEvent.click(screen.getByRole("combobox", { name: "과일" }));
    const search = screen.getByRole("searchbox", { name: "과일 검색" });
    fireEvent.change(search, { target: { value: "번호 2" } });
    const options = within(screen.getByRole("listbox")).getAllByRole("option");
    expect(options.map((o) => o.textContent)).toContain("번호 25");
    expect(options.every((o) => o.textContent?.includes("번호 2"))).toBe(true);
    fireEvent.keyDown(search, { key: "Enter" });
    expect(onChange).toHaveBeenLastCalledWith("n2");
  });

  it.each([
    ["isComposing", { isComposing: true }],
    ["keyCode 229(Safari)", { keyCode: 229 }],
  ])("검색 입력에서 한글 조합 중(%s) Enter·방향키는 넘기고, 조합이 끝난 Enter 로 고른다", (_, composing) => {
    const onChange = vi.fn();
    render(<Fixture onChange={onChange} many />);
    fireEvent.click(screen.getByRole("combobox", { name: "과일" }));
    const search = screen.getByRole("searchbox", { name: "과일 검색" });
    fireEvent.change(search, { target: { value: "번호 2" } });
    fireEvent.keyDown(search, { key: "Enter", ...composing });
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole("listbox")).toBeInTheDocument();

    const first = search.getAttribute("aria-activedescendant");
    fireEvent.keyDown(search, { key: "ArrowDown", ...composing });
    expect(search).toHaveAttribute("aria-activedescendant", first);
    fireEvent.keyDown(search, { key: "ArrowDown" });
    const second = search.getAttribute("aria-activedescendant");
    expect(second).not.toBe(first);
    fireEvent.keyDown(search, { key: "ArrowUp", ...composing });
    expect(search).toHaveAttribute("aria-activedescendant", second);

    fireEvent.keyDown(search, { key: "Enter" });
    expect(onChange).toHaveBeenLastCalledWith("n20");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("검색 입력이 없으면(항목이 적으면) 바로 목록만 보인다", () => {
    render(<Fixture />);
    fireEvent.click(screen.getByRole("combobox", { name: "과일" }));
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
  });
});

describe("bookLabel", () => {
  it("같은 제목의 책을 권 이름으로 구분한다", () => {
    expect(bookLabel("문선명선생 말씀선집", "001권")).toBe("문선명선생 말씀선집 · 001권");
    expect(bookLabel("천성경", "천성경")).toBe("천성경");
    expect(bookLabel("", "355권")).toBe("355권");
    expect(bookLabel("평화경", null)).toBe("평화경");
  });
});
