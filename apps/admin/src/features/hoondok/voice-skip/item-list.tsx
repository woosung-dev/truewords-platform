"use client";

import { useQuery } from "@tanstack/react-query";
import type { VoiceSkipItemResponse } from "@truewords/api-client-ts/types";
import { Button } from "@/components/ui/button";
import { voiceSkipAPI, voiceSkipKey, voiceSkipOverviewKey } from "./api";
import { places } from "./skip-text";

const SHOWN_PATTERNS = 2;
const GRID = "md:grid md:grid-cols-[11rem_minmax(0,1fr)_9rem_4rem] md:gap-x-6";

/** 낭독 제외 항목 탭 — 이름과 정규식, 그 항목을 안 읽는 책 (API-HD-157·158). */
export default function ItemList({ onEdit }: { onEdit: (item: VoiceSkipItemResponse) => void }) {
  const query = useQuery({ queryKey: voiceSkipOverviewKey, queryFn: voiceSkipAPI.overview });
  const counts = useQuery({ queryKey: [...voiceSkipKey, "counts"], queryFn: voiceSkipAPI.counts });

  if (query.isPending) return <p role="status">항목을 불러오는 중입니다.</p>;
  if (query.isError) {
    return (
      <div role="alert" className="space-y-3 rounded-xl border p-4">
        <p>항목을 불러오지 못했습니다.</p>
        <Button variant="outline" onClick={() => query.refetch()}>
          다시 시도
        </Button>
      </div>
    );
  }
  const { items, books } = query.data;
  const countOf = (id: string) => counts.data?.items.find((row) => row.item_id === id)?.count;
  return (
    <div className="overflow-hidden rounded-lg border bg-card">
      <div aria-hidden className={`hidden border-b px-4 py-2.5 text-sm font-medium ${GRID}`}>
        <span>이름</span>
        <span>정규식</span>
        <span>설정된 책</span>
        <span />
      </div>
      <ul className="divide-y">
        {items.map((item) => {
          const using = books.filter((book) => book.skip_item_ids.includes(item.id));
          const count = countOf(item.id);
          return (
            <li
              key={item.id}
              className={`grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-2 px-4 py-3 ${GRID}`}
            >
              <div>
                <h3 className="text-sm font-medium">{item.name}</h3>
                <p className="text-xs tabular-nums text-muted-foreground">
                  {count !== undefined ? places(count) : counts.isError ? "세지 못했습니다" : "세는 중"}
                </p>
              </div>
              <div className="col-span-2 row-start-2 min-w-0 space-y-1 md:col-span-1 md:row-start-auto">
                {item.patterns.slice(0, SHOWN_PATTERNS).map((pattern) => (
                  <code key={pattern} className="block truncate font-mono text-xs leading-5">
                    {pattern}
                  </code>
                ))}
                {item.patterns.length > SHOWN_PATTERNS && (
                  <p className="text-xs text-muted-foreground">외 {item.patterns.length - SHOWN_PATTERNS}개</p>
                )}
              </div>
              <p className="col-span-2 row-start-3 text-sm md:col-span-1 md:row-start-auto">
                <span className="text-muted-foreground md:sr-only">설정된 책: </span>
                {using.length === 0 ? (
                  <span className="text-muted-foreground">없음</span>
                ) : using.length <= 2 ? (
                  using.map((book) => book.title).join(", ")
                ) : (
                  `${using.length}권`
                )}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="col-start-2 row-start-1 md:col-start-auto md:row-start-auto"
                aria-label={`${item.name} 고치기`}
                onClick={() => onEdit(item)}
              >
                고치기
              </Button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
