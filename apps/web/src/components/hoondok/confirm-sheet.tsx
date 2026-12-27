"use client";

import type { ReactNode } from "react";
import { HoondokButton } from "./button";
import { DialogSheet } from "./dialog-sheet";

/**
 * 되돌릴 수 없는 일을 하기 전에 한 번 묻는 창. 쓰던 글을 두고 나갈 때(useLeaveGuard)와 훈독을 처음부터 다시 할 때 함께 쓴다.
 * 바깥 누르기·끌어 내리기·Esc·폰의 뒤로 가기는 모두 onCancel 이다 — 버튼을 눌러야만 지워진다.
 */
export function ConfirmSheet({
  title,
  body,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
}: {
  title: string;
  /** 무엇이 사라지는지 */
  body: ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <DialogSheet title={title} onClose={onCancel}>
      <p className="bkc-sheet__note">{body}</p>
      <div className="js-close__cta">
        <HoondokButton variant="line" className="btn--discard" onClick={onConfirm}>
          {confirmLabel}
        </HoondokButton>
        <HoondokButton variant="line" onClick={onCancel}>
          {cancelLabel}
        </HoondokButton>
      </div>
    </DialogSheet>
  );
}
