"use client";

import { useQuery } from "@tanstack/react-query";
import { StatusBadge, type StatusTone } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { loadErrorMessage } from "@/features/hoondok/api-errors";
import { QUESTIONS_KEY } from "@/features/hoondok/components/pinned-questions-card";
import { FEED_REASON_LABEL, type FeedReason, questionsAPI } from "@/features/hoondok/questions-api";

export const FEED_KEY = [...QUESTIONS_KEY, "feed"] as const;
const SHOWN = 10;

const REASON_TONE: Record<FeedReason, StatusTone> = {
  pinned: "brass",
  hot: "success",
  new: "info",
  explore: "neutral",
};

/** 오늘 추천 순서 — 매일 자동으로 정해지는 순서를 미리 보여 준다(읽기 전용). */
export function TodayFeedCard() {
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: FEED_KEY,
    queryFn: () => questionsAPI.feed(),
  });
  const items = (data?.items ?? []).slice(0, SHOWN);

  return (
    <section aria-labelledby="feed-title">
      <Card className="p-0 overflow-hidden gap-0">
        <div className="px-5 py-4 border-b space-y-1">
          <h2 id="feed-title" className="text-base font-semibold">
            오늘 추천 순서{data ? ` · ${data.day}` : ""}
          </h2>
          <p className="text-sm text-muted-foreground">
            매일 자동으로 정해져요. 고정 다음에 요즘 인기 7 · 새 질문 2 · 골고루 1 자리로 채워요. 요즘 인기는 최근 2주의
            조회 + 나도 물어보기 × 3 이고, 오래된 날일수록 덜 쳐요.
          </p>
        </div>

        {isLoading ? (
          <div className="px-5 py-3 space-y-3" aria-busy="true">
            {["f1", "f2", "f3"].map((key) => (
              <Skeleton key={key} className="h-5 w-full" />
            ))}
          </div>
        ) : isError ? (
          <div className="p-5 text-center space-y-3">
            <p className="text-sm text-muted-foreground">
              {loadErrorMessage(error, "오늘 추천 순서를 불러올 수 없습니다.")}
            </p>
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              다시 시도
            </Button>
          </div>
        ) : items.length === 0 ? (
          <p className="m-5 rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
            추천 중인 질문이 없어요.
          </p>
        ) : (
          <ol>
            {items.map((item, index) => (
              <li key={item.id} className={`flex items-start gap-3 px-5 py-3 ${index > 0 ? "border-t" : ""}`}>
                <span className="w-6 text-sm text-muted-foreground tabular-nums pt-0.5">{index + 1}</span>
                <p className="flex-1 text-sm line-clamp-2">{item.question}</p>
                <StatusBadge tone={REASON_TONE[item.reason]}>{FEED_REASON_LABEL[item.reason]}</StatusBadge>
              </li>
            ))}
          </ol>
        )}
      </Card>
    </section>
  );
}
