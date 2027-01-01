"use client";

import { useQuery } from "@tanstack/react-query";
import type { HeroAssignment, HeroPeriod } from "@truewords/api-client-ts/types";
import { ChevronLeft, ChevronRight, Images, Moon, Sun, Sunrise, Sunset } from "lucide-react";
import { useState } from "react";
import { AdminPageHeader } from "@/components/admin-page-header";
import { Button } from "@/components/ui/button";
import { useIsViewer } from "@/features/auth/hooks";
import { kstTodayIso } from "@/features/hoondok/dates";
import { calendarKey, heroAPI, libraryKey, previewUrl, slotNames, timeLabel } from "@/features/hoondok/hero/api";
import { FocusEditor } from "@/features/hoondok/hero/focus-editor";
import { ImageLibrary } from "@/features/hoondok/hero/image-library";
import { HeroPicker } from "@/features/hoondok/hero/picker";
import { PromptPanel } from "@/features/hoondok/hero/prompt-panel";
import { type Slot, slots } from "@/features/hoondok/hero/schedule";
import { blankSet, type SetDraft, SetEditor, SetPanel } from "@/features/hoondok/hero/set-panel";
import { LoadError } from "@/features/hoondok/hero/studio-ui";
import { cn } from "@/lib/utils";

const icons = { dawn: Sunrise, day: Sun, dusk: Sunset, night: Moon };
const sections = { calendar: "편성 달력", library: "보관함", sets: "이미지 세트", prompts: "프롬프트" } as const;
const weekdays = ["일", "월", "화", "수", "목", "금", "토"];

export default function HeroCalendar() {
  const viewer = useIsViewer();
  const [tab, setTab] = useState<keyof typeof sections>("calendar");
  const [setDraft, editSet] = useState<SetDraft>();
  const [notice, showNotice] = useState("");
  // 훈독의 날짜는 서울 오전 5시에 바뀐다.
  const [today] = useState(() => kstTodayIso(new Date(Date.now() - 5 * 3600000)));
  const [date, setDate] = useState(today);
  const [scope, setScope] = useState<HeroAssignment["scope"]>("week");
  const [preview, setPreview] = useState<Slot>("day");
  const [editing, edit] = useState<HeroPeriod["slot"] | "set">();
  const [focusing, setFocusing] = useState(false);
  const [message, notify] = useState("");
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  const calendar = useQuery({ queryKey: [...calendarKey, year, month], queryFn: () => heroAPI.calendar(year, month) });
  const library = useQuery({ queryKey: libraryKey, queryFn: heroAPI.library });
  const names = new Map(library.data?.map((item) => [item.key, item.title]));
  const days = calendar.data ?? [];
  const current = days.find((d) => d.day === date);
  const selected = current?.periods.find((period) => period.slot === preview);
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
        description={tab === "calendar" ? "서울의 일출·일몰에 맞춰 하루 네 번 바뀝니다." : undefined}
        actions={
          tab === "calendar" && (
            <Button variant="outline" onClick={() => select(today)}>
              오늘
            </Button>
          )
        }
      />
      <nav aria-label="홈 배경 관리" className="flex gap-1 border-b sm:gap-6">
        {(Object.keys(sections) as (keyof typeof sections)[]).map((key) => (
          <button
            type="button"
            key={key}
            aria-current={tab === key ? "page" : undefined}
            onClick={() => {
              setTab(key);
              showNotice("");
              notify("");
            }}
            className={cn(
              "min-h-11 flex-1 whitespace-nowrap border-b-2 border-transparent px-0.5 text-[13px] font-medium text-muted-foreground hover:text-foreground sm:flex-none sm:px-1 sm:text-sm",
              tab === key && "border-primary font-semibold text-foreground",
            )}
          >
            {sections[key]}
          </button>
        ))}
      </nav>
      {notice && (
        <p role="status" className="text-sm font-medium">
          {notice}
        </p>
      )}
      {tab === "prompts" && (
        <PromptPanel
          viewer={viewer}
          createSet={(prompt) => editSet({ data: { ...blankSet, title: prompt.title, prompt_id: prompt.id } })}
        />
      )}
      {(tab === "library" || tab === "sets" || setDraft) && library.isLoading && (
        <p role="status">그림을 불러오는 중…</p>
      )}
      {(tab === "library" || tab === "sets" || setDraft) && library.isError && (
        <LoadError retry={() => library.refetch()} />
      )}
      {tab === "library" && library.data && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold">이미지 보관함</h2>
          <ImageLibrary images={library.data} canUpload={!viewer} />
        </section>
      )}
      {tab === "sets" && library.data && <SetPanel viewer={viewer} images={library.data} edit={editSet} />}
      {setDraft && !viewer && library.data && (
        <SetEditor
          initial={setDraft}
          images={library.data}
          close={(saved) => {
            editSet(undefined);
            if (saved) {
              showNotice("세트를 저장했습니다. 편성 달력에서 ‘하루 네 장 함께 편성’을 눌러 적용하세요.");
              setTab("sets");
            }
          }}
        />
      )}
      {tab === "calendar" && (
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(380px,40%)]">
          <section
            aria-label="월별 편성"
            className="min-w-0 space-y-3 rounded-xl border bg-card p-2 sm:space-y-4 sm:p-5"
          >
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
            <div className="grid grid-cols-7 text-center text-sm sm:gap-1">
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
                      "flex min-h-11 min-w-0 flex-col justify-center gap-1 rounded-lg border border-transparent hover:bg-muted sm:p-1.5",
                      date === d.day && "border-primary bg-primary/10 max-sm:bg-primary max-sm:text-primary-foreground",
                    )}
                  >
                    <span
                      className={cn(
                        "flex w-full items-center justify-center gap-1 tabular-nums",
                        today === d.day && "font-bold underline underline-offset-2",
                      )}
                    >
                      {i + 1}
                      {special && <span className="size-1.5 rounded-full bg-current" />}
                    </span>
                    {light && (
                      // biome-ignore lint/performance/noImgElement: 관리자 프록시를 통한 달력 미리보기
                      <img
                        className="hidden aspect-[1.6] w-full rounded object-cover sm:block"
                        alt=""
                        src={previewUrl(light.image)}
                      />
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
            <div className="flex items-center justify-between px-1 text-xs text-muted-foreground">
              <span>달력 미리보기</span>
              <span className="flex items-center gap-1">
                <span className="size-1.5 rounded-full bg-primary" />
                날짜별 지정
              </span>
            </div>
            <fieldset aria-label="달력 미리보기 시간대" className="grid grid-cols-4 gap-1 rounded-lg bg-muted p-1">
              {slots.map((slot) => {
                const Icon = icons[slot];
                return (
                  <Button
                    key={slot}
                    variant={preview === slot ? "outline" : "ghost"}
                    className="px-1"
                    aria-pressed={preview === slot}
                    aria-label={`${slotNames[slot]} 미리보기`}
                    onClick={() => setPreview(slot)}
                  >
                    <Icon aria-hidden />
                    {slotNames[slot]}
                  </Button>
                );
              })}
            </fieldset>
            {selected && (
              <figure className="overflow-hidden rounded-lg sm:hidden">
                {/* biome-ignore lint/performance/noImgElement: 선택한 날짜의 관리자 전용 미리보기 */}
                <img alt="" src={previewUrl(selected.image)} className="aspect-[2.1] w-full object-cover" />
                <figcaption className="flex items-center gap-2 pt-2 text-sm" aria-live="polite">
                  <strong className="shrink-0">
                    {month}월 {Number(date.slice(8))}일
                  </strong>
                  <span className="truncate text-muted-foreground">
                    {names.get(selected.image) ?? slotNames[preview]}
                  </span>
                </figcaption>
              </figure>
            )}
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
              {!viewer && (
                <Button
                  className="w-full"
                  size="lg"
                  disabled={!library.data}
                  onClick={() => {
                    edit("set");
                    notify("");
                  }}
                >
                  <Images />
                  하루 네 장 함께 편성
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
                        edit(p.slot);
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
                {viewer ? "조회 전용 계정입니다." : "한 장만 바꾸려면 해당 시간대의 그림을 누르세요."}
              </p>
              {!viewer && (
                <Button
                  variant="outline"
                  className="w-full"
                  disabled={!library.data}
                  onClick={() => {
                    setFocusing(true);
                    notify("");
                  }}
                >
                  PC에서 보일 위치 정하기
                </Button>
              )}
              {!viewer && (
                <Button
                  variant="outline"
                  className="w-full"
                  disabled={!library.data}
                  onClick={() => {
                    const data = { ...blankSet };
                    for (const period of current.periods)
                      data[period.slot] = scope === "week" ? period.weekly_image : period.image;
                    editSet({ data });
                  }}
                >
                  현재 편성을 세트로 저장
                </Button>
              )}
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
      )}
      {focusing && current && library.data && !viewer && (
        <FocusEditor
          periods={current.periods}
          scope={scope}
          images={library.data}
          initial={preview}
          close={(saved) => {
            if (saved) notify("PC에서 보일 위치를 저장했습니다.");
            setFocusing(false);
          }}
        />
      )}
      {editing && current && library.data && !viewer && (
        <HeroPicker
          day={date}
          label={label}
          periods={current.periods}
          initial={editing}
          scope={scope}
          images={library.data}
          onClose={(saved) => {
            if (saved) notify(`${label} ${saved}개 시간대의 편성을 저장했습니다.`);
            edit(undefined);
          }}
        />
      )}
    </div>
  );
}
