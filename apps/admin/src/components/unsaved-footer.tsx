"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

/**
 * 창 닫기를 가로챈다. 바꾼 것이 있으면 닫는 대신 asking 을 켜고, 없으면 바로 닫는다.
 * Esc·바깥·X·취소를 모두 requestClose 로 잇고, 저장에 성공했을 때만 원래 닫기 함수를 바로 부른다.
 */
export function useUnsavedClose({
  dirty,
  busy = false,
  onClose,
}: {
  dirty: boolean;
  busy?: boolean;
  onClose: () => void;
}) {
  const [asking, setAsking] = useState(false);
  // 처음 값으로 되돌렸거나 저장·삭제가 시작되면 묻던 것도 걷는다.
  if (asking && (!dirty || busy)) setAsking(false);

  return {
    asking,
    requestClose: () => {
      if (busy) return;
      if (dirty) setAsking(true);
      else onClose();
    },
    keep: () => setAsking(false),
  };
}

// 바깥·취소·X 로 띄우면 띠가 그려질 때 초점은 이미 칸을 떠났다. 그래서 마지막으로 초점을 받은 칸을 늘 기억한다.
// 이 파일은 서버에서도 읽히므로 document 가 있을 때만 듣는다.
const FIELD =
  'input, textarea, select, [contenteditable="true"], [role="checkbox"], [role="switch"], button[aria-pressed]';
let lastField: HTMLElement | null = null;
if (typeof document !== "undefined") {
  document.addEventListener("focusin", ({ target }) => {
    if (target instanceof HTMLElement && target.matches(FIELD)) lastField = target;
  });
}

/** 저장하지 않고 창을 닫거나 다른 것으로 넘어가려 할 때 창 아래 버튼 자리에서 한 번 더 묻는다. */
export function UnsavedFooter({
  onKeep,
  onDiscard,
  onSave,
  canSave = true,
  saveLabel = "저장",
}: {
  onKeep: () => void;
  onDiscard: () => void;
  onSave: () => void;
  canSave?: boolean;
  saveLabel?: string;
}) {
  // 이 창에서 초점을 받은 칸이 없을 때 돌아갈 곳. [계속 고치기]의 autoFocus 가 초점을 가져가기 전에 기억한다.
  const [from] = useState(() => document.activeElement);

  return (
    <div role="alert" className="w-full space-y-2.5">
      <p className="text-sm font-semibold">저장하지 않은 내용이 있습니다.</p>
      <div className="flex flex-wrap items-center justify-end gap-1 sm:gap-2 max-[400px]:[&_button]:px-2">
        <Button
          type="button"
          variant="outline"
          className="mr-auto text-destructive hover:text-destructive"
          onClick={onDiscard}
        >
          저장하지 않기
        </Button>
        <Button
          type="button"
          variant="outline"
          autoFocus
          onClick={(event) => {
            onKeep();
            // 모달 뒤 화면의 칸이나 사라진 칸으로는 돌려주지 않는다.
            const box = event.currentTarget.closest('[role="dialog"], form');
            const back = box?.contains(lastField) ? lastField : from;
            if (back instanceof HTMLElement && back.isConnected) back.focus();
          }}
        >
          계속 고치기
        </Button>
        <Button
          type="button"
          disabled={!canSave}
          onClick={() => {
            // 저장이 빈 필수 칸으로 초점을 옮긴 뒤에 띠를 걷어야 그 칸에 초점이 남는다.
            onSave();
            onKeep();
          }}
        >
          {saveLabel}
        </Button>
      </div>
    </div>
  );
}
