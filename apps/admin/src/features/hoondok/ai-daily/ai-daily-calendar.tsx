"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { QueryErrorNotice } from "@/components/query-error-notice";
import { Button } from "@/components/ui/button";
import { todayStatsKey } from "@/features/hoondok/stats-api";
import { cn } from "@/lib/utils";
import { AiDailySchedulePanel } from "./ai-daily-schedule-panel";
import { type AiDailyScheduleDay, addDays, aiDailyAPI, serverErrorText } from "./api";
import { listQuery } from "./queries";

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];
const FILL_DAYS = 14;

/** `YYYY-MM` 달의 첫날·마지막 날. */
function monthRange(month: string): [string, string] {
  const first = `${month}-01`;
  const end = new Date(`${first}T00:00:00Z`);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  return [first, end.toISOString().slice(0, 10)];
}

function shiftMonth(month: string, delta: number): string {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + delta);
  return date.toISOString().slice(0, 7);
}

const toMap = (rows: AiDailyScheduleDay[] | undefined) => new Map((rows ?? []).map((row) => [row.day, row.content]));
const topicMap = (rows: AiDailyScheduleDay[] | undefined) =>
  new Map((rows ?? []).map((row) => [row.day, row.topic ?? null]));

/** 같은 글끼리 날짜를 묶는다 — 글마다 PUT 한 번. */
export function groupByContent(rows: AiDailyScheduleDay[]): [string, string[]][] {
  const groups = new Map<string, string[]>();
  for (const row of rows) groups.set(row.content.id, [...(groups.get(row.content.id) ?? []), row.day]);
  return Array.from(groups);
}

export function AiDailyCalendar({ today, initialDate }: { today: string; initialDate?: string }) {
  const queryClient = useQueryClient();
  const [month, setMonth] = useState((initialDate ?? today).slice(0, 7));
  const [multi, setMulti] = useState(false);
  const [reviewMulti, setReviewMulti] = useState(false);
  const [selected, setSelected] = useState<string[]>(initialDate ? [initialDate] : []);
  const [suggestions, setSuggestions] = useState<AiDailyScheduleDay[] | null>(null);
  const panel = useRef<HTMLElement>(null);
  const [start, end] = monthRange(month);
  const weekEnd = addDays(today, 6);

  const monthQuery = useQuery({
    queryKey: ["ai-daily", "schedule", start, end],
    queryFn: () => aiDailyAPI.schedule(start, end),
  });
  const weekQuery = useQuery({
    queryKey: ["ai-daily", "schedule", today, weekEnd],
    queryFn: () => aiDailyAPI.schedule(today, weekEnd),
  });
  // 오늘 확인 대화상자는 다른 달을 보고 있어도 오늘 칸을 알아야 한다
  const scheduled = new Map([...toMap(weekQuery.data), ...toMap(monthQuery.data)]);
  const topics = new Map([...topicMap(weekQuery.data), ...topicMap(monthQuery.data)]);
  const weekSchedule = toMap(weekQuery.data);
  const emptyDates = weekQuery.isSuccess
    ? Array.from({ length: 7 }, (_, index) => addDays(today, index)).filter((day) => !weekSchedule.has(day))
    : [];
  const failedScopes = [monthQuery.isError && "월간 편성표", weekQuery.isError && "앞으로 7일 편성 현황"].filter(
    Boolean,
  );

  const suggest = useMutation({
    mutationFn: () => aiDailyAPI.fillSuggestions(FILL_DAYS),
    onSuccess: setSuggestions,
  });
  const fill = useMutation({
    mutationFn: async (rows: AiDailyScheduleDay[]) => {
      for (const [contentId, days] of groupByContent(rows)) await aiDailyAPI.setSchedule(days, contentId);
    },
    onSuccess: () => toast.success("빈 날을 채웠어요"),
    onSettled: () => {
      setSuggestions(null);
      void queryClient.invalidateQueries({ queryKey: ["ai-daily", "schedule"] });
      void queryClient.invalidateQueries({ queryKey: listQuery.queryKey });
      void queryClient.invalidateQueries({ queryKey: todayStatsKey });
    },
  });

  function pick(day: string) {
    if (!multi) {
      setSelected([day]);
      if (window.matchMedia?.("(max-width: 79.99rem)").matches) {
        requestAnimationFrame(() => panel.current?.focus());
      }
      return;
    }
    if (day < today) return;
    setReviewMulti(false);
    setSelected((prev) => (prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort()));
  }

  function openMonth(next: string) {
    if (month === next) return;
    setMonth(next);
    if (!multi) setSelected([]);
  }

  const lead = new Date(`${start}T00:00:00Z`).getUTCDay();
  const count = Number(end.slice(8, 10));
  const days = Array.from({ length: count }, (_, i) => addDays(start, i));

  return (
    <div className="min-w-0 space-y-4 rounded-lg border bg-card p-2 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex items-center gap-1">
          <h2 className="mr-1 text-base font-semibold tabular-nums">
            {Number(month.slice(0, 4))}년 {Number(month.slice(5, 7))}월
          </h2>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="이전 달"
            disabled={month === "0001-01"}
            onClick={() => openMonth(shiftMonth(month, -1))}
          >
            <ChevronLeft aria-hidden />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="다음 달"
            disabled={month === "9999-12"}
            onClick={() => openMonth(shiftMonth(month, 1))}
          >
            <ChevronRight aria-hidden />
          </Button>
          <Button variant="ghost" size="sm" onClick={() => openMonth(today.slice(0, 7))}>
            이번 달
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant={multi ? "default" : "outline"}
            size="sm"
            aria-pressed={multi}
            onClick={() => {
              setMulti(!multi);
              setReviewMulti(false);
              setSelected([]);
            }}
          >
            여러 날 고르기
          </Button>
          <Button size="sm" disabled={suggest.isPending || fill.isPending} onClick={() => suggest.mutate()}>
            빈 날 채우기
          </Button>
        </div>
      </div>
      {emptyDates.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-warning-border bg-warning-soft px-3 py-1 text-sm text-warning">
          <p className="font-medium">앞으로 7일 중 빈 날 {emptyDates.length}일</p>
          {/* biome-ignore lint/a11y/useSemanticElements: fieldset 은 기본 테두리·여백·min-width 가 생겨 배치가 바뀌므로 div 에 묶음 역할과 이름만 준다 */}
          <div role="group" aria-label="빈 날짜 선택" className="flex flex-wrap gap-1">
            {emptyDates.map((day) => (
              <Button
                key={day}
                variant="ghost"
                size="sm"
                className="min-h-8 px-2 text-warning underline underline-offset-4 hover:bg-warning/10 hover:text-warning"
                aria-label={`${day} 빈 날짜 선택`}
                aria-pressed={selected.includes(day)}
                onClick={() => {
                  setMonth(day.slice(0, 7));
                  pick(day);
                }}
              >
                {Number(day.slice(5, 7))}/{Number(day.slice(8))} ({WEEKDAYS[new Date(`${day}T00:00:00Z`).getUTCDay()]})
              </Button>
            ))}
          </div>
        </div>
      )}
      {failedScopes.length > 0 && (
        <QueryErrorNotice
          message={`${failedScopes.join(" 및 ")} 조회 실패 · ${serverErrorText(monthQuery.error ?? weekQuery.error, "편성 정보를 불러오지 못했어요")}`}
          hasPreviousData={Boolean((monthQuery.isError && monthQuery.data) || (weekQuery.isError && weekQuery.data))}
          isRetrying={monthQuery.isFetching || weekQuery.isFetching}
          onRetry={() => {
            if (monthQuery.isError) void monthQuery.refetch();
            if (weekQuery.isError) void weekQuery.refetch();
          }}
        />
      )}

      {suggest.isError && (
        <p role="alert" className="text-sm text-destructive">
          {serverErrorText(suggest.error, "채울 글을 고르지 못했어요")}
        </p>
      )}
      {fill.isError && (
        <p role="alert" className="text-sm text-destructive">
          {serverErrorText(fill.error, "빈 날을 다 채우지 못했어요. 달력에서 채워진 날을 확인해 주세요")}
        </p>
      )}
      {suggestions && (
        <section aria-label="빈 날 채우기 미리 보기" className="space-y-3 rounded-xl border bg-card p-4">
          {suggestions.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              앞으로 {FILL_DAYS}일 안에 빈 날이 없거나 편성할 수 있는 글이 없어요.
            </p>
          ) : (
            <ul className="space-y-1 text-sm">
              {suggestions.map((row) => (
                <li key={row.day} className="flex gap-3">
                  <span className="w-24 shrink-0 tabular-nums text-muted-foreground">{row.day}</span>
                  <span>
                    {row.content.title ?? "(제목 없음)"} · {row.content.location_label}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <div className="flex gap-2">
            {suggestions.length > 0 && (
              <Button size="sm" disabled={fill.isPending} onClick={() => fill.mutate(suggestions)}>
                {fill.isPending ? "저장하는 중…" : "저장"}
              </Button>
            )}
            <Button variant="outline" size="sm" disabled={fill.isPending} onClick={() => setSuggestions(null)}>
              취소
            </Button>
          </div>
        </section>
      )}

      {multi && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-y px-1 py-1.5 xl:hidden">
          <span aria-live="polite" className="text-sm font-semibold">
            {selected.length}일 선택
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={!selected.length}
            aria-controls="calendar-day-editor"
            aria-expanded={reviewMulti}
            onClick={() => {
              setReviewMulti(!reviewMulti);
              if (!reviewMulti) requestAnimationFrame(() => panel.current?.focus());
            }}
          >
            {reviewMulti ? "날짜 선택으로" : "선택한 날짜 편성"}
          </Button>
        </div>
      )}
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_16rem]">
        <aside
          id="calendar-day-editor"
          ref={panel}
          tabIndex={-1}
          aria-label="선택한 날짜 편성"
          className={cn(
            "min-w-0 scroll-mt-20 rounded-md border bg-background p-4 focus-visible:outline-2 focus-visible:outline-ring xl:col-start-2 xl:row-start-1",
            (selected.length === 0 || (multi && !reviewMulti)) && "max-xl:hidden",
          )}
        >
          {monthQuery.isSuccess && (!selected.includes(today) || month === today.slice(0, 7) || weekQuery.isSuccess) ? (
            <AiDailySchedulePanel
              key={multi ? "multi" : selected[0]}
              today={today}
              days={selected}
              multi={multi}
              scheduled={scheduled}
              topics={topics}
            />
          ) : (
            <p role="status" className="text-sm text-muted-foreground">
              {monthQuery.isError || weekQuery.isError
                ? "편성표를 확인한 뒤 편집할 수 있어요."
                : "편성표를 불러오는 중…"}
            </p>
          )}
        </aside>
        <div className="grid min-w-0 grid-cols-7 overflow-hidden rounded-md border bg-card text-xs xl:col-start-1 xl:row-start-1">
          {WEEKDAYS.map((w) => (
            <div key={w} className="bg-muted/60 py-2 text-center font-medium text-muted-foreground">
              {w}
            </div>
          ))}
          {days.map((day) => {
            const content = scheduled.get(day);
            const label = `${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일 ${monthQuery.data ? (content ? (content.title ?? "제목 없음") : "빈 날") : "조회 전"}`;
            return (
              <button
                key={day}
                type="button"
                aria-label={label}
                title={label}
                aria-pressed={selected.includes(day)}
                aria-current={day === today ? "date" : undefined}
                disabled={!monthQuery.isSuccess || (multi && day < today)}
                onClick={() => pick(day)}
                // 1일을 그 요일 칸부터 시작한다
                style={day === start ? { gridColumnStart: lead + 1 } : undefined}
                className={cn(
                  "relative flex min-h-14 min-w-0 flex-col items-start gap-0.5 border-t border-r px-1 py-1.5 text-left sm:px-1.5 hover:bg-muted focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-40 sm:min-h-20",
                  day < today && "text-muted-foreground",
                  day === today && "bg-primary/5",
                  selected.includes(day) && "bg-primary/10 ring-2 ring-inset ring-ring",
                )}
              >
                <span
                  className={cn(
                    "inline-flex size-5 items-center justify-center rounded-full font-medium tabular-nums",
                    day === today && "bg-primary text-primary-foreground",
                  )}
                >
                  {Number(day.slice(8, 10))}
                </span>
                {content && (
                  <>
                    <span className="line-clamp-2 max-w-full break-all leading-tight text-primary sm:break-normal">
                      {content.title ?? "(제목 없음)"}
                    </span>
                    <span className="hidden text-xs text-muted-foreground sm:line-clamp-1">
                      {content.location_label}
                    </span>
                  </>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
