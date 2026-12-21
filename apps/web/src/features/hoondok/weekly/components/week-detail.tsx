"use client";

import { BookOpenText, ChevronDown, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { DialogSheet, HoondokButton } from "@/components/hoondok";
import { defaultBackground, photoSrc } from "../../cards/look";
import { useNoteSync, useWeekDailyNotes } from "../../note/use-notes";
import type { WeeklyBookmarkWeek } from "../api";
import { lineDateLabel } from "../format";
import { WeekStars } from "./week-stars";

function DailyNotes({ userId, start }: { userId: string; start: string }) {
  useNoteSync(userId);
  const notes = useWeekDailyNotes(userId, start);
  const writing = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // 시트 맨 아래에서 연 한 줄이 화면 밖에 머물지 않도록 한다.
    if (!notes.isPending) writing.current?.scrollIntoView?.({ block: "nearest" });
  }, [notes.isPending]);
  return (
    <div className="gd-writing" ref={writing}>
      {notes.isPending ? (
        <p role="status">한 줄을 불러오고 있어요.</p>
      ) : notes.isError ? (
        <>
          <p role="alert">한 줄을 불러오지 못했어요.</p>
          <HoondokButton variant="line" isSmall onClick={() => void notes.refetch()}>
            다시 시도
          </HoondokButton>
        </>
      ) : notes.data.length > 0 ? (
        <ul aria-label="이 주에 적은 오늘의 한 줄">
          {notes.data.map((item) => (
            <li key={item.id}>
              <time dateTime={item.note_date}>{lineDateLabel(item.note_date)}</time>
              <p>{item.text}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p role="status">이 주에 ‘오늘의 한 줄’에 적어 둔 글이 없어요.</p>
      )}
      <Link href="/records/notes">
        나의 한 줄 전체 보기 <ChevronRight size={17} aria-hidden="true" />
      </Link>
    </div>
  );
}

export function WeekDetail({
  week,
  title,
  userId,
  onClose,
}: {
  week: WeeklyBookmarkWeek;
  title: string;
  userId: string;
  onClose: () => void;
}) {
  const [isOpen, setOpen] = useState(false);
  const { card, week_start: start, star_dates: stars, lines } = week;
  return (
    <DialogSheet title={title} onClose={onClose} showCloseButton>
      <div className="gd-detail">
        {card ? (
          <article
            className="gd-card"
            aria-label="그 주 책갈피 카드"
            style={{ backgroundImage: `url(${photoSrc(defaultBackground(card.id))})` }}
          >
            <WeekStars weekStart={start} starDates={stars} caption="그 주 별자리" />
            <p>{card.text}</p>
            <small>{card.source_label} · 훈독</small>
          </article>
        ) : (
          <WeekStars weekStart={start} starDates={stars} caption="그 주 별자리" />
        )}
        {lines.length > 0 ? (
          <>
            <h3 className="sect__title">이 주에 엮은 줄</h3>
            <p className="gd-origin">그날 카드에 남긴 문장이나 처음 밑줄 친 구절이에요.</p>
            <ul className="gd-lines" aria-label={`${title} 엮인 줄`}>
              {lines.map((line) => (
                <li key={line.open_date}>
                  <time dateTime={line.open_date}>{lineDateLabel(line.open_date)}</time>
                  <p>{line.text}</p>
                  {line.work_title && line.work_title !== card?.source_label && <small>{line.work_title}</small>}
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="gd-origin">이 주에 다시 볼 수 있는 구절이 없어요.</p>
        )}
        <button type="button" className="gd-disclose" aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>
          <BookOpenText size={20} aria-hidden="true" />
          <span>
            이 주에 내가 쓴 한 줄<small>‘오늘의 한 줄’에 직접 적은 글</small>
          </span>
          <ChevronDown size={19} aria-hidden="true" />
        </button>
        {isOpen && <DailyNotes userId={userId} start={start} />}
      </div>
    </DialogSheet>
  );
}
