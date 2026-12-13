"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowDown } from "lucide-react";
import { type ReactNode, useState } from "react";
import { AdminPageHeader } from "@/components/admin-page-header";
import { QueryErrorNotice } from "@/components/query-error-notice";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { analyticsAPI } from "@/features/analytics/api";
import SessionDetailModal from "@/features/analytics/components/session-detail-modal";
import type { NegativeFeedbackItem } from "@/features/analytics/types";

const FEEDBACK_LABELS: Record<string, string> = {
  // 긍정
  helpful: "도움됨",
  accurate: "정확",
  well_cited: "출처 명확",
  easy_to_understand: "이해 쉬움",
  comforting: "은혜/위로",
  // 부정
  inaccurate: "부정확",
  missing_citation: "출처 부족",
  irrelevant: "관련 없음",
  other: "기타",
};

// backend ENUM 이 'HELPFUL' 등 대문자로 저장될 가능성 → 매핑 키 일관화
function normalizeFeedbackType(t: string): string {
  return (t || "").toLowerCase();
}

// 날짜 포맷 (ko-KR, YYYY.MM.DD HH:mm)
// ─────────────────────────────────────────────
// 행마다 포매터를 새로 만들지 않도록 한 번만 만든다
const DATE_TIME_FORMAT = new Intl.DateTimeFormat("ko-KR", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function formatDate(isoString: string): string {
  return DATE_TIME_FORMAT.format(new Date(isoString)).replace(/\. /g, ".").replace(/\.$/, "");
}

function FeedbackDistribution({
  data,
  loading,
}: {
  data?: { feedback_type: string; count: number }[];
  loading: boolean;
}) {
  const total = (data ?? []).reduce((sum, item) => sum + item.count, 0);
  const categories = (data ?? [])
    .map(({ feedback_type, count }) => {
      const key = normalizeFeedbackType(feedback_type);
      return {
        key,
        count,
        name: FEEDBACK_LABELS[key] ?? feedback_type,
      };
    })
    .sort((a, b) => b.count - a.count);

  return (
    <section aria-labelledby="distribution-heading" className="min-w-0 overflow-hidden rounded-lg border bg-card">
      <header className="flex flex-wrap items-baseline justify-between gap-2 border-b px-4 py-3">
        <h2 id="distribution-heading" className="text-base font-semibold">
          피드백 유형 분포
        </h2>
        {!loading && total > 0 && (
          <span className="text-xs tabular-nums text-muted-foreground">전체 {total.toLocaleString("ko-KR")}건</span>
        )}
      </header>
      {loading ? (
        <div className="space-y-3 p-4">
          <Skeleton className="h-5 w-full" />
          <Skeleton className="h-5 w-full" />
        </div>
      ) : total === 0 ? (
        <p className="p-4 text-sm text-muted-foreground">피드백이 없습니다</p>
      ) : (
        <ul className="w-full space-y-4 p-4">
          {categories.map(({ key, count, name }) => (
            <li key={key} className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <span>{name}</span>
                <span className="tabular-nums text-muted-foreground">{count.toLocaleString("ko-KR")}건</span>
              </div>
              <div aria-hidden="true" className="h-1.5 overflow-hidden rounded-sm bg-muted">
                <div className="h-full rounded-sm bg-primary" style={{ width: `${(100 * count) / total}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ─────────────────────────────────────────────
// 최근 부정 피드백 테이블
// ─────────────────────────────────────────────
function FeedbackTable({
  polarity,
  onPolarityChange,
  items,
  loading,
  errorNotice,
  onSelectSession,
}: {
  polarity: "positive" | "negative";
  onPolarityChange: (p: "positive" | "negative") => void;
  items?: NegativeFeedbackItem[];
  loading: boolean;
  errorNotice?: ReactNode;
  onSelectSession: (sessionId: string) => void;
}) {
  const polarityLabel = polarity === "positive" ? "긍정" : "부정";
  return (
    <section aria-labelledby="feedback-list-heading" className="min-w-0 overflow-hidden rounded-lg border bg-card">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <div className="flex flex-wrap items-baseline gap-2">
          <h2 id="feedback-list-heading" className="text-base font-semibold">
            최근 {polarityLabel} 피드백
          </h2>
          {items && <span className="text-xs text-muted-foreground">{items.length}건 표시</span>}
        </div>
        <fieldset aria-label="피드백 종류" className="inline-flex items-center gap-1 rounded-md border p-1">
          {(["negative", "positive"] as const).map((p) => (
            <Button
              key={p}
              type="button"
              size="sm"
              variant={polarity === p ? "secondary" : "ghost"}
              aria-pressed={polarity === p}
              onClick={() => onPolarityChange(p)}
            >
              {p === "positive" ? "긍정" : "부정"}
            </Button>
          ))}
        </fieldset>
      </header>
      {errorNotice && <div className="p-4">{errorNotice}</div>}
      {errorNotice && items === undefined ? null : loading ? (
        <div className="space-y-3 p-4">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      ) : !items || items.length === 0 ? (
        <p className="p-8 text-center text-sm text-muted-foreground">{polarityLabel} 피드백이 없습니다</p>
      ) : (
        <section aria-label="피드백 목록" className="@container">
          <table className="w-full table-fixed text-sm @max-[42rem]:block">
            <thead className="bg-muted/60 text-left text-xs text-muted-foreground @max-[42rem]:sr-only">
              <tr>
                <th scope="col" className="w-[40%] px-4 py-2 font-medium">
                  질문 · 답변
                </th>
                <th scope="col" className="w-[28%] px-4 py-2 font-medium">
                  사용자 의견
                </th>
                <th scope="col" className="w-[16%] px-4 py-2 font-medium">
                  챗봇 · 참여자
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  등록 시각
                </th>
              </tr>
            </thead>
            <tbody className="divide-y @max-[42rem]:block">
              {items.map((item) => (
                <tr
                  key={item.id}
                  className="align-top @max-[42rem]:grid @max-[42rem]:grid-cols-[minmax(0,1fr)_auto] @max-[42rem]:gap-x-3 @max-[42rem]:gap-y-2 @max-[42rem]:p-4 @max-[42rem]:[&>td]:p-0"
                >
                  <td className="px-4 py-3 @max-[42rem]:col-span-2">
                    <button
                      type="button"
                      className="block w-full break-words rounded-sm text-left font-semibold leading-snug hover:underline focus-visible:outline-2 focus-visible:outline-ring @max-[42rem]:min-h-11"
                      aria-label={`${item.question} 대화 보기`}
                      onClick={() => onSelectSession(item.session_id)}
                    >
                      {item.question}
                    </button>
                    <p
                      className="mt-1 line-clamp-2 break-words text-xs leading-relaxed text-muted-foreground"
                      title={item.answer_snippet}
                    >
                      {item.answer_snippet}
                    </p>
                  </td>
                  <td className="space-y-1 px-4 py-3 @max-[42rem]:col-span-2">
                    <Badge variant="secondary">
                      {FEEDBACK_LABELS[normalizeFeedbackType(item.feedback_type)] ?? item.feedback_type}
                    </Badge>
                    {item.comment && <p className="break-words text-sm leading-relaxed">{item.comment}</p>}
                  </td>
                  <td className="px-4 py-3 text-xs leading-relaxed text-muted-foreground">
                    <span className="block break-words">{item.chatbot_name ?? "챗봇 미지정"}</span>
                    {item.participant_name && (
                      <span className="block break-words">
                        {item.participant_name}
                        {item.participant_category && ` · ${item.participant_category}`}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs tabular-nums leading-relaxed text-muted-foreground @max-[42rem]:text-right">
                    <time dateTime={item.created_at}>{formatDate(item.created_at)}</time>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </section>
  );
}

// ─────────────────────────────────────────────
// 기간 선택 (차트 + 테이블 공용). value 0 = 전체 기간(날짜 필터 없음)
// ─────────────────────────────────────────────
const DAYS_OPTIONS: { value: number; label: string }[] = [
  { value: 0, label: "전체" },
  { value: 7, label: "최근 7일" },
  { value: 30, label: "최근 30일" },
  { value: 90, label: "최근 90일" },
];

// ─────────────────────────────────────────────
// 메인 페이지
// ─────────────────────────────────────────────
export default function FeedbackPage() {
  const [days, setDays] = useState<number>(0); // 0 = 전체 (기본)

  const {
    data: summary,
    isLoading: summaryLoading,
    isError: summaryError,
    isFetching: summaryFetching,
    refetch: refetchSummary,
  } = useQuery({
    queryKey: ["feedback-summary", days],
    queryFn: () => analyticsAPI.getFeedbackSummary(days),
  });

  const [polarity, setPolarity] = useState<"positive" | "negative">("negative");

  const {
    data: feedbackList,
    isLoading: feedbackLoading,
    isError: feedbackError,
    isFetching: feedbackFetching,
    refetch: refetchFeedback,
  } = useQuery({
    queryKey: ["feedback-list", polarity, days],
    queryFn: () => analyticsAPI.getFeedbackList(polarity, 20, 0, days),
  });

  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);

  return (
    <div className="space-y-6 page-wide">
      <AdminPageHeader
        title="피드백"
        actions={
          <div className="flex items-center gap-2">
            <a
              href="#feedback-distribution"
              className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded px-1.5 text-sm underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring xl:hidden"
            >
              유형 분포 <ArrowDown className="size-3.5" aria-hidden="true" />
            </a>
            <label htmlFor="feedback-days" className="shrink-0 text-sm text-muted-foreground">
              기간
            </label>
            <NativeSelect
              id="feedback-days"
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
              className="min-w-28"
            >
              {DAYS_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </NativeSelect>
          </div>
        }
      />

      <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_16rem]">
        {/* 피드백 목록 (긍정/부정 토글) */}
        <FeedbackTable
          polarity={polarity}
          onPolarityChange={setPolarity}
          items={feedbackList}
          loading={feedbackLoading}
          errorNotice={
            feedbackError ? (
              <QueryErrorNotice
                message="피드백 목록을 불러오지 못했습니다."
                hasPreviousData={feedbackList !== undefined}
                isRetrying={feedbackFetching}
                onRetry={() => void refetchFeedback()}
              />
            ) : undefined
          }
          onSelectSession={setSelectedSessionId}
        />

        <div
          id="feedback-distribution"
          tabIndex={-1}
          className="min-w-0 scroll-mt-16 space-y-3 focus-visible:outline-2 focus-visible:outline-ring"
        >
          {/* 피드백 유형 분포 */}
          {summaryError && (
            <QueryErrorNotice
              message="피드백 유형 분포를 불러오지 못했습니다."
              hasPreviousData={summary !== undefined}
              isRetrying={summaryFetching}
              onRetry={() => void refetchSummary()}
            />
          )}
          {!(summaryError && summary === undefined) && (
            <FeedbackDistribution data={summary?.distribution} loading={summaryLoading} />
          )}
        </div>
      </div>
      {/* 세션 상세 모달 */}
      <SessionDetailModal
        open={selectedSessionId !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedSessionId(null);
        }}
        sessionId={selectedSessionId}
      />
    </div>
  );
}
