"use client";

// /bookmark 아래 "이번 주 엮인 줄" (A.6·A.9). 로그인은 계정(134 this_week.lines), 비로그인은 오늘 훈독 임시본의 첫 밑줄 하나뿐이다.
// 줄은 훈독을 마친 날마다 서버가 계산해 낸다(카드 문장, 없으면 첫 밑줄)와 책 이름. 서버는 날짜순으로 주고 이 화면은 최근 날(오늘)부터 둔다(시안 05).
// 비로그인 줄의 책 이름은 오늘 AI 훈독 응답의 work_title 이다(없으면 빼고 둔다).
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { useAiDailyToday } from "../../meditate/use-ai-daily";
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
  // useGuestTodayLine 과 같은 조회(캐시 공유)라 요청이 늘지 않는다
  const guestSource = useAiDailyToday().data?.work_title?.trim() || undefined;
  const week = server.data?.this_week.week_start === weekStartOf(today) ? server.data.this_week : undefined;
  const lines: (Omit<WovenLine, "work_title"> & { work_title?: string })[] = userId
    ? [...(week?.lines ?? [])].reverse()
    : guestLine
      ? [{ open_date: today, text: guestLine, work_title: guestSource }]
      : [];
  // 로그인 사용자의 계정 줄을 아직 모르면(조회 중·실패) 자리를 비워 둔다
  if (userId && !week) return null;

  return (
    <section className="wk-woven" aria-labelledby="wk-woven-title">
      <h2 className="sect__title" id="wk-woven-title">
        이번 주 엮인 줄
      </h2>
      {lines.length > 0 ? (
        <>
          <p className="wk-woven__intro">훈독을 마치며 고른 문장을 하루에 한 줄씩 모았어요.</p>
          <ul className="wk-woven__list">
            {lines.map((line) => (
              <li key={line.open_date} className={line.open_date === today ? "wk-woven__today" : undefined}>
                <span className="wk-woven__d">{lineDateLabel(line.open_date, line.open_date === today)}</span>
                <p className="wk-woven__q">{line.text}</p>
                {line.work_title ? <p className="wk-woven__s">{line.work_title}</p> : null}
              </li>
            ))}
          </ul>
          {userId && lines.some((line) => line.open_date === today) && (
            <Link className="wk-woven__edit" href="/meditate#pick-sentence" replace>
              오늘 문장 다시 고르기 <ChevronRight size={18} aria-hidden="true" />
            </Link>
          )}
        </>
      ) : (
        <p className="wk-woven__empty">훈독을 마친 날마다 그날 마음에 남은 한 줄이 여기에 엮여요.</p>
      )}
    </section>
  );
}
