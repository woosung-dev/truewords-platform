"use client";

// 원문 뷰가 쓰는 시트 껍데기 (DES-PWA-003 §2.7). 정성 시트와 달리 열림 상태가 URL 이 아니라 지역 상태다 —
// 단락 선택·목차 열기는 뒤로가기로 돌아갈 만한 이동이 아니다. 배경막·Esc·포커스 가둠은 <dialog> 가 맡는다.
// 모달이 열리면 바깥이 눌리지 않으므로 원문 뷰 알림(되돌리기 등)은 `toast` 로 받아 대화상자 안에 그린다.
import { type MouseEvent, type ReactNode, useEffect, useId, useRef } from "react";
import { openDialog } from "@/components/hoondok/dialog-sheet";

export function ReaderSheet({
  title,
  onClose,
  children,
  toast,
  initialFocus,
  actions,
  closeVariant,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  toast?: ReactNode;
  /** "close" 면 열릴 때 닫기 버튼에 포커스를 둔다(되돌릴 수 없는 확인 시트에서 Enter 로 바로 실행되지 않게). */
  initialFocus?: "close";
  /** 확인 시트의 주 행동. 주면 닫기(왼쪽, 짧게)와 한 줄에 놓는다(오른쪽, 길게). */
  actions?: ReactNode;
  /** "text" 면 아래 닫기를 배경 없는 글자 버튼으로 그린다(주·보조 버튼이 많은 공유 시트). 기본은 회색 채움 */
  closeVariant?: "text";
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  const openerRef = useRef<Element | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: 열릴 때 한 번만 연다. initialFocus 는 그 순간의 첫 포커스만 정한다
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) {
      openerRef.current = document.activeElement;
      openDialog(dialog);
      // 첫 포커스는 제목(DialogSheet·정성 시트·전체 메뉴와 같은 방식). 정하지 않으면 브라우저가 스크롤 패널이나
      // 첫 버튼을 골라 열자마자 포커스 링이 보인다. 닫기 버튼을 고른 확인 시트는 autoFocus 가 맡는다
      if (initialFocus !== "close") titleRef.current?.focus({ preventScroll: true });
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
    <dialog className="sheet" ref={dialogRef} aria-labelledby={titleId} onClose={onClose} onClick={handleBackdrop}>
      <div className="sheet__panel">
        <div className="sheet__grip" aria-hidden="true" />
        <h2 className="js-title" id={titleId} tabIndex={-1} ref={titleRef}>
          {title}
        </h2>
        {children}
        {actions ? (
          <div className="rd-sheet__acts">
            {/* biome-ignore lint/a11y/noAutofocus: 시트가 열릴 때 처음 포커스를 닫기 버튼에 두라는 initialFocus 요청일 때만 켠다 */}
            <button className="btn btn-ghost" type="button" onClick={onClose} autoFocus={initialFocus === "close"}>
              닫기
            </button>
            {actions}
          </div>
        ) : (
          <button
            className={closeVariant === "text" ? "btn btn-text rd-sheet__close" : "btn btn-ghost rd-sheet__close"}
            type="button"
            onClick={onClose}
            // biome-ignore lint/a11y/noAutofocus: 시트가 열릴 때 처음 포커스를 닫기 버튼에 두라는 initialFocus 요청일 때만 켠다
            autoFocus={initialFocus === "close"}
          >
            닫기
          </button>
        )}
      </div>
      {toast}
    </dialog>
  );
}
