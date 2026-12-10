"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { AiDailySchedulePanel } from "./ai-daily-schedule-panel";
import { type AiDailyScheduleDay, addDays, aiDailyAPI, serverErrorText } from "./api";

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];
const FILL_DAYS = 14;

/** `YYYY-MM` 달의 첫날·마지막 날. */
function monthRange(month: string): [string, string] {
  const first = `${month}-01`;
  const next = addDays(`${month}-28`, 4).slice(0, 7);
  return [first, addDays(`${next}-01`, -1)];
}

function shiftMonth(month: string, delta: number): string {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + delta);
  return date.toISOString().slice(0, 7);
}

const toMap = (rows: AiDailyScheduleDay[] | undefined) => new Map((rows ?? []).map((row) => [row.day, row.content]));

/** 같은 글끼리 날짜를 묶는다 — 글마다 PUT 한 번. */
export function groupByContent(rows: AiDailyScheduleDay[]): [string, string[]][] {
  const groups = new Map<string, string[]>();
  for (const row of rows) groups.set(row.content.id, [...(groups.get(row.content.id) ?? []), row.day]);
  return Array.from(groups);
}

export function AiDailyCalendar({ today }: { today: string }) {
  const queryClient = useQueryClient();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [multi, setMulti] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [suggestions, setSuggestions] = useState<AiDailyScheduleDay[] | null>(null);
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
  const emptyThisWeek = weekQuery.isSuccess ? 7 - new Set(weekQuery.data.map((row) => row.day)).size : 0;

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
      void queryClient.invalidateQueries({ queryKey: ["ai-daily", "list"] });
    },
  });

  function pick(day: string) {
    if (!multi) return setSelected([day]);
    if (day < today) return;
    setSelected((prev) => (prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort()));
  }

  const lead = new Date(`${start}T00:00:00Z`).getUTCDay();
  const count = Number(end.slice(8, 10));
  const days = Array.from({ length: count }, (_, i) => addDays(start, i));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <div className="flex items-center gap-1">
          <h2 className="mr-1 text-base font-semibold tabular-nums">
            {Number(month.slice(0, 4))}년 {Number(month.slice(5, 7))}월
          </h2>
          <Button variant="ghost" size="icon-sm" aria-label="이전 달" onClick={() => setMonth(shiftMonth(month, -1))}>
            <ChevronLeft aria-hidden />
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label="다음 달" onClick={() => setMonth(shiftMonth(month, 1))}>
            <ChevronRight aria-hidden />
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setMonth(today.slice(0, 7))}>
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
      {emptyThisWeek > 0 && (
        <p role="alert" className="border-l-2 border-warning-border pl-3 text-sm font-medium text-foreground">
          앞으로 7일 중 빈 날 {emptyThisWeek}일
        </p>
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

      {monthQuery.isError && (
        <p role="alert" className="text-sm text-destructive">
          {serverErrorText(monthQuery.error, "편성표를 불러오지 못했어요")}
        </p>
      )}
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_16rem]">
        <div className="grid grid-cols-7 border-b text-xs">
          {WEEKDAYS.map((w) => (
            <div key={w} className="bg-muted/60 py-2 text-center font-medium text-muted-foreground">
              {w}
            </div>
          ))}
          {days.map((day) => {
            const content = scheduled.get(day);
            const label = `${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일 ${content ? (content.title ?? "제목 없음") : "빈 날"}`;
            return (
              <button
                key={day}
                type="button"
                aria-label={label}
                aria-pressed={selected.includes(day)}
                aria-current={day === today ? "date" : undefined}
                disabled={multi && day < today}
                onClick={() => pick(day)}
                // 1일을 그 요일 칸부터 시작한다
                style={day === start ? { gridColumnStart: lead + 1 } : undefined}
                className={cn(
                  "relative flex min-h-14 min-w-0 flex-col items-start gap-0.5 border-t p-1.5 text-left hover:bg-muted focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-40 sm:min-h-20",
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
                    <span className="line-clamp-1 max-w-full text-primary sm:line-clamp-2">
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
        <aside className="border-t-2 border-primary/40 bg-muted/40 p-4">
          <AiDailySchedulePanel
            key={multi ? "multi" : selected[0]}
            today={today}
            days={selected}
            multi={multi}
            scheduled={scheduled}
          />
        </aside>
      </div>
    </div>
  );
}
