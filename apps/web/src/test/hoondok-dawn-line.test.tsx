import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HomeDawnLine } from "../features/hoondok/components/home-dawn-line";
import { isBeforeDayStart, msUntilDawnChange } from "../features/hoondok/today";

// KST 05:00 = 전날 20:00Z, KST 00:00 = 전날 15:00Z
describe("새벽 경계 (KST 0~5시)", () => {
  it("04:59 는 새벽, 05:00 은 아니다", () => {
    expect(isBeforeDayStart(new Date("2026-12-16T19:59:00Z"))).toBe(true);
    expect(isBeforeDayStart(new Date("2026-12-16T20:00:00Z"))).toBe(false);
  });

  it("23:59 는 아니고 00:00 부터 새벽이다", () => {
    expect(isBeforeDayStart(new Date("2026-12-16T14:59:00Z"))).toBe(false);
    expect(isBeforeDayStart(new Date("2026-12-16T15:00:00Z"))).toBe(true);
  });

  it("다음 바뀌는 시각까지 남은 시간", () => {
    // 04:59 → 05:00 까지 1분, 05:00 → 다음 00:00 까지 19시간
    expect(msUntilDawnChange(new Date("2026-12-16T19:59:00Z"))).toBe(60_000);
    expect(msUntilDawnChange(new Date("2026-12-16T20:00:00Z"))).toBe(19 * 3_600_000);
    expect(msUntilDawnChange(new Date("2026-12-16T14:59:00Z"))).toBe(60_000);
  });
});

describe("홈 새벽 한 줄", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("04:59 에 보이고 05:00 이 되면 사라진다", () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(new Date("2026-12-16T19:59:00Z"));
    render(<HomeDawnLine />);
    expect(screen.getByText("새 말씀은 새벽 5시에 열려요")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(screen.queryByText("새 말씀은 새벽 5시에 열려요")).not.toBeInTheDocument();
  });

  it("23:59 에 열어 둔 화면이 00:00 에 보이고 05:00 에 다시 사라진다", () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(new Date("2026-12-16T14:59:00Z"));
    render(<HomeDawnLine />);
    expect(screen.queryByText("새 말씀은 새벽 5시에 열려요")).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(screen.getByText("새 말씀은 새벽 5시에 열려요")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(5 * 3_600_000);
    });
    expect(screen.queryByText("새 말씀은 새벽 5시에 열려요")).not.toBeInTheDocument();
  });

  it("05:00 이후에는 보이지 않는다", () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(new Date("2026-12-16T20:00:00Z"));
    render(<HomeDawnLine />);
    expect(screen.queryByText("새 말씀은 새벽 5시에 열려요")).not.toBeInTheDocument();
  });
});
