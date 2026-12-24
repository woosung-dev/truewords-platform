"use client";

// 저장하거나 보내지 않은 글이 있을 때 나가기 전에 한 번 묻는다. 닫기 버튼은 화면이 requestLeave 로 부르고,
// 앱 안 링크(←·하단 탭·메뉴)와 폰의 뒤로 가기는 여기서 가로챈다.
// 뒤로 가기는 글이 처음 달라질 때 기록 한 칸을 넣어 받는다. 주소는 그대로라 Next 라우터는 같은 화면으로 본다(app-shell 의 검색 층과 같은 방식).
// 나갈 때는 넣은 칸을 먼저 되돌린다 — 남겨 두면 다음 화면에서 뒤로 가기를 한 번 더 눌러야 한다.
// 새로고침과 앱 끄기는 막지 않는다.
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from "react";
import { ConfirmSheet } from "./confirm-sheet";

const GUARD_KEY = "hoondokLeaveGuard";

function isOnGuard(id: string): boolean {
  return window.history.state?.[GUARD_KEY] === id;
}

function pushGuard(id: string): void {
  // 되돌아올 때 브라우저가 스크롤을 옛 자리로 옮기지 않게 한다
  window.history.scrollRestoration = "manual";
  window.history.pushState({ [GUARD_KEY]: id }, "");
}

/** 넣은 칸이 맨 위에 있으면 되돌린 다음에, 아니면 바로 after 를 부른다 */
function popGuard(id: string, after?: () => void): void {
  if (!isOnGuard(id)) {
    after?.();
    return;
  }
  window.addEventListener(
    "popstate",
    () => {
      window.history.scrollRestoration = "auto";
      after?.();
    },
    { once: true },
  );
  window.history.back();
}

type LeaveGuard = {
  /** 닫기·나가기. 적던 글이 있으면 묻고, "나가기"를 골라야 action 을 부른다 */
  requestLeave: (action: () => void) => void;
  /** 묻지 않고 나간다(보내기를 마쳤을 때) */
  leave: (action: () => void) => void;
  /** 확인 창 자리. 시트 안이 아니라 시트 옆에 그린다 */
  confirm: ReactNode;
};

export function useLeaveGuard({
  isDirty,
  title = "쓰던 글을 지우고 나갈까요?",
  body,
  confirmLabel = "지우고 나가기",
  cancelLabel = "계속 쓰기",
  onBack,
}: {
  /** 처음 값과 달라 나가면 잃는 것이 있는가 */
  isDirty: boolean;
  title?: string;
  /** 무엇이 사라지는지 */
  body: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** 폰의 뒤로 가기가 할 일. 시트는 닫기를 준다. 없으면 앞 화면으로 간다 */
  onBack?: () => void;
}): LeaveGuard {
  const id = useId();
  const [pending, setPending] = useState<{ action: () => void } | null>(null);
  /** 기록 한 칸을 넣어 둔 주소. null 이면 넣지 않았다 */
  const armedHref = useRef<string | null>(null);
  const latest = useRef({ isDirty, onBack });
  useEffect(() => {
    latest.current = { isDirty, onBack };
  });

  // 한 번 넣으면 나갈 때까지 둔다 — 글을 지웠다 다시 쓸 때마다 기록을 넣고 빼지 않는다
  useEffect(() => {
    if (!isDirty || armedHref.current !== null) return;
    armedHref.current = window.location.href;
    pushGuard(id);
  }, [isDirty, id]);

  const leave = useCallback(
    (action: () => void) => {
      if (armedHref.current === null) {
        action();
        return;
      }
      armedHref.current = null;
      popGuard(id, action);
    },
    [id],
  );

  const requestLeave = useCallback(
    (action: () => void) => {
      if (latest.current.isDirty) setPending({ action });
      else leave(action);
    },
    [leave],
  );

  useEffect(() => {
    function onPopState() {
      // 다른 층이 넣은 칸이 빠졌거나(지금 자리가 내 칸이다) 이미 다른 화면으로 간 이동은 상관하지 않는다
      if (armedHref.current === null || isOnGuard(id) || window.location.href !== armedHref.current) return;
      const back = latest.current.onBack ?? (() => window.history.back());
      if (latest.current.isDirty) {
        pushGuard(id);
        setPending({ action: back });
        return;
      }
      armedHref.current = null;
      window.history.scrollRestoration = "auto";
      back();
    }
    function onClick(event: MouseEvent) {
      if (armedHref.current === null || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(link instanceof HTMLAnchorElement) || link.target === "_blank") return;
      if (link.origin !== window.location.origin || link.pathname === window.location.pathname) return;
      event.preventDefault();
      event.stopPropagation();
      // 나가기로 하면 같은 링크를 다시 누른다 — 앱바 ← 처럼 링크가 하던 일이 그대로 일어난다
      requestLeave(() => link.click());
    }
    window.addEventListener("popstate", onPopState);
    window.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("click", onClick, true);
    };
  }, [id, requestLeave]);

  // 저장하고 닫힌 시트는 넣어 둔 칸을 치운다. 다른 화면으로 떠났으면 맨 위가 내 칸이 아니라 아무 일도 하지 않는다
  useEffect(
    () => () => {
      if (armedHref.current === null) return;
      armedHref.current = null;
      popGuard(id);
    },
    [id],
  );

  const confirm = pending && (
    <ConfirmSheet
      title={title}
      body={body}
      confirmLabel={confirmLabel}
      cancelLabel={cancelLabel}
      onConfirm={() => {
        setPending(null);
        leave(pending.action);
      }}
      onCancel={() => setPending(null)}
    />
  );

  return { requestLeave, leave, confirm };
}
