import { BarChart } from "echarts/charts";
import { GridComponent, TooltipComponent } from "echarts/components";
import { init, use } from "echarts/core";
import { SVGRenderer } from "echarts/renderers";
import type { Category } from "./series-panel";

use([BarChart, GridComponent, TooltipComponent, SVGRenderer]);

export function renderSeries(element: HTMLElement, categories: Category[]) {
  const chart = init(element, undefined, { renderer: "svg" });
  const styles = getComputedStyle(element);
  const color = (token: string) => styles.getPropertyValue(token).trim();
  chart.setOption({
    animation: false,
    textStyle: { fontFamily: styles.fontFamily },
    grid: { left: 38, right: 9, top: 12, bottom: 30, outerBoundsMode: "none" },
    tooltip: { trigger: "axis", confine: true, renderMode: "richText", axisPointer: { type: "shadow" } },
    xAxis: {
      type: "category",
      data: categories[0]?.values.map((row) => row.date),
      axisTick: { show: false },
      axisLabel: { formatter: (date: string) => date.slice(5), hideOverlap: true, color: color("--muted-foreground") },
      axisLine: { lineStyle: { color: color("--border") } },
    },
    yAxis: {
      type: "value",
      minInterval: 1,
      splitNumber: 4,
      axisLabel: { color: color("--muted-foreground") },
      splitLine: { lineStyle: { color: color("--border"), type: "dashed" } },
    },
    series: categories.map((category) => ({
      name: category.label,
      type: "bar",
      stack: "total",
      barMaxWidth: 24,
      data: category.values.map((row) => row.count),
      itemStyle: {
        color: color(category.color),
        decal: category.striped
          ? {
              symbol: "rect",
              dashArrayX: [1, 0],
              dashArrayY: [1, 4],
              rotation: -Math.PI / 4,
              color: color("--foreground"),
            }
          : undefined,
      },
    })),
  });
  const observer = new ResizeObserver(() => chart.resize());
  observer.observe(element);
  return () => {
    observer.disconnect();
    chart.dispose();
  };
}
