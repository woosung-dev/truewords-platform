"use client";

// 원문 뷰가 쓰는 시트 껍데기 (DES-PWA-003 §2.7). 정성 시트와 달리 열림 상태가 URL 이 아니라 지역 상태다 —
// 단락 선택·목차 열기는 뒤로가기로 돌아갈 만한 이동이 아니다. 배경막·Esc·포커스 가둠은 <dialog> 가 맡는다.
// 모달이 열리면 바깥이 눌리지 않으므로 원문 뷰 알림(되돌리기 등)은 `toast` 로 받아 대화상자 안에 그린다.
import { X } from "lucide-react";
import { type MouseEvent, type ReactNode, useEffect, useId, useRef } from "react";
import { useSheetDragDismiss } from "@/components/hoondok";
import { dismissHandlers, openDialog } from "@/components/hoondok/dialog-sheet";

export function ReaderSheet({
  title,
  onClose,
  children,
  toast,
  initialFocus,
  actions,
  closeLabel = "닫기",
  head,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  toast?: ReactNode;
  /** "close" 면 열릴 때 닫기 버튼에 포커스를 둔다(되돌릴 수 없는 확인 시트에서 Enter 로 바로 실행되지 않게). */
  initialFocus?: "close";
  /** 확인 시트의 주 행동. 주면 닫기(왼쪽, 짧게)와 한 줄에 놓는다(오른쪽, 길게). */
  actions?: ReactNode;
  /** 닫기 버튼 글자 — 확인 시트에서는 "취소" */
  closeLabel?: string;
  /** 제목 위 줄(없으면 빈 값). 주면 닫기를 그 줄 오른쪽에 두고 시트 위에 붙여, 긴 글을 읽는 중에도 닫을 수 있게 한다. */
  head?: ReactNode;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  useSheetDragDismiss(panelRef, onClose);
  const titleId = useId();
  const openerRef = useRef<Element | null>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) {
      openerRef.current = document.activeElement;
      openDialog(dialog);
    }
    return () => {
      // DOM에서 모달이 제거되어 배경이 활성화된 다음 복원한다. StrictMode의 재설정은 건너뛴다.
      queueMicrotask(() => {
        const opener = openerRef.current;
        if (
          !dialog?.isConnected &&
          opener instanceof HTMLElement &&
          opener.isConnected &&
          document.activeElement !== opener
        )
          opener.focus();
      });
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
      <div className="sheet__panel" ref={panelRef}>
        <div className="sheet__grip" aria-hidden="true" />
        {head !== undefined && (
          <div className="rd-sheet__top">
            {head}
            <button className="rd-sheet__x" type="button" onClick={onClose}>
              {closeLabel}
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        )}
        <h2 className="js-title" id={titleId}>
          {title}
        </h2>
        {children}
        {actions ? (
          <div className="rd-sheet__acts">
            {/* biome-ignore lint/a11y/noAutofocus: 시트가 열릴 때 처음 포커스를 닫기 버튼에 두라는 initialFocus 요청일 때만 켠다 */}
            <button className="btn btn-ghost" type="button" onClick={onClose} autoFocus={initialFocus === "close"}>
              {closeLabel}
            </button>
            {actions}
          </div>
        ) : head !== undefined ? null : (
          <button
            className="btn btn-ghost rd-sheet__close"
            type="button"
            onClick={onClose}
            // biome-ignore lint/a11y/noAutofocus: 시트가 열릴 때 처음 포커스를 닫기 버튼에 두라는 initialFocus 요청일 때만 켠다
            autoFocus={initialFocus === "close"}
          >
            {closeLabel}
          </button>
        )}
      </div>
      {toast}
    </dialog>
  );
}
