"use client";

import * as React from "react";

import { Input } from "@/components/ui/input";

type NumberInputProps = Omit<
  React.ComponentProps<"input">,
  "type" | "value" | "defaultValue" | "min" | "max" | "onChange" | "onBlur"
> & {
  value: number | undefined;
  min: number;
  max: number;
  onCommit: (value: number) => void;
};

// 치는 도중에 값을 자르면 "3 → 지우기 → 5" 가 15 가 된다. 친 글자는 그대로 두고 범위 안의 값만 바로 반영하며,
// 범위를 맞추는 일은 칸을 벗어날 때 한다. 바로 반영해야 blur 없이 Enter 로 폼을 보내도 새 값이 나간다.
function NumberInput({ value, min, max, onCommit, ...props }: NumberInputProps) {
  // 고치는 중인 글자. 초점이 없을 때는 항상 null 이라 바깥 값을 그대로 보여 준다.
  const [text, setText] = React.useState<string | null>(null);
  // 고치기 시작할 때의 값. "20" 을 한 글자씩 지우면 도중의 "2" 가 반영되므로, 비운 채 벗어나면 이 값으로 되돌린다.
  const before = React.useRef(value);

  return (
    <Input
      {...props}
      type="number"
      min={min}
      max={max}
      value={text ?? value}
      onFocus={() => {
        before.current = value;
      }}
      onChange={(e) => {
        const next = e.target.value;
        setText(next);
        const n = Number(next);
        if (next !== "" && n >= min && n <= max && n !== value) onCommit(n);
      }}
      onBlur={() => {
        if (text) {
          const n = Math.min(max, Math.max(min, Number(text)));
          if (n !== value) onCommit(n);
        } else if (text === "" && before.current !== undefined && before.current !== value) {
          onCommit(before.current);
        }
        setText(null);
      }}
    />
  );
}

export { NumberInput };
