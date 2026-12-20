"use client";

// 구절 메뉴 (API-HD-053). 고른 구절·칠한 구절 위(손가락이면 아래)에 뜨는 두 줄 메뉴 —
// 윗줄은 형광펜 색, 아랫줄은 노트·복사·보내기·삭제. 무엇을 눌렀는지만 알리고 쓰기·시트·알림은 원문 뷰가 맡는다.
// 메뉴로 초점을 옮기지 않는다(옮기면 선택이 풀린다).
import { Check, Copy, NotebookPen, Send, Trash2 } from "lucide-react";
import { type KeyboardEvent, type ReactNode, type RefObject, useLayoutEffect, useRef } from "react";
import { COLOR_NAME, HIGHLIGHT_COLORS, type HighlightColor } from "../highlight-range";
import type { Anchor } from "../use-text-selection";

/** 앱바·하단 탭+리더 바가 가리는 높이. 메뉴가 이 안으로 들어가면 반대쪽으로 뒤집는다. */
const TOP_SAFE = 72;
const BOTTOM_SAFE = 148;
const EDGE = 8;
const GAP = 8;
/** 꼬리가 메뉴 모서리 둥근 곳에 걸리지 않게 둔 안쪽 여백 */
const ARROW_INSET = 18;

type Place = { top: number; left: number; placement: "above" | "below"; arrow: number };

/** 메뉴 위치(감싸개 기준). 마우스는 선택 위, 손가락은 선택 끝 아래가 기본이고 화면 밖이면 뒤집는다. 가로는 화면 안에 가둔다.
 *  arrow 는 꼬리 자리(메뉴 왼쪽 기준) — 메뉴가 화면 끝에 밀려도 꼬리는 구절 가운데를 가리킨다. */
export function placeFloating(
  anchor: Anchor,
  size: { width: number; height: number },
  base: { top: number; left: number },
  viewport: { width: number; height: number },
  gapBelow: number,
): Place {
  const above = anchor.first.top - GAP - size.height;
  const below = anchor.last.bottom + gapBelow;
  const fitsAbove = base.top + above >= TOP_SAFE;
  const fitsBelow = base.top + below + size.height <= viewport.height - BOTTOM_SAFE;
  const isBelow = anchor.isTouch ? fitsBelow || !fitsAbove : !fitsAbove && fitsBelow;
  const box = isBelow ? anchor.last : anchor.first;
  const center = (box.left + box.right) / 2;
  const minLeft = EDGE - base.left;
  const maxLeft = viewport.width - EDGE - size.width - base.left;
  const left = Math.max(minLeft, Math.min(center - size.width / 2, maxLeft));
  return {
    top: isBelow ? below : above,
    left,
    placement: isBelow ? "below" : "above",
    arrow: Math.max(ARROW_INSET, Math.min(center - left, size.width - ARROW_INSET)),
  };
}

/** 좌우 화살표로 메뉴 안 버튼 사이를 옮긴다(ARIA toolbar). */
function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
  if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
  const buttons = Array.from(event.currentTarget.querySelectorAll("button"));
  const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
  if (index < 0) return;
  event.preventDefault();
  const next = (index + (event.key === "ArrowRight" ? 1 : buttons.length - 1)) % buttons.length;
  buttons[next]?.focus();
}

function Swatch({
  color,
  isPressed,
  onPick,
}: {
  color: HighlightColor;
  /** 칠한 구절에서만 — 지금 색이면 체크 표시(색만으로 알리지 않는다) */
  isPressed?: boolean;
  onPick: (color: HighlightColor) => void;
}) {
  return (
    <button
      type="button"
      className="hl-bar__sw"
      aria-label={`${COLOR_NAME[color]} 형광펜`}
      aria-pressed={isPressed}
      onClick={() => onPick(color)}
    >
      <span className={`hl-bar__dot hl-bar__dot--${color}`}>
        {isPressed && <Check size={14} strokeWidth={2.5} aria-hidden="true" />}
      </span>
    </button>
  );
}

function ActionButton({
  icon,
  label,
  ariaLabel,
  isDanger,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  ariaLabel?: string;
  isDanger?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={isDanger ? "hl-bar__act hl-bar__act--del" : "hl-bar__act"}
      aria-label={ariaLabel}
      onClick={onClick}
    >
      {icon}
      {label}
    </button>
  );
}

export function PhraseMenu({
  label,
  anchor,
  wrapRef,
  gapBelow,
  color,
  hasNote = false,
  onHold,
  onPick,
  onNote,
  onCopy,
  onShare,
  onErase,
}: {
  /** 도구 이름 — "고른 구절" 또는 "칠한 구절" */
  label: string;
  anchor: Anchor;
  wrapRef: RefObject<HTMLElement | null>;
  gapBelow: number;
  /** 칠한 구절의 지금 색. 없으면 아직 칠하지 않은 구절이다. */
  color?: HighlightColor;
  hasNote?: boolean;
  onHold: () => void;
  onPick: (color: HighlightColor) => void;
  onNote: () => void;
  onCopy: () => void;
  /** 구절 사진 보내기 — 연결되기 전에는 칸을 그리지 않는다 */
  onShare?: () => void;
  /** 칠한 구절에서만 */
  onErase?: () => void;
}) {
  const barRef = useRef<HTMLDivElement>(null);
  // 제 크기를 재야 자리를 정할 수 있다 — 그리기 직후 한 번 재서 DOM 에 바로 적는다(상태를 거치면 한 번 더 그린다)
  useLayoutEffect(() => {
    const bar = barRef.current;
    const wrap = wrapRef.current;
    if (!bar || !wrap) return;
    const place = placeFloating(
      anchor,
      { width: bar.offsetWidth, height: bar.offsetHeight },
      wrap.getBoundingClientRect(),
      { width: window.innerWidth, height: window.innerHeight },
      gapBelow,
    );
    bar.style.top = `${place.top}px`;
    bar.style.left = `${place.left}px`;
    bar.style.setProperty("--ax", `${place.arrow}px`);
    bar.dataset.placement = place.placement;
  }, [anchor, wrapRef, gapBelow]);

  return (
    <div
      className="hl-bar"
      role="toolbar"
      aria-label={label}
      ref={barRef}
      onPointerDown={onHold}
      // 데스크톱: 메뉴를 눌러도 글자 선택이 풀리지 않게 한다
      onMouseDown={(event) => event.preventDefault()}
      onKeyDown={moveFocus}
    >
      <div className="hl-bar__r1">
        <span className="hl-bar__lab">
          {color ? (
            <>
              지금 색 <b>{COLOR_NAME[color]}</b>
            </>
          ) : (
            "형광펜"
          )}
        </span>
        {HIGHLIGHT_COLORS.map((each) => (
          <Swatch key={each} color={each} isPressed={color ? color === each : undefined} onPick={onPick} />
        ))}
      </div>
      <div className="hl-bar__r2">
        <ActionButton
          icon={<NotebookPen size={20} aria-hidden="true" />}
          label={hasNote ? "노트 보기" : "노트"}
          ariaLabel={hasNote ? "노트 보기·고치기" : undefined}
          onClick={onNote}
        />
        <ActionButton icon={<Copy size={20} aria-hidden="true" />} label="복사" onClick={onCopy} />
        {onShare && <ActionButton icon={<Send size={20} aria-hidden="true" />} label="보내기" onClick={onShare} />}
        {onErase && (
          <ActionButton icon={<Trash2 size={20} aria-hidden="true" />} label="삭제" isDanger onClick={onErase} />
        )}
      </div>
    </div>
  );
}
