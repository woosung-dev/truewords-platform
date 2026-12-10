"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Bell, Bookmark, BookOpenCheck, MessageCircleQuestionMark, Sparkles, Timer } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { QueryErrorNotice } from "@/components/query-error-notice";
import { StatCard } from "@/components/stat-card";
import { StatusBadge, type StatusTone } from "@/components/status-badge";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { type HoondokTodayStats, statsAPI, todayStatsKey } from "@/features/hoondok/stats-api";

type Checks = HoondokTodayStats["checks"];
type WeekDay = HoondokTodayStats["week"][number];
type Queue = HoondokTodayStats["queue"];

const AI_DAILY_CHECK: Record<Checks["ai_daily"]["status"], { label: string; tone: StatusTone }> = {
  published: { label: "편성됨", tone: "success" },
  missing: { label: "오늘 글 없음", tone: "danger" },
  no_right: { label: "권리 없음·숨김", tone: "danger" },
};

const CARD_CHECK: Record<Checks["card"]["status"], { label: string; tone: StatusTone }> = {
  pinned: { label: "고정 카드", tone: "success" },
  rotation: { label: "순환 카드", tone: "info" },
  none: { label: "활성 카드 없음", tone: "danger" },
};

// 처리 대기 — 사용자에게 바로 보이는 문제부터 놓는다. 링크 화면에는 필터 쿼리가 없어 목록으로만 보낸다.
const QUEUE_ITEMS: { key: keyof Queue; label: string; href: string; urgent?: boolean }[] = [
  { key: "ai_daily_failed", label: "AI 훈독 생성 실패", href: "/hoondok/ai-daily", urgent: true },
  { key: "ingest_failed", label: "문서 적재 실패", href: "/data-sources", urgent: true },
  { key: "ai_daily_empty_days", label: "AI 훈독 7일 중 편성 빈 날", href: "/hoondok/ai-daily" },
  { key: "questions_pending", label: "추천 질문 검수 대기", href: "/hoondok/questions" },
  { key: "summaries_in_review", label: "말씀 AI 요약 작성·검수 중", href: "/hoondok/summaries" },
  { key: "rights_pending", label: "훈독 권리 확인 대기", href: "/hoondok/rights" },
];

const WEEKDAY = ["일", "월", "화", "수", "목", "금", "토"];

/** "2026-12-03" → "12/3 (목)". 날짜 문자열을 그대로 읽어 브라우저 시간대에 흔들리지 않는다. */
function dayLabel(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const weekday = WEEKDAY[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${m}/${d} (${weekday})`;
}

function delta(today: number, yesterday: number): string {
  const diff = today - yesterday;
  if (diff === 0) return "어제와 같음";
  return `어제보다 ${diff > 0 ? "+" : ""}${diff.toLocaleString()}`;
}

export default function DashboardPage() {
  const { data, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: todayStatsKey,
    queryFn: statsAPI.today,
    staleTime: 60000,
  });

  return (
    <div className="space-y-8 page-wide">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">오늘 운영</h1>
        <p className="text-sm text-muted-foreground mt-1">
          {data ? `${dayLabel(data.date)} · ` : ""}오늘 훈독이 제대로 나가는지, 손볼 일이 있는지 확인합니다
        </p>
      </div>

      {isError && (
        <QueryErrorNotice
          message="오늘 운영 현황을 불러오지 못했습니다."
          hasPreviousData={data !== undefined}
          isRetrying={isFetching}
          onRetry={() => void refetch()}
        />
      )}

      {(data || !isError) && (
        <>
          <ChecksSection checks={data?.checks} loading={isLoading} />
          <WeekSection week={data?.week} loading={isLoading} />
          <QueueSection queue={data?.queue} loading={isLoading} />

          <section aria-labelledby="today-metrics">
            <SectionTitle id="today-metrics">오늘 훈독 지표</SectionTitle>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <MetricCard
                label="훈독 완료"
                icon={BookOpenCheck}
                loading={isLoading}
                value={data?.today.read_users.today}
                hint={data && delta(data.today.read_users.today, data.today.read_users.yesterday)}
              />
              <MetricCard
                label="진행 중 정성"
                icon={Timer}
                loading={isLoading}
                value={data?.today.jeongseong.total}
                hint={
                  data &&
                  Object.entries(data.today.jeongseong.by_duration)
                    .map(([days, n]) => `${days}일 ${n}`)
                    .join(" · ")
                }
              />
              <MetricCard
                label="AI 질문"
                icon={MessageCircleQuestionMark}
                loading={isLoading}
                value={data?.today.ai_questions.today}
                hint={data && delta(data.today.ai_questions.today, data.today.ai_questions.yesterday)}
              />
              <MetricCard
                label="알림 켠 사용자"
                icon={Bell}
                loading={isLoading}
                value={data?.checks.push.enabled_users}
              />
            </div>
          </section>
        </>
      )}
    </div>
  );
}

function SectionTitle({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <h2 id={id} className="text-sm font-semibold text-muted-foreground mb-3 uppercase tracking-wider">
      {children}
    </h2>
  );
}

function MetricCard(props: {
  label: string;
  icon: React.ComponentProps<typeof StatCard>["icon"];
  value: number | undefined;
  hint?: string;
  loading: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <StatCard label={props.label} value={props.value} icon={props.icon} loading={props.loading} />
      {props.hint && <p className="text-xs text-muted-foreground px-1">{props.hint}</p>}
    </div>
  );
}

function CheckCard({
  title,
  icon: Icon,
  badge,
  detail,
  href,
  action,
  loading,
}: {
  title: string;
  icon: typeof Sparkles;
  badge?: { label: string; tone: StatusTone };
  detail?: React.ReactNode;
  href?: string;
  action?: string;
  loading: boolean;
}) {
  return (
    <Card className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-sm font-medium">
          <Icon className="w-4 h-4 text-muted-foreground" aria-hidden />
          {title}
        </span>
        {loading ? (
          <Skeleton className="h-5 w-20" />
        ) : (
          badge && <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
        )}
      </div>
      <div className="text-sm text-muted-foreground min-h-10">
        {loading ? <Skeleton className="h-4 w-3/4" /> : detail}
      </div>
      {href && action && (
        <Link
          href={href}
          className="mt-auto inline-flex items-center gap-1 text-xs text-primary hover:underline max-md:min-h-11"
        >
          {action} <ArrowRight className="w-3 h-3" aria-hidden />
        </Link>
      )}
    </Card>
  );
}

function ChecksSection({ checks, loading }: { checks: Checks | undefined; loading: boolean }) {
  const ai = checks?.ai_daily;
  const card = checks?.card;
  const push = checks?.push;
  return (
    <section aria-labelledby="today-checks">
      <SectionTitle id="today-checks">오늘 송출 점검</SectionTitle>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <CheckCard
          title="AI 훈독"
          icon={Sparkles}
          loading={loading}
          badge={ai && AI_DAILY_CHECK[ai.status]}
          detail={
            ai?.title ? (
              <>
                <span className="text-foreground">{ai.title}</span>
                {ai.location_label && <span className="block text-xs mt-0.5">{ai.location_label}</span>}
              </>
            ) : ai?.status === "missing" ? (
              "오늘 날짜에 편성한 글이 없어 사용자 화면이 비어 있습니다."
            ) : null
          }
          href="/hoondok/ai-daily"
          action={ai?.status === "missing" ? "AI 훈독 편성하기" : "AI 훈독 콘텐츠"}
        />
        <CheckCard
          title="오늘의 책갈피"
          icon={Bookmark}
          loading={loading}
          badge={card && CARD_CHECK[card.status]}
          detail={card && `활성 카드 ${card.active_count.toLocaleString()}장`}
          href="/hoondok/cards"
          action="책갈피 관리"
        />
        <CheckCard
          title="훈독 알림"
          icon={Bell}
          loading={loading}
          badge={
            push &&
            (push.failing > 0 ? { label: `실패 ${push.failing}`, tone: "warning" } : { label: "정상", tone: "success" })
          }
          detail={push && `오늘 ${push.sent_today.toLocaleString()}개 기기에 보냄`}
        />
      </div>
    </section>
  );
}

const WEEK_AI_TONE: Record<WeekDay["ai_daily"], { label: string; tone: StatusTone }> = {
  ready: { label: "편성", tone: "success" },
  empty: { label: "비어 있음", tone: "danger" },
};

function WeekSection({ week, loading }: { week: WeekDay[] | undefined; loading: boolean }) {
  return (
    <section aria-labelledby="week-strip">
      <SectionTitle id="week-strip">앞으로 7일 콘텐츠</SectionTitle>
      <Card className="@container p-0">
        <ol className="grid divide-y @min-[52rem]:grid-cols-7 @min-[52rem]:divide-x @min-[52rem]:divide-y-0">
          {(week ?? Array.from({ length: 7 }, () => undefined)).map((day, i) => (
            <li
              key={day?.date ?? i}
              className="grid grid-cols-[minmax(0,0.9fr)_repeat(2,minmax(0,1fr))] items-center gap-2 px-3 py-1.5 @min-[52rem]:flex @min-[52rem]:flex-col @min-[52rem]:items-stretch @min-[52rem]:p-3"
            >
              {day ? (
                <>
                  <p className={`text-xs font-medium ${i === 0 ? "text-primary" : "text-muted-foreground"}`}>
                    {i === 0 ? "오늘 " : ""}
                    {dayLabel(day.date)}
                  </p>
                  <div className="flex items-center justify-between gap-1 text-xs">
                    <span>AI 훈독</span>
                    {day.ai_daily === "empty" ? (
                      <Link
                        className="inline-flex items-center justify-center max-md:min-h-11 max-md:min-w-11"
                        href="/hoondok/ai-daily"
                        aria-label={`${dayLabel(day.date)} AI 훈독 편성하기`}
                      >
                        <StatusBadge tone="danger">채우기</StatusBadge>
                      </Link>
                    ) : (
                      <StatusBadge tone={WEEK_AI_TONE[day.ai_daily].tone}>
                        {WEEK_AI_TONE[day.ai_daily].label}
                      </StatusBadge>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-1 text-xs">
                    <span>책갈피</span>
                    {day.card === "none" ? (
                      <Link
                        className="inline-flex items-center justify-center max-md:min-h-11 max-md:min-w-11"
                        href="/hoondok/cards"
                        aria-label={`${dayLabel(day.date)} 책갈피 채우기`}
                      >
                        <StatusBadge tone="danger">채우기</StatusBadge>
                      </Link>
                    ) : (
                      <StatusBadge tone={day.card === "pinned" ? "brass" : "neutral"}>
                        {day.card === "pinned" ? "고정" : "순환"}
                      </StatusBadge>
                    )}
                  </div>
                </>
              ) : (
                loading && <Skeleton className="col-span-full h-9 w-full @min-[52rem]:h-16" />
              )}
            </li>
          ))}
        </ol>
      </Card>
    </section>
  );
}

function QueueSection({ queue, loading }: { queue: Queue | undefined; loading: boolean }) {
  const [showZero, setShowZero] = useState(false);
  const items = QUEUE_ITEMS.map((item) => ({ ...item, count: queue?.[item.key] ?? 0 }));
  const pending = items.filter((item) => item.count > 0);
  const zero = items.filter((item) => item.count === 0);
  const visible = showZero ? items : pending;

  return (
    <section aria-labelledby="work-queue">
      <SectionTitle id="work-queue">처리 대기</SectionTitle>
      <Card className="p-0 overflow-hidden">
        {loading ? (
          <div className="p-5">
            <Skeleton className="h-5 w-1/2" />
          </div>
        ) : (
          <>
            {pending.length === 0 && !showZero && (
              <p className="px-5 py-4 text-sm text-muted-foreground">처리할 일이 없습니다.</p>
            )}
            {visible.map((item, i) => (
              <Link
                key={item.key}
                href={item.href}
                className={`flex items-center justify-between px-5 py-3.5 hover:bg-primary/5 transition-colors ${
                  i !== 0 ? "border-t" : ""
                }`}
              >
                <span className="text-sm">{item.label}</span>
                <StatusBadge tone={item.count === 0 ? "neutral" : item.urgent ? "danger" : "warning"}>
                  {item.count.toLocaleString()}건
                </StatusBadge>
              </Link>
            ))}
            {zero.length > 0 && (
              <button
                type="button"
                onClick={() => setShowZero((v) => !v)}
                className="w-full border-t px-5 py-2.5 text-xs text-muted-foreground hover:bg-primary/5 text-left"
              >
                {showZero ? "0건 항목 접기" : `0건 항목 ${zero.length}개 보기`}
              </button>
            )}
          </>
        )}
      </Card>
    </section>
  );
}
