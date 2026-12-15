"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";

type Entry = { date: string; count: number | null };
export type Category = { label: string; color: string; striped?: boolean; values: Entry[] };
export function SeriesPanel({ name, categories }: { name: string; categories: Category[] }) {
  const host = useRef<HTMLDivElement>(null);
  const [raw, setRaw] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const dates = categories[0]?.values.map((v) => v.date) ?? [];

  useEffect(() => {
    if (raw || loadFailed || !host.current) return;
    const element = host.current;
    let active = true;
    let dispose: (() => void) | undefined;
    import("./render-series")
      .then(({ renderSeries }) => {
        if (active) dispose = renderSeries(element, categories);
      })
      .catch(() => {
        if (active) setLoadFailed(true);
      });
    return () => {
      active = false;
      dispose?.();
    };
  }, [raw, loadFailed, categories]);

  const tableVisible = raw || loadFailed;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <ul className="flex min-w-0 flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {categories.map((s) => (
            <li key={s.label} className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="size-2 rounded-xs"
                style={{
                  backgroundColor: `var(${s.color})`,
                  backgroundImage: s.striped
                    ? "repeating-linear-gradient(45deg, transparent 0 2px, var(--foreground) 2px 3px)"
                    : undefined,
                }}
              />
              {s.label}
            </li>
          ))}
        </ul>
        {!loadFailed && (
          <Button
            variant="outline"
            size="sm"
            type="button"
            aria-label={`${name} 원자료 표`}
            aria-pressed={raw}
            onClick={() => setRaw(!raw)}
          >
            {raw ? "그래프 보기" : "표로 보기"}
          </Button>
        )}
      </div>
      {tableVisible ? (
        <section
          key="source"
          aria-label={`${name} 원자료`}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: 넓은 표를 키보드로 가로·세로 스크롤하려면 포커스가 필요하다
          tabIndex={0}
          className="h-52 overflow-auto rounded-md border focus-visible:outline-2 focus-visible:outline-ring"
        >
          <table className="w-full whitespace-nowrap text-right text-xs tabular-nums">
            <caption className="sr-only">{name} 일별 원자료 · UTC · 건</caption>
            <thead className="sticky top-0 bg-muted">
              <tr>
                <th scope="col" className="p-2 text-left">
                  날짜 (UTC)
                </th>
                {categories.map((s) => (
                  <th scope="col" className="p-2" key={s.label}>
                    {s.label} (건)
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {dates.map((date, i) => (
                <tr key={date} className="border-t">
                  <th scope="row" className="p-2 text-left font-normal">
                    {date}
                  </th>
                  {categories.map((s) => (
                    <td className="p-2" key={s.label}>
                      {s.values[i]?.count?.toLocaleString("ko-KR") ?? "—"}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : (
        <div
          key="chart"
          ref={host}
          role="img"
          aria-label={`${name} 그래프. 같은 수치는 표로 보기에서 확인할 수 있습니다.`}
          className="h-52 w-full"
        />
      )}
    </>
  );
}
