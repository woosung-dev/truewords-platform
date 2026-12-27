"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { voiceSkipAPI, voiceSkipOverviewKey } from "./api";
import BookDialog from "./book-dialog";

/** 저작물별 현황 표의 "낭독 제외 항목" 칸. 들을 수 있는 책(원문 공개)이 있어야 설정할 수 있다. */
export default function SeriesSkipCell({ series, title }: { series: string; title: string }) {
  const query = useQuery({ queryKey: voiceSkipOverviewKey, queryFn: voiceSkipAPI.overview });
  const [open, setOpen] = useState(false);

  if (query.isPending) return <span className="text-xs text-muted-foreground">불러오는 중</span>;
  if (query.isError) {
    return (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-label={`${title} 낭독 제외 항목 다시 불러오기`}
        onClick={() => query.refetch()}
      >
        다시 불러오기
      </Button>
    );
  }
  const books = query.data.books.filter((book) => book.series === series);
  if (books.length === 0) return <span className="text-xs text-muted-foreground">원문 공개 전</span>;

  const configured = books.filter((book) => book.skip_item_ids.length > 0);
  const summary =
    configured.length === 0
      ? "모두 읽음"
      : books.length > 1
        ? `${books.length}권 중 ${configured.length}권 설정함`
        : query.data.items
            .filter((item) => books[0].skip_item_ids.includes(item.id))
            .map((item) => item.name)
            .join(", ");
  return (
    <div className="flex w-28 flex-col items-start gap-1 whitespace-normal @max-[45rem]:w-auto @max-[45rem]:flex-row @max-[45rem]:items-center @max-[45rem]:justify-between">
      <span className={cn("min-w-0", !configured.length && "text-muted-foreground")}>{summary}</span>
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-label={`${title} 낭독 제외 항목 설정`}
        onClick={() => setOpen(true)}
      >
        설정
      </Button>
      {open && <BookDialog books={books} items={query.data.items} onClose={() => setOpen(false)} />}
    </div>
  );
}
