"use client";

// /bookmark 아래 "이번 주 엮인 줄" (A.6·A.9). 로그인은 계정(134 this_week.lines), 비로그인은 오늘 훈독 임시본의 첫 밑줄 하나뿐이다.
// 줄은 훈독을 마친 날마다 서버가 계산해 낸다(카드 문장, 없으면 첫 밑줄)와 책 이름. 서버는 날짜순으로 주고 이 화면은 최근 날(오늘)부터 둔다(시안 05).
// 비로그인 줄은 오늘 훈독 응답에 책 이름이 없어 책 이름을 붙이지 않는다.
import { useCurrentUser } from "@/features/identity/use-current-user";
import { weekStartOf } from "../../today";
import { useKstDate } from "../../use-kst-date";
import type { WovenLine } from "../api";
import { lineDateLabel } from "../format";
import { useGuestTodayLine, useWeeklyBookmark } from "../use-weekly";

export function WeekWovenLines() {
  const today = useKstDate();
  const { user, isLoading } = useCurrentUser();
  const userId = user?.id ?? null;
  const server = useWeeklyBookmark(userId, today);
  const guestLine = useGuestTodayLine(!isLoading && !user);
  const week = server.data?.this_week.week_start === weekStartOf(today) ? server.data.this_week : undefined;
  const lines: (Omit<WovenLine, "work_title"> & { work_title?: string })[] = userId
    ? [...(week?.lines ?? [])].reverse()
    : guestLine
      ? [{ open_date: today, text: guestLine }]
      : [];
  // 로그인 사용자의 계정 줄을 아직 모르면(조회 중·실패) 자리를 비워 둔다
  if (userId && !week) return null;

  return (
    <section className="wk-woven" aria-labelledby="wk-woven-title">
      <h2 className="wk-woven__h" id="wk-woven-title">
        이번 주 엮인 줄
      </h2>
      {lines.length > 0 ? (
        <ul className="wk-woven__list">
          {lines.map((line) => (
            <li key={line.open_date}>
              <span className="wk-woven__d">
                {lineDateLabel(line.open_date)}
                {line.open_date === today ? " · 오늘" : ""}
              </span>
              <p className="wk-woven__q">{line.text}</p>
              {line.work_title ? <p className="wk-woven__s">{line.work_title}</p> : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="wk-woven__empty">훈독을 마친 날마다 그날 마음에 남은 한 줄이 여기에 엮여요.</p>
      )}
    </section>
  );
}
