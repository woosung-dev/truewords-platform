"use client";

// 제목 하나와 본문을 담는 공용 시트 껍데기 (기록 로그인 확인 · 배경음 설정 · 말씀 보기). ReaderSheet 와 같은 <dialog> 패턴 — 배경막·Esc·포커스 가둠은 dialog 가 맡고,
// 열리면 제목으로 포커스를 옮기며 닫히면 연 곳으로 돌려준다. 닫기 버튼은 각 시트가 자기 문구로 둔다.
import { type MouseEvent, type ReactNode, useEffect, useId, useRef } from "react";

/** dialog 를 모달로 연다. showModal 이 없는 브라우저는 open 속성만 붙인다. 이미 열려 있으면 그대로 둔다. */
export function openDialog(dialog: HTMLDialogElement): void {
  if (dialog.open) return;
  if (typeof dialog.showModal === "function") dialog.showModal();
  else dialog.setAttribute("open", "");
}

export function DialogSheet({
  title,
  onClose,
  children,
}: {
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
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

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: 네이티브 dialog 의 바깥(backdrop) 클릭 닫기이고, Esc 닫기는 브라우저가 처리한다
    <dialog className="sheet" ref={dialogRef} aria-labelledby={titleId} onClose={onClose} onClick={handleBackdrop}>
      <div className="sheet__panel dialog-sheet">
        <div className="sheet__grip" aria-hidden="true" />
        <h2 className="js-title" id={titleId} tabIndex={-1} ref={titleRef}>
          {title}
        </h2>
        {children}
      </div>
    </dialog>
  );
}
