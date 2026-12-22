"use client";

// 하단 시트를 아래로 끌어 닫는다. 패널이 맨 위까지 올라가 있을 때 아래로 끄는 손가락만 시트를 움직이고,
// 그 밖(본문 스크롤·가로 슬라이더·입력칸)은 그대로 둔다. 마우스는 손잡이(.sheet__grip)를 잡았을 때만 끈다.
// 넓은 화면(≥1024px)에서는 시트가 가운데 창이 되므로 끄지 않는다(sheet.css 와 같은 기준).
import { type RefObject, useEffect, useRef } from "react";

const WIDE_QUERY = "(min-width: 1024px)";
/** 이만큼 움직이기 전에는 탭·스크롤로 본다(px) */
const START_SLOP = 8;
/** 패널 높이에 대한 비율 — 이보다 많이 끌면 닫는다 */
const CLOSE_RATIO = 0.25;
/** 손을 뗄 때 이 속도(px/ms)보다 빠르게 내리고 있었으면 짧게 끌어도 닫는다 */
const FLICK_SPEED = 0.5;
const SETTLE_MS = 200;
/** 닫기를 부른 뒤 시트가 사라지기를 기다리는 시간. 말씀 검색은 history.back() 을 거쳐 늦게 닫힌다 */
const UNMOUNT_WAIT_MS = 400;

function isWide(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia(WIDE_QUERY).matches;
}

/** target 에서 panel 까지 올라가며 이미 아래로 스크롤된 영역이 있는지 본다 — 있으면 그 영역의 스크롤이 먼저다 */
function hasScrolledAncestor(target: EventTarget | null, panel: HTMLElement): boolean {
  let node = target instanceof Element ? target : null;
  while (node && node !== panel) {
    if (node instanceof HTMLElement && node.scrollTop > 0) return true;
    node = node.parentElement;
  }
  return panel.scrollTop > 0;
}

/** 끌기를 시작하면 안 되는 곳 — 글 입력, 슬라이더 */
function isDragExempt(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest("input, textarea, select, [contenteditable='true']") !== null;
}

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function useSheetDragDismiss(panelRef: RefObject<HTMLElement | null>, onClose: () => void): void {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const el: HTMLElement = panel;

    let startX = 0;
    let startY = 0;
    let lastY = 0;
    let lastT = 0;
    let speed = 0;
    let offset = 0;
    /** idle: 아직 판단 전, drag: 시트를 끄는 중, pass: 이번 제스처는 시트와 무관 */
    let mode: "none" | "idle" | "drag" | "pass" = "none";
    let pointerId: number | null = null;
    let closing = false;
    let settleTimer: ReturnType<typeof setTimeout> | undefined;

    function setOffset(px: number) {
      offset = px;
      el.style.transform = px > 0 ? `translateY(${px}px)` : "";
    }

    function begin(x: number, y: number, target: EventTarget | null) {
      if (closing || isWide()) {
        mode = "pass";
        return;
      }
      mode = isDragExempt(target) ? "pass" : "idle";
      startX = x;
      startY = y;
      lastY = y;
      lastT = performance.now();
      speed = 0;
      el.style.transition = "none";
    }

    /** true 를 돌려주면 이번 움직임은 시트가 가져간다(호출자가 기본 동작을 막는다) */
    function move(x: number, y: number, target: EventTarget | null): boolean {
      if (mode === "none" || mode === "pass") return false;
      const dy = y - startY;
      if (mode === "idle") {
        const dx = x - startX;
        if (Math.abs(dy) < START_SLOP && Math.abs(dx) < START_SLOP) return false;
        // 위로·가로로 움직였거나 본문이 스크롤된 상태면 이번 제스처는 스크롤에 맡긴다
        if (dy <= 0 || Math.abs(dx) > Math.abs(dy) || hasScrolledAncestor(target, el)) {
          mode = "pass";
          return false;
        }
        mode = "drag";
        startY = y;
      }
      const now = performance.now();
      const dt = now - lastT;
      if (dt > 0) speed = (y - lastY) / dt;
      lastY = y;
      lastT = now;
      setOffset(Math.max(0, y - startY));
      return true;
    }

    function end() {
      const wasDrag = mode === "drag";
      mode = "none";
      pointerId = null;
      if (!wasDrag) {
        el.style.transition = "";
        return;
      }
      const shouldClose = offset > el.offsetHeight * CLOSE_RATIO || (speed > FLICK_SPEED && offset > START_SLOP);
      const duration = prefersReducedMotion() ? 0 : SETTLE_MS;
      el.style.transition = `transform ${duration}ms ease-out`;
      if (shouldClose) {
        closing = true;
        setOffset(el.offsetHeight + 24);
        settleTimer = setTimeout(() => {
          onCloseRef.current();
          // 호출자가 시트를 내리지 않았다면(닫기를 막은 경우) 제자리로 돌려 둔다
          settleTimer = setTimeout(() => {
            closing = false;
            if (!el.isConnected) return;
            el.style.transition = "";
            setOffset(0);
          }, UNMOUNT_WAIT_MS);
        }, duration);
      } else {
        setOffset(0);
        settleTimer = setTimeout(() => {
          el.style.transition = "";
        }, duration);
      }
    }

    // 터치 — 본문 어디서든. 스크롤과 겨루므로 touchmove 는 passive 가 아니어야 막을 수 있다.
    function onTouchStart(event: TouchEvent) {
      if (event.touches.length !== 1) {
        mode = "pass";
        return;
      }
      const touch = event.touches[0];
      begin(touch.clientX, touch.clientY, event.target);
    }
    function onTouchMove(event: TouchEvent) {
      const touch = event.touches[0];
      if (!touch) return;
      if (move(touch.clientX, touch.clientY, event.target) && event.cancelable) event.preventDefault();
    }
    function onTouchEnd() {
      end();
    }

    // 마우스·펜 — 손잡이를 잡았을 때만(터치는 위에서 받는다)
    function onPointerDown(event: PointerEvent) {
      if (event.pointerType === "touch" || event.button !== 0) return;
      if (!(event.target instanceof Element) || !event.target.closest(".sheet__grip")) return;
      begin(event.clientX, event.clientY, event.target);
      pointerId = event.pointerId;
      el.setPointerCapture?.(event.pointerId);
      event.preventDefault();
    }
    function onPointerMove(event: PointerEvent) {
      if (event.pointerId !== pointerId) return;
      if (move(event.clientX, event.clientY, event.target)) event.preventDefault();
    }
    function onPointerUp(event: PointerEvent) {
      if (event.pointerId !== pointerId) return;
      end();
    }

    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    el.addEventListener("touchend", onTouchEnd);
    el.addEventListener("touchcancel", onTouchEnd);
    el.addEventListener("pointerdown", onPointerDown);
    el.addEventListener("pointermove", onPointerMove);
    el.addEventListener("pointerup", onPointerUp);
    el.addEventListener("pointercancel", onPointerUp);
    return () => {
      clearTimeout(settleTimer);
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", onTouchEnd);
      el.removeEventListener("touchcancel", onTouchEnd);
      el.removeEventListener("pointerdown", onPointerDown);
      el.removeEventListener("pointermove", onPointerMove);
      el.removeEventListener("pointerup", onPointerUp);
      el.removeEventListener("pointercancel", onPointerUp);
    };
  }, [panelRef]);
}
