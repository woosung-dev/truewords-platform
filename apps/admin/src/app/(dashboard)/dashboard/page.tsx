"use client";

import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  Bell,
  Bookmark,
  BookOpen,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  type LucideIcon,
  RefreshCw,
} from "lucide-react";
import Link from "next/link";
import { useId, useState } from "react";
import { Metric } from "@/components/metric-strip";
import { QueryErrorNotice } from "@/components/query-error-notice";
import { StatusBadge } from "@/components/status-badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { type HoondokTodayStats, statsAPI, todayStatsKey } from "@/features/hoondok/stats-api";

import styles from "./dashboard.module.css";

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
    refetchOnMount: "always",
  });

  return (
    <div className="page-wide grid min-w-0 gap-4 md:gap-6">
      <header className="flex items-center justify-between gap-3">
        <div>
          <h1 className="page-title">오늘 운영</h1>
          {data && (
            <time
              dateTime={data.date}
              className="mt-1.5 inline-flex items-center gap-1.5 text-sm text-muted-foreground"
            >
              <CalendarDays size={15} aria-hidden />
              {longDate.format(new Date(data.date))} · KST
            </time>
          )}
        </div>
        {data && (
          <Button type="button" variant="outline" disabled={isFetching} onClick={() => void refetch()}>
            <RefreshCw size={15} aria-hidden />
            {isFetching ? "새로고침 중" : "새로고침"}
          </Button>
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
          <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1.12fr)_minmax(0,1fr)]">
            <ChecksSection checks={data.checks} date={data.date} />
            <QueueSection queue={data.queue} />
          </div>
          <WeekSection week={data.week} />
          <section className="rounded-lg border bg-card" aria-label="오늘 훈독 지표">
            <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg bg-border sm:grid-cols-4 [&>div]:bg-card [&>div]:px-4 [&>div]:py-3">
              <Metric
                label="훈독 완료"
                value={`${data.today.read_users.today.toLocaleString()}명`}
                hint={delta(data.today.read_users.today, data.today.read_users.yesterday)}
              />
              <Metric
                label="진행 중 정성"
                value={`${data.today.jeongseong.total.toLocaleString()}건`}
                hint={Object.entries(data.today.jeongseong.by_duration)
                  .map(([days, n]) => `${days}일 ${n}`)
                  .join(" · ")}
              />
              <Metric
                label="AI 질문"
                value={`${data.today.ai_questions.today.toLocaleString()}건`}
                hint={delta(data.today.ai_questions.today, data.today.ai_questions.yesterday)}
              />
              <Metric label="알림 켠 사용자" value={`${data.checks.push.enabled_users.toLocaleString()}명`} />
            </dl>
          </section>
        </>
      ) : (
        !isError && (
          <div role="status" aria-busy="true" className="space-y-5">
            <span className="sr-only">오늘 운영 현황 불러오는 중</span>
            <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1.12fr)_minmax(0,1fr)]">
              <Skeleton className="h-56 w-full" />
              <Skeleton className="h-56 w-full" />
            </div>
            <Skeleton className="h-36 w-full" />
          </div>
        )
      )}
    </div>
  );
}

function ChecksSection({ checks, date }: { checks: Checks; date: string }) {
  const { ai_daily: ai, card, push } = checks;
  return (
    <section aria-labelledby="today-checks" className="min-w-0 rounded-lg border bg-card">
      <header className="flex min-h-12 items-center justify-between gap-2 border-b px-4 [&>h2]:text-lg [&>h2]:font-semibold [&>h2]:tracking-tight">
        <h2 id="today-checks">오늘 송출 점검</h2>
      </header>
      <ul className="divide-y px-3 sm:px-4">
        <CheckRow
          title="AI 훈독"
          icon={BookOpen}
          status={AI_STATUS[ai.status]}
          detail={
            <>
              {ai.title && <span>{ai.title}</span>}
              {ai.title && ai.location_label && " · "}
              {ai.location_label}
            </>
          }
          tone={ai.status === "published" ? "success" : ai.status === "no_right" ? "danger" : "warning"}
          href={`/hoondok/ai-daily?date=${date}`}
          action={ai.status === "missing" ? "AI 훈독 편성하기" : "AI 훈독 편성 관리"}
        />
        <CheckRow
          title="오늘의 말씀 카드"
          icon={Bookmark}
          status={CARD_STATUS[card.status]}
          detail={`활성 카드 ${card.active_count.toLocaleString()}장`}
          tone={card.status === "none" ? "warning" : "success"}
          href="/hoondok/cards"
          action="말씀 카드 관리"
        />
        <CheckRow
          title="훈독 알림"
          icon={Bell}
          status={push.failing > 0 ? `실패 ${push.failing}` : "정상"}
          detail={`오늘 ${push.sent_today.toLocaleString()}개 기기에 보냄`}
          tone={push.failing > 0 ? "danger" : "success"}
        />
      </ul>
    </section>
  );
}

function CheckRow({
  title,
  icon: Icon,
  status,
  detail,
  tone,
  href,
  action,
}: {
  title: string;
  icon: LucideIcon;
  status: string;
  detail: React.ReactNode;
  tone: "success" | "warning" | "danger";
  href?: string;
  action?: string;
}) {
  const id = useId();
  const StateIcon = tone === "success" ? Check : CircleAlert;
  return (
    <li className="flex min-h-16 items-center gap-2 py-2 sm:gap-3">
      <span className="hidden size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground sm:flex">
        <Icon size={17} strokeWidth={1.8} aria-hidden />
      </span>
      <div className="min-w-0 flex-1 text-sm [&>strong]:font-semibold">
        <strong>{title}</strong>
        <div className="text-xs leading-5 text-muted-foreground" id={`${id}-detail`}>
          {detail}
        </div>
      </div>
      <StatusBadge tone={tone} id={`${id}-status`}>
        <StateIcon size={13} aria-hidden />
        {status}
      </StatusBadge>
      {href && (
        <Link
          href={href}
          className={buttonVariants({ variant: "outline", size: "sm" })}
          aria-label={action}
          aria-describedby={`${id}-status ${id}-detail`}
        >
          {action === "AI 훈독 편성하기" ? "편성하기" : "관리"}
          <ChevronRight size={13} aria-hidden />
        </Link>
      )}
    </li>
  );
}

function QueueSection({ queue }: { queue: Queue }) {
  const [showZero, setShowZero] = useState(false);
  const pending = QUEUE_ITEMS.filter(({ key }) => queue[key] > 0);
  const zeroCount = QUEUE_ITEMS.length - pending.length;
  return (
    <section aria-labelledby="work-queue" className="min-w-0 rounded-lg border bg-card">
      <header className="flex min-h-12 items-center justify-between gap-2 border-b px-4 [&>h2]:text-lg [&>h2]:font-semibold [&>h2]:tracking-tight">
        <h2 id="work-queue">처리 대기</h2>
      </header>
      <div className="divide-y px-3 sm:px-4">
        {pending.length === 0 && !showZero && (
          <p className="py-4 text-sm text-muted-foreground">처리할 일이 없습니다.</p>
        )}
        {(showZero ? QUEUE_ITEMS : pending).map(({ key, label, href, urgent }) => (
          <Link
            key={key}
            href={href}
            className="flex min-h-12 items-center gap-2 text-sm hover:text-primary focus-visible:outline-2 focus-visible:outline-ring [&>strong]:ml-auto [&>strong]:shrink-0 [&>strong]:tabular-nums [&>strong[data-urgent=true]]:text-destructive [&>svg]:shrink-0 [&>svg]:text-muted-foreground"
          >
            <span>{label}</span>
            <strong data-urgent={Boolean(urgent && queue[key] > 0)}>
              {queue[key].toLocaleString()}
              {key === "ai_daily_empty_days" ? "일" : "건"}
            </strong>
            <ChevronRight size={15} aria-hidden />
          </Link>
        ))}
      </div>
      {zeroCount > 0 && (
        <button
          type="button"
          aria-expanded={showZero}
          onClick={() => setShowZero(!showZero)}
          className="inline-flex min-h-11 items-center gap-1.5 px-4 text-xs text-muted-foreground hover:text-primary focus-visible:outline-2 focus-visible:outline-ring"
        >
          {showZero ? "0건 항목 접기" : `0건 항목 ${zeroCount}개 보기`}
          <ChevronDown className={`size-3.5 ${showZero ? "rotate-180" : ""}`} aria-hidden />
        </button>
      )}
    </section>
  );
}

function WeekSection({ week }: { week: WeekDay[] }) {
  return (
    <section aria-labelledby="week-strip" className={`rounded-lg border bg-card ${styles.weekPanel}`}>
      <header className="flex min-h-12 items-center justify-between gap-2 border-b px-4 [&>h2]:text-lg [&>h2]:font-semibold [&>h2]:tracking-tight">
        <h2 id="week-strip">앞으로 7일 콘텐츠</h2>
        <Link
          href="/hoondok/ai-daily"
          className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring"
        >
          편성 달력
          <ArrowRight size={14} aria-hidden />
        </Link>
      </header>
      <table className={styles.weekTable}>
        <thead>
          <tr>
            {["날짜", "AI 훈독", "말씀 카드"].map((label) => (
              <th key={label} scope="col">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {week.map((day, i) => (
            <tr key={day.date} data-today={i === 0}>
              <th scope="row">
                {i === 0 && <span className="mr-1 text-xs font-semibold text-primary">오늘</span>}
                {dayLabel(day.date)}
              </th>
              <td>
                {day.ai_daily === "empty" ? (
                  <Link
                    href={`/hoondok/ai-daily?date=${day.date}`}
                    aria-label={`${dayLabel(day.date)} AI 훈독 편성하기`}
                    className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring md:min-h-8"
                  >
                    채우기
                    <ArrowRight className="size-3" aria-hidden />
                  </Link>
                ) : (
                  <span className="text-muted-foreground">편성</span>
                )}
              </td>
              <td>
                {day.card === "none" ? (
                  <Link
                    href="/hoondok/cards"
                    aria-label={`${dayLabel(day.date)} 말씀 카드 채우기`}
                    className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring md:min-h-8"
                  >
                    채우기
                    <ArrowRight className="size-3" aria-hidden />
                  </Link>
                ) : (
                  <span className="text-muted-foreground">{day.card === "pinned" ? "고정" : "순환"}</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
