"use client";

import type { UseQueryResult } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SERIES_TITLE } from "../labels";
import type { SeriesSummaryItem } from "../types";
import SeriesSkipCell from "../voice-skip/series-skip-cell";
import SeriesCoverCell from "./series-cover-cell";

const COUNTS = [
  ["registered", "등록"],
  ["allowed", "공개"],
  ["pending", "대기"],
  ["withdrawn", "철회"],
  ["chunk_count", "청크 수"],
] as const;

interface Props {
  query: UseQueryResult<{ items: SeriesSummaryItem[] }>;
  onBulk: (item: SeriesSummaryItem) => void;
}

/** API-HD-028 시리즈 요약표. 청크 수는 시드가 채우기 전까지 null 이라 "—" 로 둔다. 표지 칸은 API-HD-092, 낭독 제외 항목 칸은 API-HD-157. */
export default function SeriesSummary({ query, onBulk }: Props) {
  if (query.isPending) return <p role="status">시리즈 요약을 불러오는 중입니다.</p>;
  if (query.isError) {
    return (
      <div role="alert" className="rounded-xl border p-4">
        <p>시리즈 요약을 불러오지 못했습니다.</p>
        <Button variant="outline" onClick={() => query.refetch()}>
          다시 시도
        </Button>
      </div>
    );
  }
  if (query.data.items.length === 0) {
    return (
      <p className="rounded-xl border border-dashed p-8 text-muted-foreground">
        권리 원장이 비어 있어요. VM 에서 <code>seed_content_rights_from_qdrant.py</code> 를 먼저 실행합니다
      </p>
    );
  }
  return (
    <Card className="@container p-0">
      <Table className="@max-[45rem]:block">
        <TableHeader className="@max-[45rem]:sr-only">
          <TableRow>
            <TableHead>저작물</TableHead>
            <TableHead>표지</TableHead>
            <TableHead>낭독 제외 항목</TableHead>
            {COUNTS.map(([key, label]) => (
              <TableHead key={key} className="text-right">
                {label}
              </TableHead>
            ))}
            <TableHead />
          </TableRow>
        </TableHeader>
        <TableBody className="@max-[45rem]:block">
          {query.data.items.map((item) => (
            <TableRow
              key={item.series}
              className="@max-[45rem]:grid @max-[45rem]:grid-cols-3 @max-[45rem]:items-center @max-[45rem]:gap-2 @max-[45rem]:p-4 @max-[45rem]:[&>td]:p-0"
            >
              <TableCell className="min-w-32 whitespace-normal font-medium @max-[45rem]:col-span-2">
                {item.title || SERIES_TITLE[item.series] || item.series}
              </TableCell>
              <TableCell className="@max-[45rem]:col-span-3">
                <SeriesCoverCell item={item} title={item.title || SERIES_TITLE[item.series] || item.series} />
              </TableCell>
              <TableCell className="@max-[45rem]:col-span-3">
                <span className="hidden text-xs text-muted-foreground @max-[45rem]:block">낭독 제외 항목</span>
                <SeriesSkipCell series={item.series} title={item.title || SERIES_TITLE[item.series] || item.series} />
              </TableCell>
              {COUNTS.map(([key, label]) => (
                <TableCell key={key} className="text-right tabular-nums @max-[45rem]:text-left">
                  <span className="hidden text-xs text-muted-foreground @max-[45rem]:block">{label}</span>
                  {item[key] ?? "—"}
                </TableCell>
              ))}
              <TableCell className="text-right @max-[45rem]:col-start-3 @max-[45rem]:row-start-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onBulk(item)}
                  aria-label={`${item.title} 일괄 변경`}
                >
                  일괄 변경
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  );
}
