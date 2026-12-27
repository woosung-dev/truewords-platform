import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import { NumberInput } from "@/components/ui/number-input";

function Harness({ initial }: { initial: number }) {
  const [value, setValue] = useState(initial);
  return <NumberInput aria-label="개수" min={1} max={20} value={value} onCommit={setValue} />;
}

const type = (input: HTMLElement, text: string) => fireEvent.change(input, { target: { value: text } });

describe("NumberInput", () => {
  it("두 자리 값을 한 글자씩 지우고 벗어나면 고치기 전 값이 돌아온다", () => {
    render(<Harness initial={20} />);
    const input = screen.getByLabelText("개수");

    fireEvent.focus(input);
    type(input, "2");
    type(input, "");
    fireEvent.blur(input);

    expect(input).toHaveValue(20);
  });

  it("지우고 다른 숫자를 치면 그 숫자가 된다", () => {
    render(<Harness initial={3} />);
    const input = screen.getByLabelText("개수");

    fireEvent.focus(input);
    type(input, "");
    type(input, "5");
    fireEvent.blur(input);

    expect(input).toHaveValue(5);
  });

  it("범위를 넘는 값은 벗어날 때 범위로 맞춘다", () => {
    render(<Harness initial={3} />);
    const input = screen.getByLabelText("개수");

    fireEvent.focus(input);
    type(input, "25");
    fireEvent.blur(input);

    expect(input).toHaveValue(20);
  });
});
