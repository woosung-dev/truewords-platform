"use client";

// SCR-PWA-042 정원 "지난 주들". 꽂힌 주를 최근부터 한 장씩 보인다 — 주 범위 · 책갈피 문장 · 출처 · 그 주에 엮인 줄.
// 몇 주째인지·빈 주는 세지 않는다(D2). 불러오기·실패는 정원 화면이 한꺼번에 맡고, 여기는 받은 목록만 그린다.
import { HoondokButton } from "@/components/hoondok";
import type { WeeklyBookmarkWeek } from "../api";
import { lineDateLabel, weekRangeLabel } from "../format";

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
          {weeks.map((week) => (
            <li key={week.week_start} className="card wk-past__item">
              <span className="wk-past__d">{weekRangeLabel(week.week_start)}</span>
              {week.card ? (
                <>
                  <p className="wk-past__q">{week.card.text}</p>
                  <p className="wk-past__s">{week.card.source_label}</p>
                </>
              ) : null}
              {week.lines.length > 0 ? (
                <ul className="wk-past__lines" aria-label={`${weekRangeLabel(week.week_start)} 엮인 줄`}>
                  {week.lines.map((line) => (
                    <li key={line.open_date}>
                      <span>{lineDateLabel(line.open_date)}</span>
                      <p>{line.text}</p>
                    </li>
                  ))}
                </ul>
              ) : null}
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
