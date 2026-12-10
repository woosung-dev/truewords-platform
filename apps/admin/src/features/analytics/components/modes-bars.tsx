"use client";

import { useMemo } from "react";
import { MODES, type Mode } from "./modes";
import { SeriesPanel } from "./series-panel";

const SERIES: Record<Mode, [string, string]> = {
  standard: ["표준", "--chart-1"],
  theological: ["신학자", "--chart-2"],
  pastoral: ["목회상담", "--chart-3"],
  beginner: ["초신자", "--chart-4"],
  kids: ["어린이", "--chart-5"],
};

export default function ModesBars({ data }: { data: ({ date: string } & Partial<Record<Mode, number>>)[] }) {
  const categories = useMemo(
    () =>
      MODES.map((mode) => ({
        label: SERIES[mode][0],
        color: SERIES[mode][1],
        striped: mode === "kids",
        values: data.map((row) => ({ date: row.date, count: row[mode] ?? null })),
      })),
    [data],
  );
  return <SeriesPanel name="일별 응답 모드 분포" categories={categories} />;
}
