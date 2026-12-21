"use client";

import { Check, ChevronRight } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { DialogSheet, HoondokButton } from "@/components/hoondok";
import { formatKoreanTime } from "../format";
import {
  fromReadTimeParts,
  isPresetTime,
  READ_TIME_MINUTES,
  READ_TIME_PRESETS,
  type ReadTimeParts,
  toReadTimeParts,
} from "../presets";

// 알림 시각 고르기 — 알림 제안(하단 안내)과 설정 카드가 같은 목록·시트를 쓴다.
// 추천 4칸은 라디오, 다섯째 줄은 시트를 여는 버튼이다(라디오면 화살표 키만으로 시트가 열리고, 이미 고른 상태에서는 다시 열 수 없다).
// 칸에 없는 시각이면 다섯째 줄이 "직접 고른 시각" 으로 켜진다. 저장 여부는 부르는 쪽(onChange)이 정한다.
export const READ_TIME_OTHER = "다른 시각";
export const READ_TIME_OWN = "직접 고른 시각";
export const READ_TIME_SHEET_TITLE = "몇 시에 알려 드릴까요?";
export const READ_TIME_CONFIRM = "이 시각으로 정하기";

const HOURS = Array.from({ length: 12 }, (_, index) => index + 1);
const MERIDIEMS = [
  { value: "am", label: "오전" },
  { value: "pm", label: "오후" },
] as const;

export function ReadTimeList({
  value,
  onChange,
  disabled = false,
  compact = false,
}: {
  value: string;
  onChange: (time: string) => void;
  disabled?: boolean;
  /** 설정의 네 칸에서는 24시간 표기를 쓰고, 읽어 주는 이름은 그대로 둔다. */
  compact?: boolean;
}) {
  const name = useId();
  const [isSheetOpen, setSheetOpen] = useState(false);
  const isOwn = !isPresetTime(value);

  return (
    <>
      <div className="tp-list">
        {READ_TIME_PRESETS.map((preset) => {
          const isChecked = preset.time === value;
          return (
            <label className="tp-row" key={preset.time} data-on={isChecked ? "" : undefined}>
              <input
                type="radio"
                name={name}
                value={preset.time}
                aria-label={compact ? `${preset.label} ${formatKoreanTime(preset.time)}` : undefined}
                checked={isChecked}
                disabled={disabled}
                onChange={() => onChange(preset.time)}
              />
              <span className="tp-row__k">{preset.label}</span>
              <b className="tp-row__v">{compact ? preset.time : formatKoreanTime(preset.time)}</b>
              <Check className="tp-row__ck" size={18} aria-hidden="true" />
            </label>
          );
        })}
        <button
          className="tp-row tp-row--own"
          type="button"
          data-on={isOwn ? "" : undefined}
          aria-haspopup="dialog"
          disabled={disabled}
          onClick={() => setSheetOpen(true)}
        >
          <span className="tp-row__k">{isOwn ? READ_TIME_OWN : READ_TIME_OTHER}</span>
          <b className="tp-row__v">{isOwn ? formatKoreanTime(value) : "고르기"}</b>
          <ChevronRight className="tp-row__go" size={18} aria-hidden="true" />
        </button>
      </div>
      {isSheetOpen && (
        <ReadTimeSheet
          initialTime={value}
          showCloseButton={compact}
          onClose={() => setSheetOpen(false)}
          onConfirm={(time) => {
            setSheetOpen(false);
            if (time !== value) onChange(time);
          }}
        />
      )}
    </>
  );
}

/** 오전·오후 / 시 / 15분 칸으로 고르는 시트. "이 시각으로 정하기" 를 눌러야만 onConfirm 이 불린다. */
export function ReadTimeSheet({
  initialTime,
  showCloseButton = false,
  onConfirm,
  onClose,
}: {
  initialTime: string;
  showCloseButton?: boolean;
  onConfirm: (time: string) => void;
  onClose: () => void;
}) {
  const name = useId();
  const [parts, setParts] = useState<ReadTimeParts>(() => toReadTimeParts(initialTime));
  const time = fromReadTimeParts(parts);
  const pick = (next: Partial<ReadTimeParts>) => setParts((prev) => ({ ...prev, ...next }));

  return (
    <DialogSheet title={READ_TIME_SHEET_TITLE} onClose={onClose} showCloseButton={showCloseButton}>
      <p className="tp-preview" aria-live="polite">
        매일 <b>{formatKoreanTime(time)}</b>
      </p>
      <fieldset className="tp-fs">
        <legend className="tp-fs__lab">오전·오후</legend>
        <div className="tp-seg tp-seg--2">
          {MERIDIEMS.map((item) => (
            <SegOption
              key={item.value}
              name={`${name}-m`}
              isChecked={parts.meridiem === item.value}
              onPick={() => pick({ meridiem: item.value })}
            >
              {item.label}
            </SegOption>
          ))}
        </div>
      </fieldset>
      <fieldset className="tp-fs">
        <legend className="tp-fs__lab">시</legend>
        <div className="tp-seg tp-seg--6">
          {HOURS.map((hour) => (
            <SegOption
              key={hour}
              name={`${name}-h`}
              isChecked={parts.hour12 === hour}
              onPick={() => pick({ hour12: hour })}
            >
              {hour}시
            </SegOption>
          ))}
        </div>
      </fieldset>
      <fieldset className="tp-fs">
        <legend className="tp-fs__lab">분</legend>
        <div className="tp-seg tp-seg--4">
          {READ_TIME_MINUTES.map((minute) => (
            <SegOption
              key={minute}
              name={`${name}-min`}
              isChecked={parts.minute === minute}
              onPick={() => pick({ minute })}
            >
              {String(minute).padStart(2, "0")}분
            </SegOption>
          ))}
        </div>
      </fieldset>
      <div className="js-close__cta">
        <HoondokButton onClick={() => onConfirm(time)}>{READ_TIME_CONFIRM}</HoondokButton>
        <HoondokButton variant="line" onClick={onClose}>
          취소
        </HoondokButton>
      </div>
    </DialogSheet>
  );
}

function SegOption({
  name,
  isChecked,
  onPick,
  children,
}: {
  name: string;
  isChecked: boolean;
  onPick: () => void;
  children: ReactNode;
}) {
  return (
    <label className="tp-opt" data-on={isChecked ? "" : undefined}>
      <input type="radio" name={name} checked={isChecked} onChange={onPick} />
      {children}
    </label>
  );
}
