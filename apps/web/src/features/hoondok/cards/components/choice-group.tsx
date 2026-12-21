"use client";

// 사진 카드 시트의 고르기 묶음 (크기·바탕·출처 표시·콜라주 바탕). 라디오 묶음이라 방향키로 고르고, 고른 칸만 탭 순서에 든다.
import { type ReactNode, useId } from "react";
import { handleSegmentKeyDown } from "@/features/hoondok/segmented-keyboard";

export function ChoiceGroup<T extends string>({
  label,
  value,
  options,
  onChange,
  variant = "seg",
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string; visual?: ReactNode }[];
  onChange: (value: T) => void;
  /** seg = 알약 두세 칸, swatch = 그림 칸(바탕) */
  variant?: "seg" | "swatch";
}) {
  const labelId = useId();
  return (
    <div className="pcs-ctl">
      <p className="pcs-ctl__lbl" id={labelId}>
        {label}
      </p>
      <div className={`pcs-${variant}`} role="radiogroup" aria-labelledby={labelId} onKeyDown={handleSegmentKeyDown}>
        {options.map((option, index) => {
          const isOn = option.value === value;
          return (
            // biome-ignore lint/a11y/useSemanticElements: 그림·알약 모양 고르기 버튼이다 — 방향키 이동은 handleSegmentKeyDown 이 맡는다
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={isOn}
              tabIndex={isOn || (index === 0 && !options.some((item) => item.value === value)) ? 0 : -1}
              onClick={() => onChange(option.value)}
            >
              {option.visual}
              <span>{option.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
