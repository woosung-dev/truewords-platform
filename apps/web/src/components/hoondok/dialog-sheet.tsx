"use client";

// 제목 하나와 본문을 담는 공용 시트 껍데기 (기록 로그인 확인 · 배경음 설정 · 말씀 보기). ReaderSheet 와 같은 <dialog> 패턴 — 배경막·Esc·포커스 가둠은 dialog 가 맡고,
// 열리면 제목으로 포커스를 옮기며 닫히면 연 곳으로 돌려준다. 긴 본문은 고정 닫기 버튼을 선택할 수 있다.
import { X } from "lucide-react";
import { type MouseEvent, type ReactNode, type SyntheticEvent, useEffect, useId, useRef } from "react";
import { useSheetDragDismiss } from "./use-sheet-drag-dismiss";

/** dialog 를 모달로 연다. showModal 이 없는 브라우저는 open 속성만 붙인다. 이미 열려 있으면 그대로 둔다. */
export function openDialog(dialog: HTMLDialogElement): void {
  if (dialog.open) return;
  if (typeof dialog.showModal === "function") dialog.showModal();
  else dialog.setAttribute("open", "");
}

/**
 * Esc 와 폰의 뒤로 가기로 닫을 때 <dialog> 가 먼저 닫히지 않게 하고 닫을지는 onClose 에 맡긴다.
 * 쓰던 글이 있어 나갈지 묻는 동안 시트가 그대로 남아 있어야 한다(useLeaveGuard).
 */
export function dismissHandlers(onClose: () => void) {
  return {
    onCancel(event: SyntheticEvent<HTMLDialogElement>) {
      // 안쪽 요소에서 올라온 취소는 이 대화상자를 닫으라는 뜻이 아니다
      if (event.target !== event.currentTarget) return;
      // 막을 수 없는 취소는 곧 close 가 온다. 여기서 먼저 물으면 다시 연 이 대화상자가 확인 창을 가린다
      if (!event.cancelable) return;
      event.preventDefault();
      onClose();
    },
    onClose(event: SyntheticEvent<HTMLDialogElement>) {
      if (event.target !== event.currentTarget) return;
      // 브라우저가 막을 기회 없이 닫을 때가 있다(Chrome 은 누른 적 없이 이어진 뒤로 가기를 막지 못하게 한다) — 다시 열어 두고 묻는다
      if (event.currentTarget.isConnected) openDialog(event.currentTarget);
      onClose();
    },
  };
}

export function DialogSheet({
  title,
  onClose,
  showCloseButton = false,
  children,
}: {
  title: ReactNode;
  onClose: () => void;
  /** 긴 본문을 스크롤해도 제목과 닫기가 보이는 시트 */
  showCloseButton?: boolean;
  children: ReactNode;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  useSheetDragDismiss(panelRef, onClose);
  const titleId = useId();
  const openerRef = useRef<Element | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) {
      openerRef.current = document.activeElement;
      openDialog(dialog);
      titleRef.current?.focus();
    }
    return () => {
      queueMicrotask(() => {
        const opener = openerRef.current;
        if (!dialog?.isConnected && opener instanceof HTMLElement && opener.isConnected) opener.focus();
      });
    };
  }, []);

  function handleBackdrop(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === dialogRef.current) onClose();
  }

  const heading = (
    <h2 className="js-title" id={titleId} tabIndex={-1} ref={titleRef}>
      {title}
    </h2>
  );

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: 네이티브 dialog 의 바깥(backdrop) 클릭 닫기이고, Esc 닫기는 브라우저가 처리한다
    <dialog
      className="sheet"
      ref={dialogRef}
      aria-labelledby={titleId}
      {...dismissHandlers(onClose)}
      onClick={handleBackdrop}
    >
      <div className="sheet__panel dialog-sheet" ref={panelRef}>
        {showCloseButton ? (
          <header className="dialog-sheet__head">
            {heading}
            <button type="button" className="icon-btn" aria-label="닫기" onClick={onClose}>
              <X size={21} aria-hidden="true" />
            </button>
          </header>
        ) : (
          <>
            <div className="sheet__grip" aria-hidden="true" />
            {heading}
          </>
        )}
        {children}
      </div>
    </dialog>
  );
}
