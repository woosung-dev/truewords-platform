"use client";

import { CaretDownIcon } from "@phosphor-icons/react/dist/ssr/CaretDown";
import { CaretLeftIcon } from "@phosphor-icons/react/dist/ssr/CaretLeft";
import { CaretRightIcon } from "@phosphor-icons/react/dist/ssr/CaretRight";
import { StarIcon } from "@phosphor-icons/react/dist/ssr/Star";
import { Check } from "lucide-react";
import Link from "next/link";
import { type TouchEvent, useRef, useState } from "react";
import { DialogSheet, HoondokButton, HoondokMascot } from "@/components/hoondok";
import { defaultBackground, photoSrc } from "../../cards/look";
import { STAR_POINTS } from "../../sky";
import { useKstDate } from "../../use-kst-date";
import type { WeeklyBookmarkWeek } from "../api";
import { lineDateLabel, lineShortLabel, pinnedLabel, weekRangeLabel } from "../format";
import type { useWeeklyHistory } from "../use-weekly";
import { WeekDetail } from "./week-detail";

type History = ReturnType<typeof useWeeklyHistory>;

function WeekCover({ week }: { week: WeeklyBookmarkWeek }) {
  if (!week.card) return null;
  const src = photoSrc(defaultBackground(week.card.id));
  return <span className="gd-cover" aria-hidden="true" style={{ backgroundImage: `url(${src})` }} />;
}

// 켜진 날의 간격을 그대로 두되 빈 날 자리는 그리지 않는다. 선과 버튼이 같은 좌표를 쓴다.
function WeekSky({
  week,
  selected,
  onPick,
}: {
  week: WeeklyBookmarkWeek;
  selected?: string;
  onPick: (date: string) => void;
}) {
  const stars = week.star_dates.map((date) => {
    const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
    return { date, x: ((weekday + 0.5) * 100) / 7, y: STAR_POINTS[weekday].narrow[1] };
  });
  if (!stars.length) return null;
  return (
    <fieldset className="gd-stars" aria-label="훈독한 날의 별">
      <svg viewBox="0 0 100 60" preserveAspectRatio="none" aria-hidden="true">
        <polyline points={stars.map(({ x, y }) => `${x},${y}`).join(" ")} vectorEffect="non-scaling-stroke" />
      </svg>
      {stars.map(({ date, x, y }) => (
        <button
          key={date}
          type="button"
          style={{ left: `${x}%`, top: `${(y * 100) / 60}%` }}
          aria-label={lineDateLabel(date)}
          aria-pressed={date === selected}
          onClick={() => onPick(date)}
        >
          <StarIcon weight="fill" size={date === selected ? 26 : 19} aria-hidden="true" />
          <span aria-hidden="true">{lineShortLabel(date).at(-1)}</span>
        </button>
      ))}
    </fieldset>
  );
}

function WeekList({
  weeks,
  current,
  history,
  select,
  close,
}: {
  weeks: WeeklyBookmarkWeek[];
  current: string;
  history: History;
  select: (week: WeeklyBookmarkWeek) => void;
  close: () => void;
}) {
  const today = useKstDate();
  return (
    <DialogSheet title="지난 주들" showCloseButton onClose={close}>
      <ul className="gd-weeks">
        {weeks.map((week) => (
          <li key={week.week_start}>
            <button
              type="button"
              onClick={() => select(week)}
              aria-current={current === week.week_start ? "true" : undefined}
            >
              <WeekCover week={week} />
              <span>
                <b>
                  {week.week_start.slice(0, 4)}년 {weekRangeLabel(week.week_start)}
                </b>
                <span>{week.lines.at(-1)?.text ?? week.card?.text ?? "훈독한 날 보기"}</span>
                {week.pinned_on && <small>{pinnedLabel(week.pinned_on, today)}</small>}
              </span>
              {current === week.week_start ? (
                <Check size={19} aria-hidden="true" />
              ) : (
                <CaretRightIcon size={18} aria-hidden="true" />
              )}
            </button>
          </li>
        ))}
      </ul>
      {history.isFetchNextPageError && (
        <p role="alert" className="hint">
          이전 주를 불러오지 못했어요.
        </p>
      )}
      {history.hasNextPage && (
        <p className="gd-cta">
          <HoondokButton
            variant="line"
            isSmall
            onClick={() => void history.fetchNextPage()}
            isLoading={history.isFetchingNextPage}
          >
            {history.isFetchNextPageError ? "다시 시도" : "더 보기"}
          </HoondokButton>
        </p>
      )}
    </DialogSheet>
  );
}

// SCR-PWA-042. 쪽을 더 읽거나 새 주가 들어와도 보고 있던 주와 날짜가 바뀌지 않도록 날짜로 선택한다.
export function WeekPastSection({ userId, history }: { userId: string; history: History }) {
  const today = useKstDate();
  const touch = useRef<{ x: number; y: number } | null>(null);
  const [selection, setSelection] = useState<{ start: string; direction: "older" | "newer" } | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [sheet, setSheet] = useState<"list" | "detail" | null>(null);
  const weeks = history.data?.pages.flatMap((page) => page.items) ?? [];
  const index = Math.max(
    0,
    weeks.findIndex((w) => w.week_start === selection?.start),
  );
  const week = weeks[index];
  if (!week) {
    return (
      <section className="gd-first">
        <HoondokMascot pose="reading" size={76} />
        <h2>지난 주들</h2>
        <p>한 주를 마치면 그 주의 말씀 카드와 엮인 줄이 여기에 꽂혀요.</p>
        <Link className="btn btn-primary" href="/">
          오늘 훈독 보기
        </Link>
      </section>
    );
  }

  const date =
    picked && week.star_dates.includes(picked) ? picked : (week.lines.at(-1)?.open_date ?? week.star_dates.at(-1));
  const line = week.lines.find((item) => item.open_date === date);
  const range = weekRangeLabel(week.week_start);
  const year = week.week_start.slice(0, 4);
  const title = year === today.slice(0, 4) ? range : `${year}년 ${range}`;
  const older = weeks[index + 1];
  const newer = weeks[index - 1];

  function select(target: WeeklyBookmarkWeek) {
    setSelection({ start: target.week_start, direction: target.week_start < week.week_start ? "older" : "newer" });
    setPicked(null);
    setSheet(null);
  }

  async function previous() {
    if (history.isFetchingNextPage) return;
    if (older) return select(older);
    if (!history.hasNextPage) return;
    const result = await history.fetchNextPage();
    if (result.isError) return;
    const next = result.data?.pages.at(-1)?.items[0];
    if (next) select(next);
  }

  // 하늘에서 한 손가락으로 좌우로 넘길 때만 주를 바꾼다. 세로 스크롤·확대는 브라우저가 처리한다.
  function startSwipe(event: TouchEvent) {
    const point = event.touches[0];
    touch.current = event.touches.length === 1 && point ? { x: point.clientX, y: point.clientY } : null;
  }

  function endSwipe(event: TouchEvent) {
    const start = touch.current;
    touch.current = null;
    const point = event.changedTouches[0];
    if (!start || !point || history.isFetchingNextPage) return;
    const dx = point.clientX - start.x;
    const dy = point.clientY - start.y;
    if (Math.abs(dx) <= 56 || Math.abs(dx) <= Math.abs(dy) * 1.6) return;
    if (dx > 0) void previous();
    else if (newer) select(newer);
  }

  return (
    <section className="gd-week" aria-labelledby="gd-week-title">
      <h2 id="gd-week-title" className="sr-only">
        지난 주들
      </h2>
      <div
        className="gd-sky"
        data-direction={selection?.direction}
        onTouchStart={startSwipe}
        onTouchEnd={endSwipe}
        onTouchCancel={() => {
          touch.current = null;
        }}
      >
        <div className="gd-step">
          <button
            type="button"
            aria-label="더 오래된 주"
            disabled={history.isFetchingNextPage || (!older && !history.hasNextPage)}
            onClick={previous}
          >
            <CaretLeftIcon size={21} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-haspopup="dialog"
            disabled={history.isFetchingNextPage}
            onClick={() => setSheet("list")}
          >
            {title}
            <CaretDownIcon size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label="더 최근 주"
            disabled={!newer || history.isFetchingNextPage}
            onClick={() => select(newer)}
          >
            <CaretRightIcon size={21} aria-hidden="true" />
          </button>
        </div>
        <WeekSky key={week.week_start} week={week} selected={date} onPick={setPicked} />
      </div>

      <div className="gd-leaf">
        <div className="gd-leaf__top">
          <b>{date ? lineDateLabel(date) : "이 주의 말씀 카드"}</b>
          <button type="button" aria-haspopup="dialog" onClick={() => setSheet("detail")}>
            한 주 펼치기 <CaretRightIcon size={15} aria-hidden="true" />
          </button>
        </div>
        <div className="gd-pick" aria-live="polite" aria-atomic="true">
          <div key={date ?? week.week_start}>
            <span className="sr-only">{date ? lineDateLabel(date) : title}</span>
            {line || (!date && week.card) ? (
              <>
                <p className="gd-quote">{line?.text ?? week.card?.text}</p>
                <small>{line?.work_title ?? week.card?.source_label}</small>
              </>
            ) : (
              <p className="gd-no-line">
                {date ? "이날은 훈독을 마친 별이 남아 있어요." : "이 주에 지금 볼 수 있는 말씀이 없어요."}
              </p>
            )}
          </div>
          <WeekCover week={week} />
        </div>
        {!sheet && history.isFetchingNextPage && (
          <p className="hint" role="status">
            이전 주를 불러오는 중이에요.
          </p>
        )}
        {!sheet && history.isFetchNextPageError && (
          <p className="hint" role="alert">
            이전 주를 불러오지 못했어요. 왼쪽 화살표를 다시 눌러 주세요.
          </p>
        )}
      </div>

      {sheet === "list" && (
        <WeekList
          weeks={weeks}
          current={week.week_start}
          history={history}
          select={select}
          close={() => setSheet(null)}
        />
      )}
      {sheet === "detail" && (
        <WeekDetail key={week.week_start} week={week} userId={userId} title={title} onClose={() => setSheet(null)} />
      )}
    </section>
  );
}
