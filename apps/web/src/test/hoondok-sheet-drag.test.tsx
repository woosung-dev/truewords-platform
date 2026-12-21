// 하단 시트 끌어 닫기 — 충분히 끌면 닫고, 조금 끌면 제자리로, 본문이 스크롤된 상태·위로 끌기·넓은 화면은 시트를 움직이지 않는다.
import { act, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSheetDragDismiss } from "@/components/hoondok";

function Panel({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useSheetDragDismiss(ref, onClose);
  return (
    <div data-testid="panel" ref={ref}>
      <div className="sheet__grip" data-testid="grip" />
      <p data-testid="body">본문</p>
      <input data-testid="field" />
    </div>
  );
}

function touch(target: Element, type: string, y: number, x = 100) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  const touches = type === "touchend" ? [] : [{ clientX: x, clientY: y }];
  Object.defineProperty(event, "touches", { value: touches });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

/** 시작 → 몇 번 나눠 움직임 → 뗌. 마지막 move 이벤트를 돌려준다 */
function drag(target: Element, from: number, to: number) {
  touch(target, "touchstart", from);
  let last: Event | undefined;
  const steps = 4;
  for (let i = 1; i <= steps; i += 1) {
    vi.advanceTimersByTime(100);
    last = touch(target, "touchmove", from + ((to - from) * i) / steps);
  }
  touch(target, "touchend", to);
  return last as Event;
}

function setWide(isWide: boolean) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: isWide && query.includes("min-width"),
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
}

describe("useSheetDragDismiss", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setWide(false);
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(400);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("패널 높이의 1/4 넘게 아래로 끌면 닫는다", () => {
    const onClose = vi.fn();
    render(<Panel onClose={onClose} />);
    const move = drag(screen.getByTestId("body"), 100, 300);
    expect(move.defaultPrevented).toBe(true);
    expect(screen.getByTestId("panel").style.transform).toContain("translateY");
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("조금만 천천히 끌면 제자리로 돌아온다", () => {
    const onClose = vi.fn();
    render(<Panel onClose={onClose} />);
    drag(screen.getByTestId("grip"), 100, 140);
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId("panel").style.transform).toBe("");
  });

  it("본문이 스크롤된 상태에서는 스크롤에 맡긴다", () => {
    const onClose = vi.fn();
    render(<Panel onClose={onClose} />);
    const panel = screen.getByTestId("panel");
    panel.scrollTop = 80;
    const move = drag(screen.getByTestId("body"), 100, 300);
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(move.defaultPrevented).toBe(false);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("위로 끌기·입력칸에서 시작한 끌기는 무시한다", () => {
    const onClose = vi.fn();
    render(<Panel onClose={onClose} />);
    drag(screen.getByTestId("body"), 300, 100);
    drag(screen.getByTestId("field"), 100, 300);
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("넓은 화면(가운데 창)에서는 끌어 닫지 않는다", () => {
    setWide(true);
    const onClose = vi.fn();
    render(<Panel onClose={onClose} />);
    drag(screen.getByTestId("body"), 100, 300);
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(onClose).not.toHaveBeenCalled();
  });
});
