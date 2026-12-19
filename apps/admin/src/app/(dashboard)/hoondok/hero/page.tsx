"use client";

import { useQuery } from "@tanstack/react-query";
import type { HeroAssignment, HeroPeriod } from "@truewords/api-client-ts/types";
import { ChevronLeft, ChevronRight, Sunrise, Sunset } from "lucide-react";
import { useState } from "react";
import { AdminPageHeader } from "@/components/admin-page-header";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { useIsViewer } from "@/features/auth/hooks";
import { kstTodayIso } from "@/features/hoondok/dates";
import { calendarKey, heroAPI, libraryKey, previewUrl, slotNames, timeLabel } from "@/features/hoondok/hero/api";
import { HeroPicker } from "@/features/hoondok/hero/picker";
import { cn } from "@/lib/utils";

const weekdays = ["일", "월", "화", "수", "목", "금", "토"];

export default function HeroCalendar() {
  const viewer = useIsViewer();
  // 훈독의 날짜는 서울 오전 5시에 바뀐다.
  const [today] = useState(() => kstTodayIso(new Date(Date.now() - 5 * 3600000)));
  const [date, setDate] = useState(today);
  const [scope, setScope] = useState<HeroAssignment["scope"]>("week");
  const [preview, setPreview] = useState("day");
  const [editing, edit] = useState<HeroPeriod>();
  const [message, notify] = useState("");
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const calendar = useQuery({ queryKey: [...calendarKey, year, month], queryFn: () => heroAPI.calendar(year, month) });
  const library = useQuery({ queryKey: libraryKey, queryFn: heroAPI.library });
  const names = new Map(library.data?.map((item) => [item.key, item.title]));
  const days = calendar.data ?? [];
  const current = days.find((d) => d.day === date);
  function select(day: string) {
    setDate(day);
    notify("");
  }
  function go(m: number) {
    select(new Date(Date.UTC(year, m - 1, 1)).toISOString().slice(0, 10));
  }
  const label = scope === "week" ? `${current?.quarter}분기 ${current?.week}주차` : date;
  return (
    <div className="page-wide space-y-5">
      <AdminPageHeader
        title="홈 배경"
        description="훈독 홈에 보이는 그림을 편성합니다. 서울의 일출과 일몰에 맞춰 하루 네 번 바뀝니다."
        actions={
          <Button variant="outline" onClick={() => select(today)}>
            오늘
          </Button>
        }
      />
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(380px,40%)]">
        <section aria-label="월별 편성" className="min-w-0 space-y-4 rounded-xl border bg-card p-3 sm:p-5">
          <div className="flex items-center justify-between">
            <Button
              variant="outline"
              size="icon"
              aria-label="이전 달"
              disabled={year === 2000 && month === 1}
              onClick={() => go(month - 1)}
            >
              <ChevronLeft />
            </Button>
            <h2 className="text-lg font-semibold tabular-nums">
              {year}년 {month}월
            </h2>
            <Button
              variant="outline"
              size="icon"
              aria-label="다음 달"
              disabled={year === 2099 && month === 12}
              onClick={() => go(month + 1)}
            >
              <ChevronRight />
            </Button>
          </div>
          <div className="grid grid-cols-4 gap-1 rounded-lg bg-muted p-1">
            {[1, 2, 3, 4].map((q) => (
              <Button
                key={q}
                variant={Math.ceil(month / 3) === q ? "default" : "ghost"}
                aria-pressed={Math.ceil(month / 3) === q}
                onClick={() => go(q * 3 - 2)}
              >
                {q}분기
              </Button>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-sm">
            {weekdays.map((w) => (
              <span className="pb-1 text-muted-foreground" key={w}>
                {w}
              </span>
            ))}
            {days.map((d, i) => {
              const light = d.periods.find((p) => p.slot === preview);
              const special = d.periods.some((p) => p.source === "date");
              return (
                <button
                  key={d.day}
                  type="button"
                  aria-label={d.day + (special ? " 개별 지정" : "")}
                  aria-pressed={date === d.day}
                  aria-current={today === d.day ? "date" : undefined}
                  onClick={() => select(d.day)}
                  style={i === 0 ? { gridColumnStart: new Date(d.day).getUTCDay() + 1 } : undefined}
                  className={cn(
                    "flex min-h-12 flex-col gap-1 rounded-lg border border-transparent p-0.5 hover:bg-muted sm:p-1.5",
                    date === d.day && "border-primary bg-primary/10",
                  )}
                >
                  <span
                    className={cn(
                      "flex w-full items-center justify-center gap-1 tabular-nums",
                      today === d.day && "font-bold text-primary underline underline-offset-2",
                    )}
                  >
                    {i + 1}
                    {special && <span className="size-1.5 rounded-full bg-primary" />}
                  </span>
                  {light && (
                    // biome-ignore lint/performance/noImgElement: 관리자 프록시를 통한 달력 미리보기
                    <img className="aspect-[1.6] w-full rounded object-cover" alt="" src={previewUrl(light.image)} />
                  )}
                </button>
              );
            })}
          </div>
          {calendar.isLoading && <p role="status">달력을 불러오는 중…</p>}
          {(calendar.isError || (!calendar.isLoading && !current)) && (
            <p role="alert">
              달력을 불러오지 못했습니다.{" "}
              <Button variant="outline" onClick={() => calendar.refetch()}>
                다시 시도
              </Button>
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <NativeSelect
              aria-label="달력 미리보기 시간대"
              value={preview}
              onChange={(event) => setPreview(event.target.value)}
            >
              {Object.entries(slotNames).map(([slot, name]) => (
                <option value={slot} key={slot}>
                  {name} 미리보기
                </option>
              ))}
            </NativeSelect>
            <span className="flex items-center gap-1">
              <span className="size-1.5 rounded-full bg-primary" />
              날짜별 지정
            </span>
          </div>
        </section>
        {current && (
          <section aria-label="시간대별 배경" className="min-w-0 space-y-4 rounded-xl border bg-card p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">
                {month}월 {Number(date.slice(8))}일 ({weekdays[new Date(date).getUTCDay()]})
              </h2>
              <div className="flex gap-3 text-sm tabular-nums text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <Sunrise size={16} aria-label="일출" />
                  {timeLabel(current.sunrise_at)}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Sunset aria-label="일몰" size={16} />
                  {timeLabel(current.sunset_at)}
                </span>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(["week", "date"] as const).map((mode) => (
                <Button
                  key={mode}
                  variant={mode === scope ? "default" : "outline"}
                  aria-pressed={mode === scope}
                  onClick={() => {
                    setScope(mode);
                    notify("");
                  }}
                >
                  {mode === "week" ? `${current.quarter}분기 ${current.week}주차` : "이 날짜만"}
                </Button>
              ))}
            </div>
            <p className="text-sm leading-relaxed text-muted-foreground">
              {scope === "week"
                ? `매년 ${current.quarter * 3 - 2}~${current.quarter * 3}월의 ${(current.week - 1) * 7 + 1}일부터 ${current.week === 5 ? "말일" : `${current.week * 7}일`}까지 적용합니다. 날짜별 지정이 우선합니다.`
                : "이 날짜에 지정한 그림이 주차 편성보다 먼저 보입니다."}
            </p>
            {scope === "week" && current.periods.some((p) => p.source === "date") && (
              <Button variant="link" onClick={() => setScope("date")}>
                날짜별 지정 보기
              </Button>
            )}
            <div className="grid grid-cols-2 gap-3">
              {current.periods.map((p, i) => {
                const key = scope === "week" ? p.weekly_image : p.image;
                const next = current.periods[i + 1];
                const source =
                  scope === "date" && p.source === "date" ? "날짜 지정" : p.weekly_override ? "주차 지정" : "기본";
                return (
                  <button
                    key={p.slot}
                    type="button"
                    disabled={viewer || !library.data}
                    onClick={() => {
                      edit(p);
                      notify("");
                    }}
                    className="min-w-0 overflow-hidden rounded-lg border text-left enabled:hover:border-primary enabled:hover:shadow-sm"
                  >
                    {/* biome-ignore lint/performance/noImgElement: 관리자 쿠키가 필요한 원본 미리보기 */}
                    <img alt="" src={previewUrl(key)} className="aspect-[1.8] w-full object-cover" />
                    <div className="space-y-1 p-2 sm:p-3">
                      <div className="flex flex-wrap items-baseline justify-between gap-1">
                        <strong>{slotNames[p.slot]}</strong>
                        <span className="text-xs text-muted-foreground">{source}</span>
                      </div>
                      <p className="text-xs tabular-nums">
                        {timeLabel(p.starts_at)} – {next ? timeLabel(next.starts_at) : "익일 05:00"}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">{names.get(key) ?? key}</p>
                    </div>
                  </button>
                );
              })}
            </div>
            <p className="text-sm text-muted-foreground">
              {viewer ? "조회 전용 계정입니다." : "그림을 누르면 보관함에서 선택하거나 새로 올릴 수 있습니다."}
            </p>
            {library.isError && (
              <p role="alert">
                보관함을 열 수 없습니다.{" "}
                <Button variant="outline" onClick={() => library.refetch()}>
                  다시 시도
                </Button>
              </p>
            )}
            <p role="status" className="text-sm font-medium">
              {message}
            </p>
          </section>
        )}
      </div>
      {editing && library.data && (
        <HeroPicker
          day={date}
          label={label}
          period={editing}
          scope={scope}
          images={library.data}
          onClose={(saved) => {
            if (saved) notify(`${label} ${slotNames[editing.slot]} 편성을 저장했습니다.`);
            edit(undefined);
          }}
        />
      )}
    </div>
  );
}
