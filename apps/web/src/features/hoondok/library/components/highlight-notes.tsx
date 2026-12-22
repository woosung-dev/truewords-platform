"use client";

// 원문 뷰 "노트"(폰·태블릿은 시트, 넓은 PC 는 오른쪽 칸) — 지금 장의 묵상 답(API-HD-147)을 맨 위에 두고,
// 그 아래 이 권의 북마크(API-HD-155)와 형광펜·노트(API-HD-053)를 본문 순서로 모은다.
// 색만으로 구분하지 않는다(DES-PWA-003 §3.3): 색 칩 옆에 색 이름과 단락 번호를 함께 적는다.
import { BookmarkSimpleIcon } from "@phosphor-icons/react/dist/ssr/BookmarkSimple";
import type { BookmarkItem, HighlightItem } from "@truewords/api-client-ts/types";
import { NotebookPen } from "lucide-react";
import Link from "next/link";
import { type MouseEvent, useMemo } from "react";
import { HoondokButton } from "@/components/hoondok";
import { onboardingHref } from "@/features/identity/gate";
import { cardDayLabel } from "../../cards/format";
import { verseNumber, wordsHref } from "../api";
import type { ChapterMeditateNote } from "../chapter-notes";
import { COLOR_NAME, inReadingOrder, toHighlightColor } from "../highlight-range";

/** 고른 기록의 단락 번호를 함께 준다 — 지금 구간이면 화면이 바로 그 단락으로 내린다 */
type OnOpenRecord = (event: MouseEvent<HTMLAnchorElement>, chunkIndex: number) => void;

export function HighlightNotes({
  volume,
  items,
  bookmarks,
  isLoggedIn,
  returnTo,
  onOpen,
  meditate = [],
  onRetryMeditate,
  scope = "장",
}: {
  volume: string;
  items: HighlightItem[];
  bookmarks: BookmarkItem[];
  /** 이 장 요약에 남긴 묵상 답 — 맨 위에 고정한다 */
  meditate?: readonly ChapterMeditateNote[];
  /** 묵상 답을 불러오지 못했을 때만 준다 — 빈 상태 대신 실패와 다시 시도를 보인다 */
  onRetryMeditate?: () => void;
  scope?: "장" | "절";
  isLoggedIn: boolean;
  returnTo: string;
  onOpen: OnOpenRecord;
}) {
  const ordered = useMemo(() => inReadingOrder(items), [items]);
  const orderedBookmarks = useMemo(() => bookmarks.toSorted((a, b) => a.chunk_index - b.chunk_index), [bookmarks]);
  if (!isLoggedIn) {
    return (
      <div className="empty">
        <span className="empty__ic">
          <NotebookPen size={26} aria-hidden="true" />
        </span>
        <p className="empty__title">로그인하면 기록이 남아요</p>
        <p className="empty__body">
          북마크와 형광펜, 노트는 계정에 저장돼요. 로그인하면 이 권에 남긴 기록을 모아서 볼 수 있어요.
        </p>
        <Link className="btn btn-line btn--sm" href={onboardingHref(returnTo)}>
          로그인하기
        </Link>
      </div>
    );
  }
  if (ordered.length === 0 && orderedBookmarks.length === 0 && meditate.length === 0 && !onRetryMeditate) {
    return (
      <div className="empty">
        <span className="empty__ic">
          <NotebookPen size={26} aria-hidden="true" />
        </span>
        <p className="empty__title">이 권에 남긴 기록이 아직 없어요</p>
        <p className="empty__body">
          위쪽 북마크 버튼을 누르면 지금 구간이 여기에 모여요. 본문 글자를 길게 누르면(PC에서는 끌어서 고르면) 형광펜과
          노트를 남길 수 있어요.
        </p>
      </div>
    );
  }
  return (
    <>
      {onRetryMeditate ? (
        <p className="hint rd-med" role="status">
          <span>묵상을 불러오지 못했어요.</span>
          <HoondokButton variant="line" isSmall onClick={onRetryMeditate}>
            다시 시도
          </HoondokButton>
        </p>
      ) : (
        meditate.length > 0 && (
          <section className="rd-med" aria-labelledby="rd-med-title">
            <h3 className="sect__title rd-notes__title" id="rd-med-title">
              이 {scope}의 묵상 <span className="rd-notes__count">{meditate.length}개</span>
            </h3>
            <ul className="rd-notes rd-notes--med">
              {meditate.map(({ note, summaryTitle }) => (
                <li key={note.id}>
                  <p className="rd-notes__q">{note.question}</p>
                  <p className="rd-notes__ans">{note.text}</p>
                  <span className="rd-notes__n">
                    {cardDayLabel(note.note_date)}
                    {summaryTitle ? ` · ${summaryTitle} 묵상` : " · 묵상"}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )
      )}
      {orderedBookmarks.length > 0 && <BookmarkList volume={volume} ordered={orderedBookmarks} onOpen={onOpen} />}
      {ordered.length > 0 && <HighlightList volume={volume} ordered={ordered} onOpen={onOpen} />}
      {/* 하단 도구에 형광펜이 없어 고르는 법은 늘 여기에 둔다 */}
      <p className="rd-notes-tip">본문 글자를 길게 누르면(PC에서는 끌어서 고르면) 형광펜을 칠할 수 있어요.</p>
    </>
  );
}

function BookmarkList({ volume, ordered, onOpen }: { volume: string; ordered: BookmarkItem[]; onOpen: OnOpenRecord }) {
  return (
    <section className="rd-notes-sect" aria-labelledby="rd-bookmarks-title">
      <h3 className="sect__title rd-notes__title" id="rd-bookmarks-title">
        북마크 <span className="rd-notes__count">{ordered.length}개</span>
      </h3>
      <ul className="rd-notes">
        {ordered.map((item) => (
          <li key={item.id}>
            <Link href={wordsHref(volume, item.chunk_id)} onClick={(event) => onOpen(event, item.chunk_index)}>
              <span className="rd-notes__n">
                <BookmarkSimpleIcon size={14} weight="fill" aria-hidden="true" />
                {item.section_title ? `${item.section_title} · ` : ""}단락 {verseNumber(item.chunk_index)}
              </span>
              {item.excerpt && <span className="rd-notes__quote rd-notes__quote--2">{item.excerpt}</span>}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function HighlightList({
  volume,
  ordered,
  onOpen,
}: {
  volume: string;
  ordered: HighlightItem[];
  onOpen: OnOpenRecord;
}) {
  return (
    <section className="rd-notes-sect" aria-labelledby="rd-notes-title">
      <h3 className="sect__title rd-notes__title" id="rd-notes-title">
        형광펜·노트 <span className="rd-notes__count">{ordered.length}개</span>
      </h3>
      <ul className="rd-notes">
        {ordered.map((item) => {
          const color = toHighlightColor(item.color);
          return (
            <li key={item.id}>
              <Link href={wordsHref(volume, item.chunk_id)} onClick={(event) => onOpen(event, item.start_chunk_index)}>
                <span className="rd-notes__n">
                  <span className={`rd-notes__chip rd-notes__chip--${color}`} aria-hidden="true" />
                  {COLOR_NAME[color]} · 단락 {verseNumber(item.start_chunk_index)}
                </span>
                <span className="rd-notes__quote">{item.quote}</span>
                {item.note && <span className="rd-notes__memo">{item.note}</span>}
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
