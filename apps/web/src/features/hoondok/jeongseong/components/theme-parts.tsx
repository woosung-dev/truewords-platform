"use client";

// 방향 C 화면 조각 — 시트 껍데기, 내가 쓴 한 줄, 주제 칩.
// 시트는 정성 기간 시트·공용 시트(DialogSheet)와 같은 <dialog> 패턴이다 — 배경막·Esc·포커스 가둠은 dialog 가 맡고,
// 열리면 제목으로 포커스를 옮기며 닫히면 연 곳으로 돌려준다. 넓은 화면(≥1024px)에서는 sheet.css 가 가운데 창으로 바꾼다.
import { Check, Lock, X } from "lucide-react";
import { type MouseEvent, type ReactNode, useEffect, useId, useRef } from "react";
import { useSheetDragDismiss } from "@/components/hoondok";
import { dismissHandlers, openDialog } from "@/components/hoondok/dialog-sheet";

export function ThemeSheet({
  title,
  lede,
  onClose,
  hasCloseButton = false,
  children,
}: {
  title: ReactNode;
  lede?: ReactNode;
  onClose: () => void;
  /** 제목 오른쪽 닫기 X(시작 시트만 켠다 — 돌아온 날 시트는 그대로) */
  hasCloseButton?: boolean;
  children: ReactNode;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  useSheetDragDismiss(panelRef, onClose);
  const titleId = useId();

  useEffect(() => {
    const opener = document.activeElement;
    const dialog = dialogRef.current;
    if (dialog) openDialog(dialog);
    titleRef.current?.focus();
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  function handleBackdrop(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === dialogRef.current) onClose();
  }

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: 네이티브 dialog 의 바깥(backdrop) 클릭 닫기이고, Esc 닫기는 브라우저가 처리한다
    <dialog
      className="sheet"
      ref={dialogRef}
      aria-labelledby={titleId}
      {...dismissHandlers(onClose)}
      onClick={handleBackdrop}
    >
      <div className="sheet__panel jt-sheet" ref={panelRef}>
        <div className="sheet__grip" aria-hidden="true" />
        <div className={hasCloseButton ? "jt-sheet__head" : undefined}>
          <h2 className="js-title" id={titleId} tabIndex={-1} ref={titleRef}>
            {title}
          </h2>
          {hasCloseButton && (
            <button type="button" className="icon-btn jt-sheet__x" aria-label="닫기" onClick={onClose}>
              <X size={22} aria-hidden="true" />
            </button>
          )}
        </div>
        {lede && <p className="js-lede jt-sheet__lede">{lede}</p>}
        {children}
      </div>
    </dialog>
  );
}

/** 내가 쓴 한 줄 — 본인 화면에만 그린다. */
export function ThemeVow({ text, overview }: { text: string; overview?: boolean }) {
  return (
    <figure className="js-vow jt-vow" data-overview={overview}>
      <figcaption>
        <Lock size={14} aria-hidden="true" />
        내가 쓴 한 줄{overview && <span>나만 보기</span>}
      </figcaption>
      <blockquote>{text}</blockquote>
    </figure>
  );
}

/** 켜고 끄는 칩. 두 개가 찬 뒤의 새 칩은 aria-disabled 로 두고 누르면 onLimit 을 부른다(화면이 안내한다). */
export function ThemeChip({
  label,
  isOn,
  isBlocked,
  onToggle,
  onLimit,
}: {
  label: string;
  isOn: boolean;
  isBlocked?: boolean;
  onToggle: () => void;
  onLimit?: () => void;
}) {
  return (
    <button
      type="button"
      className="chip-btn ps-chip"
      aria-pressed={isOn}
      aria-disabled={isBlocked || undefined}
      onClick={() => (isBlocked ? onLimit?.() : onToggle())}
    >
      {isOn && <Check size={18} aria-hidden="true" />}
      {label}
    </button>
  );
}

/** 주제 이름 칩(누를 수 없음). */
export function ThemeLabels({ labels }: { labels: readonly string[] }) {
  return (
    <ul className="chips jt-labels">
      {labels.map((label) => (
        <li className="jt-label" key={label}>
          {label}
        </li>
      ))}
    </ul>
  );
}
