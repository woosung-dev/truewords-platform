"use client";

// SCR-PWA-042 정원 "지난 주들". 꽂힌 주를 최근부터 한 장씩 보인다 — 그 주 책갈피 사진 카드 · 별자리 · 주 범위 · 꽂힌 날 · 출처 · 엮인 줄(시안 10).
// 몇 주째인지·빈 주는 세지 않는다(D2). 불러오기·실패는 정원 화면이 한꺼번에 맡고, 여기는 받은 목록만 그린다.
// 모바일은 맨 위(가장 최근) 주만 사진을 크게(112px), 그 전 주들은 84px 로 둔다. 넓은 화면은 모두 같은 크기의 가로 3칸이다(weekly.css).
// [가정] 카드가 공개되지 않은 주는 별자리만 폭 전체로, 켜진 별이 없는 주는 사진만 둔다 — 빈 별자리 타일은 그리지 않는다.
import { HoondokButton } from "@/components/hoondok";
import { PhotoCard } from "../../cards/components/photo-card";
import { defaultBackground } from "../../cards/look";
import { useKstDate } from "../../use-kst-date";
import type { WeeklyBookmarkWeek } from "../api";
import { lineShortLabel, pinnedLabel, weekRangeLabel } from "../format";
import { WeekStars } from "./week-stars";

export function WeekPastSection({
  weeks,
  hasMore,
  isFetchingMore,
  onMore,
}: {
  weeks: WeeklyBookmarkWeek[];
  hasMore: boolean;
  isFetchingMore: boolean;
  onMore: () => void;
}) {
  const today = useKstDate();
  return (
    <div className="sect">
      <div className="sect__head">
        <h2 className="sect__title">지난 주들</h2>
      </div>
      {weeks.length === 0 ? (
        <div className="card">
          <p className="empty__body">한 주를 마치면 그 주의 책갈피와 엮인 줄이 여기에 꽂혀요.</p>
        </div>
      ) : (
        <ul className="wk-past">
          {weeks.map((week, index) => (
            <li
              key={week.week_start}
              className={index === 0 ? "card wk-past__item wk-past__item--top" : "card wk-past__item"}
            >
              <div className={week.card ? "wk-past__row" : "wk-past__row wk-past__row--stars"}>
                {week.card ? (
                  <PhotoCard
                    card={week.card}
                    bg={defaultBackground(week.card.id)}
                    label="그 주 책갈피 카드"
                    className="wk-past__card"
                  />
                ) : null}
                <WeekStars weekStart={week.week_start} starDates={week.star_dates} caption="그 주 별자리" />
              </div>
              <div className="wk-past__info">
                <div className="wk-past__meta">
                  <span className="wk-past__d">{weekRangeLabel(week.week_start)}</span>
                  {pinnedLabel(week.pinned_on, today) ? (
                    <span className="wk-past__pin" data-today={week.pinned_on === today ? "" : undefined}>
                      {pinnedLabel(week.pinned_on, today)}
                    </span>
                  ) : null}
                </div>
                {week.card ? <p className="wk-past__s">{week.card.source_label}</p> : null}
                {week.lines.length > 0 ? (
                  <ul className="wk-past__lines" aria-label={`${weekRangeLabel(week.week_start)} 엮인 줄`}>
                    {week.lines.map((line) => (
                      <li key={line.open_date}>
                        <span>{lineShortLabel(line.open_date)}</span>
                        <p>{line.text}</p>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
      {hasMore ? (
        <p className="gd-cta">
          <HoondokButton variant="line" isSmall onClick={onMore} isLoading={isFetchingMore}>
            더 보기
          </HoondokButton>
        </p>
      ) : null}
    </div>
  );
}
