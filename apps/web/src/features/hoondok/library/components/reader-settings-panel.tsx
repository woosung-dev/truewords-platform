"use client";

// 읽기 설정 본문 — 모바일 시트(reader-settings-sheet.tsx)와 PC 오른쪽 칸 '읽기 설정' 탭이 같은 것을 쓴다(시안 06·06-b·06-c).
// 글꼴 2종(결정 14, 이미 self-host 한 명조·고딕만)·정렬 3종(기본 왼쪽, 결정 12)·글자 크기·줄 간격·문단 간격.
// 여백 막대와 넘김 방식은 만들지 않는다(결정 13·19). 고르는 즉시 본문에 미리 보이고, 저장은 "설정 저장" 이 한다.
import {
  ALargeSmall,
  AlignCenter,
  AlignJustify,
  AlignLeft,
  Check,
  ChevronRight,
  type LucideIcon,
  Minus,
  Pilcrow,
  Plus,
  RotateCcw,
  UnfoldVertical,
} from "lucide-react";
import { useId, useState } from "react";
import { handleSegmentKeyDown } from "@/features/hoondok/segmented-keyboard";
import {
  READER_ALIGNS,
  READER_FONTS,
  READER_RANGES,
  type ReaderAlign,
  type ReaderFont,
  type ReaderStep,
  readerSizePx,
} from "../reader-prefs";
import type { ReaderSettings } from "../use-reader-settings";

export const READER_SETTINGS_LEDE = "이 설정은 모든 책에 함께 적용돼요.";
export const READER_SAVED_TOAST = "이 기기에 저장했어요. 모든 책에 함께 적용돼요";
const SAVE_FAILED_TOAST = "이 브라우저에서는 저장할 수 없어요. 지금 화면에만 적용돼요";
const RESET_TOAST = "기본값으로 되돌렸어요. 저장하면 유지돼요";

const FONT_INFO: Record<ReaderFont, { name: string; family: string }> = {
  serif: { name: "명조", family: "Noto Serif KR" },
  sans: { name: "고딕", family: "Pretendard" },
};
const ALIGN_INFO: Record<ReaderAlign, { label: string; Icon: LucideIcon }> = {
  justify: { label: "양쪽 맞춤", Icon: AlignJustify },
  left: { label: "왼쪽 맞춤", Icon: AlignLeft },
  center: { label: "가운데 맞춤", Icon: AlignCenter },
};
const STEP_INFO: Record<ReaderStep, { label: string; Icon: LucideIcon }> = {
  size: { label: "글자 크기", Icon: ALargeSmall },
  lh: { label: "줄 간격", Icon: UnfoldVertical },
  pg: { label: "문단 간격", Icon: Pilcrow },
};
const STEPS: ReaderStep[] = ["size", "lh", "pg"];

function signed(value: number): string {
  if (value > 0) return `+${value}`;
  if (value < 0) return `−${-value}`;
  return "0";
}

type ReaderControls = Pick<ReaderSettings, "prefs" | "update" | "isStepMode" | "setStepMode">;

export function ReaderSettingsBody({
  settings,
  lede = READER_SETTINGS_LEDE,
}: {
  settings: ReaderControls;
  lede?: string;
}) {
  const { prefs, update } = settings;
  const [isFontListOpen, setIsFontListOpen] = useState(false);
  const fontListId = useId();
  const font = FONT_INFO[prefs.font];
  return (
    <div className="rd-set">
      <p className="rd-set__lede">{lede}</p>
      <div className="rd-set__sec">
        <div className="rd-set__row">
          <button
            type="button"
            className={`rd-set__font rd-ff--${prefs.font}`}
            aria-expanded={isFontListOpen}
            aria-controls={fontListId}
            aria-label={`글꼴 ${font.name}`}
            onClick={() => setIsFontListOpen((open) => !open)}
          >
            <span className="rd-set__glyph" aria-hidden="true">
              가
            </span>
            <span className="rd-set__fontnm" aria-hidden="true">
              {font.name}
            </span>
            <ChevronRight size={18} aria-hidden="true" />
          </button>
          <div className="rd-set__aligns" role="radiogroup" aria-label="정렬" onKeyDown={handleSegmentKeyDown}>
            {READER_ALIGNS.map((align) => {
              const { label, Icon } = ALIGN_INFO[align];
              return (
                // biome-ignore lint/a11y/useSemanticElements: 아이콘 버튼 모양 선택지에 radio 역할만 준다(시안 06 정렬 3칸)
                <button
                  key={align}
                  type="button"
                  role="radio"
                  aria-checked={prefs.align === align}
                  tabIndex={prefs.align === align ? 0 : -1}
                  aria-label={label}
                  onClick={() => update({ align })}
                >
                  <Icon size={20} aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </div>
        {isFontListOpen && (
          <div
            className="rd-set__fonts"
            id={fontListId}
            role="radiogroup"
            aria-label="글꼴"
            onKeyDown={handleSegmentKeyDown}
          >
            {READER_FONTS.map((key) => (
              // biome-ignore lint/a11y/useSemanticElements: 미리 보기 글자를 담은 버튼 모양 선택지에 radio 역할만 준다
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={prefs.font === key}
                tabIndex={prefs.font === key ? 0 : -1}
                onClick={() => update({ font: key })}
              >
                <span className={`rd-set__pv rd-ff--${key}`}>
                  {FONT_INFO[key].name} · 말씀을 읽습니다
                  <small>{FONT_INFO[key].family}</small>
                </span>
                <span className="rd-set__ck">{prefs.font === key && <Check size={18} aria-hidden="true" />}</span>
              </button>
            ))}
          </div>
        )}
        <div className="rd-set__steps">
          {STEPS.map((step) =>
            settings.isStepMode ? (
              <StepButtons key={step} step={step} settings={settings} />
            ) : (
              <StepBar key={step} step={step} settings={settings} />
            ),
          )}
        </div>
      </div>
      <div className="rd-set__sec">
        <button
          type="button"
          role="switch"
          className="rd-set__switch"
          aria-checked={settings.isStepMode}
          onClick={() => settings.setStepMode(!settings.isStepMode)}
        >
          <span className="rd-set__swtx">
            <b>버튼으로 조절하기</b>
            <span>−, + 버튼으로 한 단계씩 조절해요</span>
          </span>
          <span className="rd-set__sw" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

function stepValue(step: ReaderStep, value: number) {
  return (
    <>
      {step === "size" && <small>{readerSizePx(value)}px</small>}
      {signed(value)}
    </>
  );
}

function stepText(step: ReaderStep, value: number): string {
  return step === "size" ? `${readerSizePx(value)}px` : signed(value);
}

/** 막대: 누르거나 끌어서 고른다. 보이지 않는 range 가 막대 전체를 덮어 키보드 ←→ 도 그대로 된다 */
function StepBar({ step, settings }: { step: ReaderStep; settings: ReaderControls }) {
  const { min, max } = READER_RANGES[step];
  const { label, Icon } = STEP_INFO[step];
  const value = settings.prefs[step];
  const fill = 10 + ((value - min) / (max - min)) * 90;
  return (
    <div className="rd-set__bar">
      <span className="rd-set__fill" style={{ transform: `scaleX(${fill / 100})` }} aria-hidden="true" />
      <Icon size={18} aria-hidden="true" />
      <span className="rd-set__lb" aria-hidden="true">
        {label}
      </span>
      <span className="rd-set__v" aria-hidden="true">
        {stepValue(step, value)}
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={1}
        value={value}
        aria-label={label}
        aria-valuetext={stepText(step, value)}
        onChange={(event) => settings.update({ [step]: Number(event.currentTarget.value) })}
      />
    </div>
  );
}

function StepButtons({ step, settings }: { step: ReaderStep; settings: ReaderControls }) {
  const { min, max } = READER_RANGES[step];
  const { label, Icon } = STEP_INFO[step];
  const value = settings.prefs[step];
  return (
    // biome-ignore lint/a11y/useSemanticElements: 줄이기·값·늘리기 세 칸을 한 이름으로 묶는다 — fieldset 은 이 가로 줄 모양을 깨뜨린다
    <div className="rd-set__stp" role="group" aria-label={label}>
      <Icon size={18} aria-hidden="true" />
      <span className="rd-set__lb" aria-hidden="true">
        {label}
      </span>
      <button
        type="button"
        aria-label={`${label} 줄이기`}
        disabled={value <= min}
        onClick={() => settings.update({ [step]: value - 1 })}
      >
        <Minus size={18} aria-hidden="true" />
      </button>
      <output className="rd-set__v" aria-live="polite" aria-label={`${label} ${stepText(step, value)}`}>
        {signed(value)}
        {step === "size" && <small>{readerSizePx(value)}px</small>}
      </output>
      <button
        type="button"
        aria-label={`${label} 늘리기`}
        disabled={value >= max}
        onClick={() => settings.update({ [step]: value + 1 })}
      >
        <Plus size={18} aria-hidden="true" />
      </button>
    </div>
  );
}

/** "저장 안 됨" 표시. 저장된 값과 같으면 아무것도 그리지 않는다 */
export function ReaderUnsavedMark({ settings }: { settings: ReaderSettings }) {
  return (
    <span className="rd-set__unsaved" role="status">
      {settings.isDirty ? "저장 안 됨" : ""}
    </span>
  );
}

/** 초기화 · 설정 저장. 저장 결과는 원문 뷰 알림으로 알린다 */
export function ReaderSettingsActions({
  settings,
  onToast,
}: {
  settings: ReaderSettings;
  onToast: (message: string) => void;
}) {
  return (
    <>
      <button
        type="button"
        className="btn btn-ghost"
        onClick={() => {
          settings.reset();
          onToast(RESET_TOAST);
        }}
      >
        <RotateCcw size={16} aria-hidden="true" />
        초기화
      </button>
      <button
        type="button"
        className="btn btn-primary"
        onClick={() => onToast(settings.save() ? READER_SAVED_TOAST : SAVE_FAILED_TOAST)}
      >
        설정 저장
      </button>
    </>
  );
}
