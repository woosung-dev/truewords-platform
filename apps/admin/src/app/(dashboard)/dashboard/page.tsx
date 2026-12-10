"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowRight, CalendarDays, ChevronDown, ChevronRight, CircleAlert } from "lucide-react";
import Link from "next/link";
import { useId, useState } from "react";
import { Metric } from "@/components/metric-strip";
import { QueryErrorNotice } from "@/components/query-error-notice";
import { Skeleton } from "@/components/ui/skeleton";
import { type HoondokTodayStats, statsAPI, todayStatsKey } from "@/features/hoondok/stats-api";

type Checks = HoondokTodayStats["checks"];
type WeekDay = HoondokTodayStats["week"][number];
type Queue = HoondokTodayStats["queue"];

const AI_STATUS = { published: "편성됨", missing: "오늘 글 없음", no_right: "권리 없음·숨김" } satisfies Record<
  Checks["ai_daily"]["status"],
  string
>;
const CARD_STATUS = { pinned: "고정 카드", rotation: "순환 카드", none: "활성 카드 없음" } satisfies Record<
  Checks["card"]["status"],
  string
>;

// 사용자에게 먼저 보이는 문제부터 놓고, 해당 항목을 조치할 수 있는 목록으로 연결한다.
const QUEUE_ITEMS: { key: keyof Queue; label: string; href: string; urgent?: boolean }[] = [
  { key: "ai_daily_failed", label: "AI 훈독 생성 실패", href: "/hoondok/ai-daily", urgent: true },
  { key: "ingest_failed", label: "문서 적재 실패", href: "/data-sources", urgent: true },
  { key: "ai_daily_empty_days", label: "AI 훈독 7일 중 편성 빈 날", href: "/hoondok/ai-daily" },
  { key: "questions_pending", label: "추천 질문 검수 대기", href: "/hoondok/questions" },
  { key: "summaries_in_review", label: "말씀 AI 요약 작성·검수 중", href: "/hoondok/summaries" },
  { key: "rights_pending", label: "훈독 권리 확인 대기", href: "/hoondok/rights" },
];
const WEEKDAY = ["일", "월", "화", "수", "목", "금", "토"];
const longDate = new Intl.DateTimeFormat("ko-KR", {
  year: "numeric",
  month: "long",
  day: "numeric",
  weekday: "long",
  timeZone: "UTC",
});

function dayLabel(iso: string): string {
  const date = new Date(iso);
  return `${date.getUTCMonth() + 1}/${date.getUTCDate()} (${WEEKDAY[date.getUTCDay()]})`;
}

function delta(today: number, yesterday: number): string {
  const diff = today - yesterday;
  if (diff === 0) return "어제와 같음";
  return `어제보다 ${diff > 0 ? "+" : ""}${diff.toLocaleString()}`;
}

export default function DashboardPage() {
  const { data, isError, isFetching, refetch } = useQuery({
    queryKey: todayStatsKey,
    queryFn: statsAPI.today,
    staleTime: 60000,
  });

  return (
    <div className="page-wide space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 border-b border-foreground/25 pb-4">
        <h1 className="page-title">오늘 운영</h1>
        {data && (
          <time dateTime={data.date} className="inline-flex items-center gap-2 text-sm text-muted-foreground">
            <CalendarDays aria-hidden className="size-4" />
            {longDate.format(new Date(data.date))}
          </time>
        )}
      </header>

      {isError && (
        <QueryErrorNotice
          message="오늘 운영 현황을 불러오지 못했습니다."
          hasPreviousData={data !== undefined}
          isRetrying={isFetching}
          onRetry={() => void refetch()}
        />
      )}

      {data ? (
        <>
          <div className="grid items-start gap-7 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:gap-10">
            <ChecksSection checks={data.checks} />
            <QueueSection queue={data.queue} />
          </div>
          <WeekSection week={data.week} />
          <section aria-labelledby="today-metrics">
            <SectionTitle id="today-metrics">오늘 훈독 지표</SectionTitle>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-5 border-t py-4 sm:grid-cols-4">
              <Metric
                label="훈독 완료"
                value={data.today.read_users.today}
                hint={delta(data.today.read_users.today, data.today.read_users.yesterday)}
              />
              <Metric
                label="진행 중 정성"
                value={data.today.jeongseong.total}
                hint={Object.entries(data.today.jeongseong.by_duration)
                  .map(([days, n]) => `${days}일 ${n}`)
                  .join(" · ")}
              />
              <Metric
                label="AI 질문"
                value={data.today.ai_questions.today}
                hint={delta(data.today.ai_questions.today, data.today.ai_questions.yesterday)}
              />
              <Metric label="알림 켠 사용자" value={data.checks.push.enabled_users} />
            </dl>
          </section>
        </>
      ) : (
        !isError && (
          <div role="status" aria-busy="true" className="space-y-8">
            <span className="sr-only">오늘 운영 현황 불러오는 중</span>
            <div className="grid gap-6 lg:grid-cols-2">
              <Skeleton className="h-48 w-full" />
              <Skeleton className="h-48 w-full" />
            </div>
            <Skeleton className="h-32 w-full" />
          </div>
        )
      )}
    </div>
  );
}

function SectionTitle({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <h2 id={id} className="mb-3 text-lg font-semibold tracking-tight">
      {children}
    </h2>
  );
}

function ChecksSection({ checks }: { checks: Checks }) {
  const { ai_daily: ai, card, push } = checks;
  return (
    <section aria-labelledby="today-checks">
      <SectionTitle id="today-checks">오늘 송출 점검</SectionTitle>
      <ul className="divide-y border-y">
        <CheckRow
          title="AI 훈독"
          status={AI_STATUS[ai.status]}
          detail={
            <>
              {ai.title && <span>{ai.title}</span>}
              {ai.title && ai.location_label && " · "}
              {ai.location_label}
            </>
          }
          problem={ai.status !== "published"}
          href="/hoondok/ai-daily"
          action={ai.status === "missing" ? "AI 훈독 편성하기" : "AI 훈독 콘텐츠"}
        />
        <CheckRow
          title="오늘의 책갈피"
          status={CARD_STATUS[card.status]}
          detail={`활성 카드 ${card.active_count.toLocaleString()}장`}
          problem={card.status === "none"}
          href="/hoondok/cards"
          action="책갈피 관리"
        />
        <CheckRow
          title="훈독 알림"
          status={push.failing > 0 ? `실패 ${push.failing}` : "정상"}
          detail={`오늘 ${push.sent_today.toLocaleString()}개 기기에 보냄`}
          problem={push.failing > 0}
        />
      </ul>
    </section>
  );
}

function CheckRow({
  title,
  status,
  detail,
  problem,
  href,
  action,
}: {
  title: string;
  status: string;
  detail: React.ReactNode;
  problem: boolean;
  href?: string;
  action?: string;
}) {
  const rowId = useId();
  const content = (
    <>
      <div className="min-w-0">
        <span className="text-sm font-semibold">{title}</span>
        <div id={`${rowId}-detail`} className="text-xs leading-5 text-muted-foreground">
          {detail}
        </div>
      </div>
      <span
        id={`${rowId}-status`}
        className={`ml-auto inline-flex shrink-0 items-center gap-1.5 text-sm ${problem ? "font-semibold text-destructive" : "text-muted-foreground"}`}
      >
        {problem && <CircleAlert className="size-3.5" aria-hidden />}
        {status}
      </span>
      {href && <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
    </>
  );
  const classes = "flex min-h-14 items-center gap-2 py-2 pr-1";
  return (
    <li>
      {href ? (
        <Link
          href={href}
          aria-label={action}
          aria-describedby={`${rowId}-status ${rowId}-detail`}
          className={`${classes} rounded-sm hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring`}
        >
          {content}
        </Link>
      ) : (
        <div className={`${classes} pr-7`}>{content}</div>
      )}
    </li>
  );
}

function QueueSection({ queue }: { queue: Queue }) {
  const [showZero, setShowZero] = useState(false);
  const pending = QUEUE_ITEMS.filter(({ key }) => queue[key] > 0);
  const zeroCount = QUEUE_ITEMS.length - pending.length;
  return (
    <section aria-labelledby="work-queue">
      <SectionTitle id="work-queue">처리 대기</SectionTitle>
      <div className="border-y divide-y">
        {pending.length === 0 && !showZero && (
          <p className="py-4 text-sm text-muted-foreground">처리할 일이 없습니다.</p>
        )}
        {(showZero ? QUEUE_ITEMS : pending).map(({ key, label, href, urgent }) => (
          <Link
            key={key}
            href={href}
            className="group flex min-h-11 items-center gap-2 py-2 pr-1 text-sm hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
          >
            <span>{label}</span>
            <span
              className={`ml-auto shrink-0 font-semibold tabular-nums ${urgent && queue[key] > 0 ? "text-destructive" : "text-foreground"}`}
            >
              {queue[key].toLocaleString()}건
            </span>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground group-hover:text-primary" aria-hidden />
          </Link>
        ))}
      </div>
      {zeroCount > 0 && (
        <button
          type="button"
          aria-expanded={showZero}
          onClick={() => setShowZero(!showZero)}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-sm text-xs font-medium text-muted-foreground hover:text-primary focus-visible:outline-2 focus-visible:outline-ring"
        >
          {showZero ? "0건 항목 접기" : `0건 항목 ${zeroCount}개 보기`}
          <ChevronDown className={`size-3.5 ${showZero ? "rotate-180" : ""}`} aria-hidden />
        </button>
      )}
    </section>
  );
}

function WeekSection({ week }: { week: WeekDay[] }) {
  const linkStyle =
    "inline-flex min-h-11 items-center gap-1 rounded-sm font-medium text-primary underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring";
  return (
    <section aria-labelledby="week-strip" className="@container">
      <SectionTitle id="week-strip">앞으로 7일 콘텐츠</SectionTitle>
      <table className="w-full table-fixed border-y text-left text-sm tabular-nums @min-[52rem]:grid @min-[52rem]:grid-cols-[5rem_repeat(7,minmax(0,1fr))]">
        <thead className="bg-muted/60 text-xs text-muted-foreground">
          <tr className="@min-[52rem]:grid @min-[52rem]:grid-rows-[2.25rem_2.75rem_2.75rem] @min-[52rem]:items-center">
            {["날짜", "AI 훈독", "책갈피"].map((label) => (
              <th key={label} scope="col" className="px-3 py-2 font-medium">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y @min-[52rem]:contents @min-[52rem]:divide-y-0">
          {week.map((day, i) => (
            <tr
              key={day.date}
              className={`@min-[52rem]:border-l @min-[52rem]:grid @min-[52rem]:grid-rows-[2.25rem_2.75rem_2.75rem] @min-[52rem]:items-center ${i === 0 ? "bg-primary/5" : ""}`}
            >
              <th
                scope="row"
                className={`px-3 py-2 text-xs font-medium ${i === 0 ? "text-primary" : "text-foreground"}`}
              >
                {i === 0 && "오늘 "}
                {dayLabel(day.date)}
              </th>
              <td className="h-11 px-3 text-muted-foreground">
                {day.ai_daily === "empty" ? (
                  <Link
                    href="/hoondok/ai-daily"
                    aria-label={`${dayLabel(day.date)} AI 훈독 편성하기`}
                    className={linkStyle}
                  >
                    채우기
                    <ArrowRight className="size-3" aria-hidden />
                  </Link>
                ) : (
                  <span className="inline-flex min-h-11 items-center">편성</span>
                )}
              </td>
              <td className="h-11 px-3 text-muted-foreground">
                {day.card === "none" ? (
                  <Link href="/hoondok/cards" aria-label={`${dayLabel(day.date)} 책갈피 채우기`} className={linkStyle}>
                    채우기
                    <ArrowRight className="size-3" aria-hidden />
                  </Link>
                ) : (
                  <span className="inline-flex min-h-11 items-center">{day.card === "pinned" ? "고정" : "순환"}</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
