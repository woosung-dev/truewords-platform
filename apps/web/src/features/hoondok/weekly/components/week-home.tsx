"use client";

// SCR-PWA-038 홈 "이번 주 책갈피" 한 줄(64px)과 SCR-PWA-039 주일 접기 "정원에 꽂아 두기".
// 한 줄은 /bookmark(이번 주 책갈피 상세)로 간다. 앞에는 /bookmark 와 같은 사진 썸네일을 둔다. 덧말은 하나만 붙인다.
// 로그인 사용자의 지난주가 아직 정원에 안 꽂혔으면(주일 아침) 한 줄 대신 지난주 접기 카드를 먼저 보인다 — 꽂으면 새 책갈피 줄과 토스트.
// 접지 않아도 월요일 05시에는 서버가 꽂힌 것으로 계산한다(QB).
// 접기 카드 아래에는 보내기 인사(DEC-PWA-042) 한 줄 — 인사를 복사하고 화면에 보이는 지난주 책갈피(없을 때만 이번 주 책갈피)로 보내기 시트를 연다.
import { CaretRightIcon } from "@phosphor-icons/react/dist/ssr/CaretRight";
import Link from "next/link";
import { type ReactNode, useEffect, useId, useState } from "react";
import { useCurrentUser } from "@/features/identity/use-current-user";
import type { CardPublic } from "../../cards/api";
import { ShareToast } from "../../cards/components/share-sheet";
import { GreetingSendButton, SUNDAY_GREETING, useGreetingShare } from "../../cards/greeting-share";
import { defaultBackground, photoSrc } from "../../cards/look";
import { weekStartOf } from "../../today";
import { useKstDate } from "../../use-kst-date";
import type { WeeklyBookmarkWeek } from "../api";
import { lineDateLabel, weekLineNote, weekRangeLabel } from "../format";
import { useGuestTodayLine, usePinLastWeek, useWeeklyBookmark } from "../use-weekly";
import { WeekStars } from "./week-stars";

export const WEEK_BOOKMARK_PATH = "/bookmark";
export const PINNED_TOAST = "정원에 꽂아 두었어요";

/** 홈 한 줄. 줄 전체가 /bookmark 링크다. 썸네일은 /bookmark 카드와 같은 기본 사진이다 */
export function WeekBookmarkLine({ card, note }: { card: CardPublic; note: string | null }) {
  return (
    <Link className="card wk-line" href={WEEK_BOOKMARK_PATH}>
      {/* biome-ignore lint/performance/noImgElement: 크기를 맞춘 public 정적 자산. /_next/image 는 SW 오프라인 대체·CSS 크기를 바꾼다 */}
      <img className="wk-line__img" src={photoSrc(defaultBackground(card.id))} alt="" />
      <span className="wk-line__t">
        <span className="wk-line__k">이번 주 책갈피{note ? <em> {note}</em> : null}</span>
        <span className="wk-line__q">{card.text}</span>
      </span>
      <CaretRightIcon className="wk-line__caret" size={18} aria-hidden="true" />
    </Link>
  );
}

/** 어느 장인지 모르는 동안 같은 높이 자리만 둔다 */
export function WeekLineSkeleton() {
  return (
    <div
      className="card wk-line wk-line--wait"
      role="status"
      aria-busy="true"
      aria-label="이번 주 책갈피를 불러오는 중"
    />
  );
}

function LastWeekFold({
  week,
  isFirstPin,
  isPending,
  isError,
  onPin,
  onSend,
}: {
  week: WeeklyBookmarkWeek;
  isFirstPin: boolean;
  isPending: boolean;
  isError: boolean;
  onPin: () => void;
  onSend: () => void;
}) {
  const titleId = useId();
  return (
    <section className="card wk-fold" aria-labelledby={titleId}>
      <div className="wk-fold__h">
        <h2 className="wk-fold__k" id={titleId}>
          지난주 책갈피
        </h2>
        <span className="wk-fold__d">{weekRangeLabel(week.week_start)}</span>
      </div>
      {week.card ? (
        <>
          <p className="wk-fold__q">{week.card.text}</p>
          <p className="wk-fold__s">{week.card.source_label}</p>
        </>
      ) : null}
      <WeekStars weekStart={week.week_start} starDates={week.star_dates} caption="지난주 별자리" />
      {week.lines.length > 0 ? (
        <>
          <p className="wk-fold__t">한 주 동안 엮은 책갈피예요</p>
          <ul className="wk-fold__lines" aria-label="지난주 엮인 줄">
            {week.lines.map((line) => (
              <li key={line.open_date}>
                <span>{lineDateLabel(line.open_date)}</span>
                <p>{line.text}</p>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {/* 꽂아 둔 주가 하나도 없는 사람에게만 버튼 위 한 줄(QC). 접기 카드는 주일에만 보이므로 주일에만 나온다 */}
      {isFirstPin ? <p className="wk-fold__hint">꽂아 두면 이번 주 책갈피가 열려요</p> : null}
      <button type="button" className="btn btn-line wk-fold__keep" onClick={onPin} disabled={isPending}>
        정원에 꽂아 두기
      </button>
      {isError ? (
        <p className="wk-fold__err" role="alert">
          꽂아 두지 못했어요. 잠시 뒤 다시 눌러 주세요.
        </p>
      ) : null}
      <p className="wk-fold__send">
        <span>이 말씀이 필요한 사람이 떠오르나요? “{SUNDAY_GREETING}” 한 마디와 함께 보내 보세요.</span>
        <GreetingSendButton className="wk-fold__send-btn" label="보내기" onClick={onSend} />
      </p>
    </section>
  );
}

/**
 * 홈 책갈피 자리. card 는 호출자가 고른 이번 주 장(useWeeklyCard)이다. after 는 한 줄 아래에 이어 붙는다(정성 마지막 날 마치기 등).
 * 오늘 줄: 로그인은 계정 이번 주 엮인 줄(134)에 오늘 날짜가 있는지, 비로그인은 이 탭의 오늘 훈독 임시본을 마쳤는지로 본다.
 */
export function WeeklyBookmarkHome({ card, after }: { card: CardPublic; after?: ReactNode }) {
  const today = useKstDate();
  const { user, isLoading } = useCurrentUser();
  const userId = user?.id ?? null;
  const server = useWeeklyBookmark(userId, today);
  const pin = usePinLastWeek(userId, today);
  const guestLine = useGuestTodayLine(!isLoading && !user);
  const greeting = useGreetingShare(userId);
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 2400);
    return () => clearTimeout(timer);
  }, [toast]);

  // 탭을 연 채 주가 바뀌면 지난 응답은 쓰지 않는다
  const week = server.data?.this_week.week_start === weekStartOf(today) ? server.data : undefined;
  const last = userId ? week?.last_week : undefined;
  const hasTodayLine = userId
    ? Boolean(week?.this_week.lines.some((line) => line.open_date === today))
    : guestLine !== null;
  // [가정] 새 책갈피가 오늘 열림 = 로그인 사용자의 지난주가 오늘 꽂혔다(직접 꽂기·월요일 자동). 첫 주(지난주 없음)·비로그인은 해당 없음
  const openedToday = Boolean(last && last.basis !== null && last.pinned_on === today);

  return (
    <div className="wk-home">
      {last && last.basis !== null && !last.pinned ? (
        <LastWeekFold
          week={last}
          isFirstPin={week?.has_pinned_week === false}
          isPending={pin.isPending}
          isError={pin.isError}
          onPin={() => pin.mutate(undefined, { onSuccess: () => setToast(PINNED_TOAST) })}
          // 보내는 장은 접기 카드에 보이는 지난주 책갈피다. 지난주 장이 없을 때만 이번 주 책갈피(card)를 보낸다
          onSend={() => greeting.send(last.card ?? card, SUNDAY_GREETING)}
        />
      ) : (
        <WeekBookmarkLine card={card} note={weekLineNote(hasTodayLine, today, openedToday)} />
      )}
      {after}
      {greeting.sheet}
      <ShareToast message={greeting.toast ?? toast} />
    </div>
  );
}
