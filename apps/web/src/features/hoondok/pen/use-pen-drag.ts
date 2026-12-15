"use client";

// 밑줄 모드 — 브라우저 기본 텍스트 선택 없이 손가락(또는 마우스)으로 그은 글자 범위를 DOM Range 로 돌려준다.
// 휴대폰 Chrome 은 길게 눌러 고르면 기본 선택 메뉴와 Google "터치하여 검색" 시트가 글을 가린다. 모드가 켜지면
// 본문에 user-select·touch-callout·touch-action 을 꺼(CSS `[data-pen]`) 기본 선택이 아예 일어나지 않게 하고,
// 손가락 좌표에서 글자 위치를 직접 찾는다. 모드가 꺼져 있으면 아무것도 하지 않는다(기존 길게 누르기 그대로).
import { type RefObject, useCallback, useEffect, useRef, useState } from "react";

/** overlay 기준 좌표의 사각형 — 긋는 중 미리보기 */
export type PenBox = { top: number; left: number; width: number; height: number };
type Caret = { node: Node; offset: number };

/** 이만큼 움직여야 긋기로 본다. 그 전에 손을 떼면 그냥 누르기(밑줄 누르기 등 click 이 그대로 간다) */
const DRAG_PX = 6;

type CaretPositionDoc = Document & {
  caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
  caretRangeFromPoint?: (x: number, y: number) => Range | null;
};

/** 글자 하나하나의 상자를 재서 (x, y) 에 놓인 글자 경계를 찾는다 — 표준 API 가 없거나 본문 밖을 줄 때의 대체 */
function measureCaret(root: Element, x: number, y: number): Caret | null {
  const hit = document.elementFromPoint(x, y);
  const scope = hit && root.contains(hit) ? hit : null;
  if (!scope) return null;
  const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let best: { caret: Caret; dist: number } | null = null;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const length = node.textContent?.length ?? 0;
    for (let i = 0; i < length; i++) {
      range.setStart(node, i);
      range.setEnd(node, i + 1);
      const rect = range.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      // 같은 줄(세로로 걸친 글자)을 먼저, 그 안에서 가로로 가까운 글자를 고른다
      const dy = y < rect.top ? rect.top - y : y > rect.bottom ? y - rect.bottom : 0;
      const dx = x < rect.left ? rect.left - x : x > rect.right ? x - rect.right : 0;
      const dist = dy * 1000 + dx;
      const offset = x > (rect.left + rect.right) / 2 ? i + 1 : i;
      if (!best || dist < best.dist) best = { caret: { node, offset }, dist };
      if (dist === 0) return best.caret;
    }
  }
  return best?.caret ?? null;
}

/** (x, y) 의 글자 경계. 본문 안 글자가 아니면 null */
export function caretAt(root: Element, x: number, y: number): Caret | null {
  const doc = document as CaretPositionDoc;
  let caret: Caret | null = null;
  if (typeof doc.caretPositionFromPoint === "function") {
    const position = doc.caretPositionFromPoint(x, y);
    if (position) caret = { node: position.offsetNode, offset: position.offset };
  } else if (typeof doc.caretRangeFromPoint === "function") {
    const range = doc.caretRangeFromPoint(x, y);
    if (range) caret = { node: range.startContainer, offset: range.startOffset };
  }
  if (caret && caret.node.nodeType === Node.TEXT_NODE && root.contains(caret.node)) return caret;
  return measureCaret(root, x, y);
}

/** 두 글자 경계를 문서 순서대로 놓은 Range */
export function orderedRange(a: Caret, b: Caret): Range {
  const range = document.createRange();
  range.setStart(a.node, a.offset);
  range.setEnd(b.node, b.offset);
  // 끝이 시작보다 앞이면 Range 가 접힌다 — 그때는 거꾸로 놓는다
  if (range.collapsed && (a.node !== b.node || a.offset !== b.offset)) {
    range.setStart(b.node, b.offset);
    range.setEnd(a.node, a.offset);
  }
  return range;
}

function boxesOf(range: Range, base: DOMRect): PenBox[] {
  if (typeof range.getClientRects !== "function") return [];
  return Array.from(range.getClientRects())
    .filter((rect) => rect.width > 0 && rect.height > 0)
    .map((rect) => ({
      top: rect.top - base.top,
      left: rect.left - base.left,
      width: rect.width,
      height: rect.height,
    }));
}

/**
 * 밑줄 모드에서 그은 범위를 알린다. `rootRef` 는 글자가 든 본문, `overlayRef` 는 미리보기 사각형을 그릴
 * position: relative 감싸개(본문과 같아도 된다). 다 그으면 onCommit(range, isTouch) 를 부른다.
 * `isHeld` 면 다 그은 뒤에도 미리보기를 남긴다 — 그은 구절에 도구가 뜨는 화면에서 무엇을 골랐는지 보이게.
 * 남긴 미리보기는 다음 긋기·모드 끄기·clearPreview() 로 지운다.
 */
export function usePenDrag({
  rootRef,
  overlayRef,
  isOn,
  isHeld = false,
  onCommit,
}: {
  rootRef: RefObject<HTMLElement | null>;
  overlayRef: RefObject<HTMLElement | null>;
  isOn: boolean;
  isHeld?: boolean;
  onCommit: (range: Range, isTouch: boolean) => void;
}) {
  const [preview, setPreview] = useState<PenBox[]>([]);
  const commitRef = useRef(onCommit);
  useEffect(() => {
    commitRef.current = onCommit;
  }, [onCommit]);
  const heldRef = useRef(isHeld);
  useEffect(() => {
    heldRef.current = isHeld;
  }, [isHeld]);
  const clearPreview = useCallback(() => setPreview([]), []);

  useEffect(() => {
    const root = rootRef.current;
    if (!isOn || !root) return;
    let drag: { id: number; start: Caret; x: number; y: number; moved: boolean; touch: boolean } | null = null;
    let last: Range | null = null;
    let frame = 0;

    const draw = () => {
      frame = 0;
      const overlay = overlayRef.current;
      setPreview(last && overlay ? boxesOf(last, overlay.getBoundingClientRect()) : []);
    };
    const reset = () => {
      drag = null;
      last = null;
      cancelAnimationFrame(frame);
      frame = 0;
      setPreview([]);
    };
    const onDown = (event: PointerEvent) => {
      if (!event.isPrimary || event.button !== 0) return;
      const start = caretAt(root, event.clientX, event.clientY);
      if (!start) return;
      drag = {
        id: event.pointerId,
        start,
        x: event.clientX,
        y: event.clientY,
        moved: false,
        touch: event.pointerType !== "mouse",
      };
    };
    const onMove = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.id) return;
      if (!drag.moved) {
        if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < DRAG_PX) return;
        drag.moved = true;
        // 긋기가 시작된 뒤에만 붙잡는다 — 처음부터 붙잡으면 밑줄 누르기(click)의 대상이 본문으로 바뀐다
        root.setPointerCapture?.(event.pointerId);
      }
      const end = caretAt(root, event.clientX, event.clientY);
      if (!end) return;
      last = orderedRange(drag.start, end);
      if (!frame) frame = requestAnimationFrame(draw);
    };
    const onUp = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.id) return;
      const { moved, touch } = drag;
      const range = last;
      reset();
      if (!moved || !range || range.collapsed) return;
      const overlay = overlayRef.current;
      if (heldRef.current && overlay) setPreview(boxesOf(range, overlay.getBoundingClientRect()));
      commitRef.current(range, touch);
    };
    const onCancel = (event: PointerEvent) => {
      if (drag && event.pointerId === drag.id) reset();
    };
    // 모드 중 길게 누르기는 아무 메뉴도 띄우지 않는다
    const onContextMenu = (event: Event) => event.preventDefault();
    // 마우스로 그을 때도 기본 선택이 생기지 않게 한다(user-select 만으로는 바깥에서 시작한 선택이 남는다)
    const onSelectStart = (event: Event) => event.preventDefault();

    root.addEventListener("pointerdown", onDown);
    root.addEventListener("pointermove", onMove);
    root.addEventListener("pointerup", onUp);
    root.addEventListener("pointercancel", onCancel);
    root.addEventListener("contextmenu", onContextMenu);
    root.addEventListener("selectstart", onSelectStart);
    // 모드를 켤 때 남아 있던 기본 선택은 지운다
    window.getSelection()?.removeAllRanges();
    return () => {
      root.removeEventListener("pointerdown", onDown);
      root.removeEventListener("pointermove", onMove);
      root.removeEventListener("pointerup", onUp);
      root.removeEventListener("pointercancel", onCancel);
      root.removeEventListener("contextmenu", onContextMenu);
      root.removeEventListener("selectstart", onSelectStart);
      cancelAnimationFrame(frame);
      setPreview([]);
    };
  }, [isOn, rootRef, overlayRef]);

  return { preview, clearPreview };
}

/** 밑줄 모드의 위·아래 버튼이 굴릴 곳 — 본문을 담은 가장 가까운 스크롤 상자, 없으면 창 */
export function scrollPage(from: HTMLElement | null, direction: 1 | -1) {
  let el = from?.parentElement ?? null;
  while (el) {
    const { overflowY } = getComputedStyle(el);
    if ((overflowY === "auto" || overflowY === "scroll") && el.scrollHeight > el.clientHeight) {
      el.scrollBy({ top: direction * el.clientHeight * 0.6, behavior: "smooth" });
      return;
    }
    el = el.parentElement;
  }
  window.scrollBy({ top: direction * window.innerHeight * 0.6, behavior: "smooth" });
}
