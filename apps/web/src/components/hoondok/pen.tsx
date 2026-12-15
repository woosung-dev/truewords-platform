"use client";

// 밑줄 모드 공용 조각 — 켜는 버튼, 켜진 동안 아래에 뜨는 막대(위·아래로 넘기기 · 마치기), 긋는 중 미리보기.
// 긋기 계산은 features/hoondok/pen/use-pen-drag.ts 가 하고, 그은 범위로 무엇을 할지는 각 화면이 정한다.
import { CaretDownIcon } from "@phosphor-icons/react/dist/ssr/CaretDown";
import { CaretUpIcon } from "@phosphor-icons/react/dist/ssr/CaretUp";
import { CheckIcon } from "@phosphor-icons/react/dist/ssr/Check";
import { HighlighterIcon } from "@phosphor-icons/react/dist/ssr/Highlighter";

export type PenBoxes = ReadonlyArray<{ top: number; left: number; width: number; height: number }>;

export function PenToggle({ isOn, onToggle, className }: { isOn: boolean; onToggle: () => void; className?: string }) {
  return (
    <button
      type="button"
      className={className ? `pen-toggle ${className}` : "pen-toggle"}
      aria-pressed={isOn}
      onClick={onToggle}
    >
      <HighlighterIcon size={20} weight="duotone" aria-hidden="true" />
      밑줄 긋기
    </button>
  );
}

/** 밑줄 모드가 켜진 동안 화면 아래 막대. 모드 중에는 본문을 손가락으로 굴릴 수 없어 위·아래 버튼을 둔다 */
export function PenBar({
  hint,
  onScroll,
  onDone,
  className,
}: {
  hint: string;
  onScroll: (direction: 1 | -1) => void;
  onDone: () => void;
  className?: string;
}) {
  return (
    <div className={className ? `pen-bar ${className}` : "pen-bar"} role="toolbar" aria-label="밑줄 모드">
      <button type="button" className="pen-bar__ic" aria-label="위로 넘기기" onClick={() => onScroll(-1)}>
        <CaretUpIcon size={20} weight="bold" aria-hidden="true" />
      </button>
      <button type="button" className="pen-bar__ic" aria-label="아래로 넘기기" onClick={() => onScroll(1)}>
        <CaretDownIcon size={20} weight="bold" aria-hidden="true" />
      </button>
      <span className="pen-bar__hint" role="status">
        {hint}
      </span>
      <button type="button" className="pen-bar__done" onClick={onDone}>
        <CheckIcon size={18} weight="bold" aria-hidden="true" />
        마치기
      </button>
    </div>
  );
}

/** 긋는 중인 범위 — overlay(position: relative) 기준 사각형. 손가락을 가로막지 않는다 */
export function PenPreview({ boxes }: { boxes: PenBoxes }) {
  if (boxes.length === 0) return null;
  return (
    <span className="pen-preview" aria-hidden="true">
      {boxes.map((box) => (
        <span
          key={`${box.top}-${box.left}`}
          className="pen-preview__box"
          style={{ top: box.top, left: box.left, width: box.width, height: box.height }}
        />
      ))}
    </span>
  );
}
