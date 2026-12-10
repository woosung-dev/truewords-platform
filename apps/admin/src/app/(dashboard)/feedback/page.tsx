"use client";

import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { QueryErrorNotice } from "@/components/query-error-notice";
import { Badge } from "@/components/ui/badge";
import { NativeSelect } from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import { analyticsAPI } from "@/features/analytics/api";
import SessionDetailModal from "@/features/analytics/components/session-detail-modal";
import type { NegativeFeedbackItem } from "@/features/analytics/types";

const FEEDBACK_COLORS: Record<string, string> = {
  // 긍정
  helpful: "var(--chart-3)", // 초록 — 도움됨
  accurate: "var(--tw-cat-blue)", // 정확
  well_cited: "var(--chart-4)", // 청록 — 출처 명확
  easy_to_understand: "var(--tw-cat-indigo)", // 이해 쉬움
  comforting: "var(--tw-cat-violet)", // 은혜/위로
  // 부정
  inaccurate: "var(--chart-5)", // 빨강 — 가장 심각한 부정
  missing_citation: "var(--chart-2)", // brass — 출처 부족
  irrelevant: "var(--tw-cat-slate)", // 중립적 부정
  other: "var(--tw-cat-rose)", // 부정 기타
};
const FEEDBACK_FALLBACK_COLOR = "var(--tw-cat-slate)";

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

// ─────────────────────────────────────────────
// 피드백 Badge 변형 매핑
// ─────────────────────────────────────────────
type BadgeVariant = "default" | "secondary" | "destructive" | "outline";

function getBadgeVariant(feedbackType: string): BadgeVariant {
  switch (normalizeFeedbackType(feedbackType)) {
    case "helpful":
    case "accurate":
    case "well_cited":
    case "easy_to_understand":
    case "comforting":
      return "default";
    case "inaccurate":
      return "destructive";
    case "missing_citation":
      return "outline";
    case "irrelevant":
      return "secondary";
    default:
      return "secondary";
  }
}

// ─────────────────────────────────────────────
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
        color: FEEDBACK_COLORS[key] ?? FEEDBACK_FALLBACK_COLOR,
      };
    })
    .sort((a, b) => b.count - a.count);

  return (
    <section aria-labelledby="distribution-heading" className="space-y-3 border-y py-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="distribution-heading" className="text-sm font-semibold">
          피드백 유형 분포
        </h2>
        {!loading && total > 0 && (
          <p className="text-sm font-medium tabular-nums">총 {total.toLocaleString("ko-KR")}건</p>
        )}
      </div>
      {loading ? (
        <Skeleton className="h-6 w-full" />
      ) : total === 0 ? (
        <p className="text-sm text-muted-foreground">피드백이 없습니다</p>
      ) : (
        <>
          <div aria-hidden="true" className="flex h-2 overflow-hidden rounded-sm">
            {categories.map((item) => (
              <span key={item.key} style={{ flexGrow: item.count, backgroundColor: item.color }} />
            ))}
          </div>
          <ul className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
            {categories.map((item) => (
              <li key={item.key} className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="size-2 rounded-sm" style={{ backgroundColor: item.color }} />
                {item.name}{" "}
                <span className="font-medium tabular-nums text-foreground">{item.count.toLocaleString("ko-KR")}건</span>
              </li>
            ))}
          </ul>
        </>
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
    <section aria-labelledby="feedback-list-heading" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="feedback-list-heading" className="font-semibold">
          최근 {polarityLabel} 피드백
        </h2>
        <fieldset aria-label="피드백 종류" className="flex items-center gap-1 text-sm">
          {(["negative", "positive"] as const).map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={polarity === p}
              onClick={() => onPolarityChange(p)}
              className={`inline-flex min-h-11 min-w-14 items-center justify-center rounded-md px-3 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring ${
                polarity === p ? "bg-secondary text-primary" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {p === "positive" ? "긍정" : "부정"}
            </button>
          ))}
        </fieldset>
      </div>
      {errorNotice}
      {errorNotice && items === undefined ? null : loading ? (
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      ) : !items || items.length === 0 ? (
        <p className="text-sm text-muted-foreground py-4 text-center">{polarityLabel} 피드백이 없습니다</p>
      ) : (
        <div
          role="region"
          aria-label="피드백 목록"
          tabIndex={0}
          className="@container overflow-x-auto border-y focus-visible:outline-2 focus-visible:outline-ring"
        >
          <table className="w-full text-sm @max-[52rem]:block">
            <thead className="@max-[52rem]:sr-only">
              <tr className="bg-admin-muted/50 border-b">
                <th className="py-2 px-3 text-left text-xs font-medium text-muted-foreground whitespace-nowrap">
                  시간
                </th>
                <th className="py-2 px-3 text-left text-xs font-medium text-muted-foreground whitespace-nowrap">봇</th>
                <th className="py-2 px-3 text-left text-xs font-medium text-muted-foreground whitespace-nowrap">
                  참여자
                </th>
                <th className="py-2 px-3 text-left text-xs font-medium text-muted-foreground">질문</th>
                <th className="py-2 px-3 text-left text-xs font-medium text-muted-foreground">답변</th>
                <th className="py-2 px-3 text-left text-xs font-medium text-muted-foreground whitespace-nowrap">
                  유형
                </th>
                <th className="py-2 px-3 text-left text-xs font-medium text-muted-foreground">코멘트</th>
              </tr>
            </thead>
            <tbody className="@max-[52rem]:block">
              {items.map((item, i) => (
                <tr
                  key={item.id}
                  className={`hover:bg-admin-muted/30 transition-colors @max-[52rem]:flex @max-[52rem]:flex-wrap @max-[52rem]:items-center @max-[52rem]:gap-x-3 @max-[52rem]:gap-y-1 @max-[52rem]:p-4 @max-[52rem]:[&>td]:p-0 ${i !== 0 ? "border-t" : ""}`}
                >
                  <td className="py-2 px-3 text-xs text-muted-foreground whitespace-nowrap @max-[52rem]:order-2">
                    {formatDate(item.created_at)}
                  </td>
                  <td className="py-2 px-3 text-xs @max-[52rem]:order-4">
                    <span className="hidden text-muted-foreground @max-[52rem]:inline">봇 · </span>
                    {item.chatbot_name ?? "-"}
                  </td>
                  <td className="py-2 px-3 @max-[52rem]:order-5">
                    <span className="hidden text-xs text-muted-foreground @max-[52rem]:inline">참여자 · </span>
                    {item.participant_name ? (
                      <span className="text-xs">
                        {item.participant_name}
                        {item.participant_category ? ` · ${item.participant_category}` : ""}
                      </span>
                    ) : (
                      <span className="text-xs text-muted-foreground">-</span>
                    )}
                  </td>
                  <td className="py-2 px-3 @max-[52rem]:order-3 @max-[52rem]:w-full">
                    <button
                      type="button"
                      className="block min-h-11 w-44 truncate text-left text-sm font-medium text-primary underline decoration-primary/30 underline-offset-4 @max-[52rem]:w-full @max-[52rem]:whitespace-normal @max-[52rem]:text-sm @max-[52rem]:font-semibold hover:decoration-primary focus-visible:outline-2 focus-visible:outline-ring"
                      title={item.question}
                      aria-label={`${item.question} 대화 보기`}
                      onClick={() => onSelectSession(item.session_id)}
                    >
                      {item.question}
                    </button>
                  </td>
                  <td className="py-2 px-3 @max-[52rem]:order-6 @max-[52rem]:w-full">
                    <span
                      className="block truncate max-w-[200px] text-xs text-muted-foreground @max-[52rem]:max-w-none @max-[52rem]:whitespace-normal"
                      title={item.answer_snippet}
                    >
                      <span className="hidden font-medium @max-[52rem]:inline">답변 · </span>
                      {item.answer_snippet}
                    </span>
                  </td>
                  <td className="py-2 px-3 whitespace-nowrap @max-[52rem]:order-1">
                    <Badge variant={getBadgeVariant(item.feedback_type)}>
                      {FEEDBACK_LABELS[normalizeFeedbackType(item.feedback_type)] ?? item.feedback_type}
                    </Badge>
                  </td>
                  <td className="py-2 px-3 @max-[52rem]:order-7 @max-[52rem]:w-full">
                    <span
                      className="block truncate max-w-[200px] text-xs text-muted-foreground @max-[52rem]:max-w-none @max-[52rem]:whitespace-normal"
                      title={item.comment ?? ""}
                    >
                      <span className="hidden font-medium @max-[52rem]:inline">코멘트 · </span>
                      {item.comment ?? "-"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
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
      {/* 헤더 + 기간 선택 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title">피드백</h1>
        <div className="flex items-center gap-2">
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
      </div>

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
