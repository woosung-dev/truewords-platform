// BL-6 — ModesChart 컴포넌트 단위 테스트

import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/features/analytics/components/render-series", () => ({ renderSeries: vi.fn(() => () => {}) }));

import { ModesChart } from "@/features/analytics/components/modes-chart";
import { renderSeries } from "@/features/analytics/components/render-series";
import type { DailyModeCount } from "@/features/analytics/types";

afterEach(() => {
  cleanup();
});

describe("ModesChart", () => {
  it("loading 시 skeleton 노출", () => {
    render(<ModesChart rows={undefined} loading={true} />);
    expect(screen.getByText("일별 응답 모드 분포")).toBeInTheDocument();
  });

  it("빈 데이터 시 '데이터가 없습니다' 노출", () => {
    render(<ModesChart rows={[]} loading={false} />);
    expect(screen.getByText("데이터가 없습니다")).toBeInTheDocument();
  });

  it("pastoral override 비율 계산 + 노출", () => {
    const rows: DailyModeCount[] = [
      { date: "2026-05-13", mode: "pastoral", persona_overridden: true, count: 3 },
      { date: "2026-05-13", mode: "pastoral", persona_overridden: false, count: 7 },
      { date: "2026-05-13", mode: "pastoral", persona_overridden: null, count: 2 },
      { date: "2026-05-13", mode: "standard", persona_overridden: false, count: 50 },
    ];
    render(<ModesChart rows={rows} loading={false} />);
    // pastoral 합계 12 (3+7+2), override 3 → 25%
    expect(screen.getByText("목회상담 자동 전환 3/12 (25%)")).toBeInTheDocument();
  });

  it("같은 데이터로 다시 렌더해도 차트를 새로 만들지 않는다", async () => {
    vi.mocked(renderSeries).mockClear();
    const rows: DailyModeCount[] = [{ date: "2026-05-13", mode: "standard", persona_overridden: false, count: 5 }];
    const { rerender } = render(<ModesChart rows={rows} loading={false} />);
    await waitFor(() => expect(renderSeries).toHaveBeenCalledTimes(1));
    rerender(<ModesChart rows={rows} loading={false} />);
    // 차트 모듈은 동적 import 라 다시 만들었다면 그 호출이 끝날 때까지 기다린다.
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(renderSeries).toHaveBeenCalledTimes(1);
  });

  it("pastoral 데이터 없으면 override 라벨 미노출", () => {
    const rows: DailyModeCount[] = [{ date: "2026-05-13", mode: "standard", persona_overridden: false, count: 5 }];
    render(<ModesChart rows={rows} loading={false} />);
    expect(screen.queryByText(/목회상담 자동 전환/)).not.toBeInTheDocument();
  });
});
