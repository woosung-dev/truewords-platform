"use client";

import { useMemo } from "react";
import type { DailyCount } from "@/features/analytics/types";
import { SeriesPanel } from "./series-panel";

export default function DailyTrendBars({ data }: { data: DailyCount[] }) {
  const categories = useMemo(() => [{ label: "검색 수", color: "--primary", values: data }], [data]);
  return <SeriesPanel name="일별 검색량" categories={categories} />;
}
