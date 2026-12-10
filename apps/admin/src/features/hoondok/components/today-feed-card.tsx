"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Info } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { toast } from "sonner";
import { StatusBadge, type StatusTone } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { loadErrorMessage } from "@/features/hoondok/api-errors";
import { QUESTIONS_KEY } from "@/features/hoondok/components/pinned-questions-card";
import {
  FEED_BLOCK,
  FEED_REASON_LABEL,
  FEED_SIZE_OPTIONS,
  type FeedReason,
  type PublicQuestionFeedResponse,
  questionsAPI,
} from "@/features/hoondok/questions-api";

export const FEED_KEY = [...QUESTIONS_KEY, "feed"] as const;

const REASON_TONE: Record<FeedReason, StatusTone> = {
  pinned: "brass",
  hot: "success",
  interest: "info",
  random: "neutral",
};

// 계산식 툴팁의 15칸 띠 색 — 목록 배지 색과 같은 뜻으로 맞춘다(툴팁 바탕이 어둡다).
const CELL_CLASS: Record<Exclude<FeedReason, "pinned">, string> = {
  hot: "bg-success text-success-foreground",
  interest: "bg-info text-pastoral-foreground",
  random: "bg-background/25 text-background",
};

/** 오늘 추천 순서 — 매일 자동으로 정해지는 순서를 미리 보고, 고정 다음에 보일 개수를 정한다. */
export function TodayFeedCard() {
  const queryClient = useQueryClient();
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: FEED_KEY,
    queryFn: () => questionsAPI.feed(),
  });
  const resize = useMutation({
    mutationFn: (size: number) => questionsAPI.setFeedSize(size),
    onSuccess: (response, size) => {
      queryClient.setQueryData(FEED_KEY, response);
      toast.success(`추천을 ${size}개까지 보여 줍니다`);
    },
    onError: () => toast.error("표시 개수를 바꾸지 못했습니다"),
  });
  const items = data?.items ?? [];
  const pinned = items.filter((item) => item.reason === "pinned").length;

  return (
    <section aria-labelledby="feed-title">
      <Card className="p-0 overflow-hidden gap-0">
        <div className="px-5 py-4 border-b flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-1.5">
              <h2 id="feed-title" className="text-base font-semibold">
                오늘 추천 순서{data ? ` · ${data.day}` : ""}
              </h2>
              <FormulaTooltip interestOn={data?.interest_on ?? null} />
            </div>
            <p className="text-sm text-muted-foreground">
              매일 자동으로 정해져요.
              {data ? ` 고정 ${pinned}개 다음에 추천 ${data.size}개가 이어져요.` : ""}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="feed-size" className="text-sm text-muted-foreground whitespace-nowrap">
              표시 개수
            </label>
            <NativeSelect
              id="feed-size"
              className="w-24 tabular-nums"
              value={data?.size ?? ""}
              disabled={!data || resize.isPending}
              onChange={(event) => resize.mutate(Number(event.target.value))}
            >
              {!data && <option value="">—</option>}
              {FEED_SIZE_OPTIONS.map((size) => (
                <option key={size} value={size}>
                  {size}개
                </option>
              ))}
            </NativeSelect>
          </div>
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
          <FeedList items={items} />
        )}
      </Card>
    </section>
  );
}

function FeedList({ items }: { items: PublicQuestionFeedResponse["items"] }) {
  return (
    <ol>
      {items.map((item, index) => (
        <li key={item.id} className={`flex items-start gap-3 px-5 py-3 ${index > 0 ? "border-t" : ""}`}>
          <span className="w-6 text-sm text-muted-foreground tabular-nums pt-0.5">{index + 1}</span>
          <p className="flex-1 text-sm line-clamp-2">{item.question}</p>
          <StatusBadge tone={REASON_TONE[item.reason]}>{FEED_REASON_LABEL[item.reason]}</StatusBadge>
        </li>
      ))}
    </ol>
  );
}

/** 계산식은 터치와 키보드, 마우스 호버로 확인할 수 있다. */
function FormulaTooltip({ interestOn }: { interestOn: string | null }) {
  const [open, setOpen] = useState(false);
  const descriptionId = useId();
  return (
    <TooltipProvider delay={150}>
      <Tooltip open={open} onOpenChange={setOpen}>
        <TooltipTrigger
          aria-describedby={open ? descriptionId : undefined}
          closeOnClick={false}
          onClick={() => setOpen((previous) => !previous)}
          render={
            <button
              type="button"
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-muted-foreground hover:text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 cursor-help max-md:min-h-11"
            />
          }
        >
          <Info aria-hidden="true" className="size-3.5" />
          계산식
        </TooltipTrigger>
        <TooltipContent
          id={descriptionId}
          role="tooltip"
          side="bottom"
          align="start"
          className="block max-w-[min(24rem,calc(100vw-1rem))] px-4 py-3 text-left"
        >
          <p className="font-medium">고정 다음은 이 15칸을 되풀이해요</p>
          <ol aria-label="15칸 묶음" className="mt-2 grid grid-cols-15 gap-0.5">
            {FEED_BLOCK.map((reason, index) => (
              <li
                // biome-ignore lint/suspicious/noArrayIndexKey: 칸 번호 자체가 의미인 고정 배열이다.
                key={index}
                aria-label={`${index + 1}번째 ${FEED_REASON_LABEL[reason]}`}
                className={`h-5 rounded-[3px] text-[10px] leading-5 text-center tabular-nums ${CELL_CLASS[reason]}`}
              >
                {index + 1}
              </li>
            ))}
          </ol>
          <dl className="mt-3 space-y-2 leading-relaxed">
            <FormulaRow cell={CELL_CLASS.hot} term="1–7 요즘 인기">
              조회 + 나도 물어보기 × 3. 최근 2주만 세고, 7일 지날 때마다 절반으로 쳐요.
            </FormulaRow>
            <FormulaRow cell={CELL_CLASS.interest} term="8–11 요즘 관심">
              최근 7일 사람들이 물은 질문 중 뜻이 비슷한 수. 3일마다 다시 세요
              {interestOn ? ` (마지막 ${interestOn})` : " (아직 세지 않음)"}.
            </FormulaRow>
            <FormulaRow cell={CELL_CLASS.random} term="12–15 골고루">
              남은 질문에서 날마다 다르게 골라요.
            </FormulaRow>
          </dl>
          <p className="mt-3 text-background/70">
            한 번 나온 질문은 다시 나오지 않아요. 요즘 관심이 모자라면 그 칸은 요즘 인기로 채워요.
          </p>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

function FormulaRow({ cell, term, children }: { cell: string; term: string; children: ReactNode }) {
  return (
    <div>
      <dt className="flex items-center gap-2 font-medium">
        <span aria-hidden="true" className={`size-2.5 rounded-[2px] ${cell}`} />
        {term}
      </dt>
      <dd className="pl-[18px] text-background/80">{children}</dd>
    </div>
  );
}
