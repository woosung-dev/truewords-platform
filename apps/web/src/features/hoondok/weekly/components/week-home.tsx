"use client";

// SCR-PWA-038 홈 "이번 주 말씀 카드" 한 줄(64px)과 SCR-PWA-039 주일 접기 "정원에 꽂아 두기".
// 한 줄은 /bookmark(이번 주 말씀 카드 상세)로 간다. 받기 전엔 봉투를, 받은 뒤에는 /bookmark 와 같은 사진을 둔다. 덧말은 하나만 붙인다.
// 로그인 사용자의 지난주가 아직 정원에 안 꽂혔으면(주일 아침) 한 줄 대신 지난주 접기 카드(SundayFold)가 하늘 바로 아래에 온다 —
// 이번 주 장이 있든 없든 접기는 지난주(134 last_week)만 보고 그린다. 꽂으면 하늘 아래에 새 이번 주 말씀 카드가 열린다(week-open.tsx).
// 접지 않아도 월요일 05시에는 서버가 꽂힌 것으로 계산한다(QB).
// 접기 카드 아래에는 보내기 인사(DEC-PWA-042) 한 줄 — 인사를 복사하고 화면에 보이는 지난주 책갈피(없을 때만 이번 주 말씀 카드)로 보내기 시트를 연다.
import { ArrowRightIcon } from "@phosphor-icons/react/dist/ssr/ArrowRight";
import Link from "next/link";
import { type ReactNode, useId, useRef } from "react";
import { useCurrentUser } from "@/features/identity/use-current-user";
import type { CardPublic } from "../../cards/api";
import { PhotoCard } from "../../cards/components/photo-card";
import { ShareToast } from "../../cards/components/share-sheet";
import { GreetingSendButton, SUNDAY_GREETING, useGreetingShare } from "../../cards/greeting-share";
import { type CardBackground, defaultBackground, photoSrc } from "../../cards/look";
import { useCardReceipt } from "../../cards/use-cards";
import { weekStartOf } from "../../today";
import { useKstDate } from "../../use-kst-date";
import type { WeeklyBookmarkWeek } from "../api";
import { lineShortLabel, weekLineNote, weekRangeLabel } from "../format";
import { useGuestTodayLine, usePinLastWeek, useWeeklyBookmark } from "../use-weekly";
import { cardBackground, useWeekOpen } from "./week-open";
import { WeekStars } from "./week-stars";

export const WEEK_BOOKMARK_PATH = "/bookmark";

/** 홈 한 줄. 줄 전체가 /bookmark 링크다. 오늘 받았는지는 상세와 같은 기준으로 판정한다 */
export function WeekBookmarkLine({ card, note }: { card: CardPublic; note: string | null }) {
  const { isResolved, isReceived } = useCardReceipt(card.id);
  if (!isResolved) return <WeekLineSkeleton />;
  return (
    <Link className="card wk-line" href={WEEK_BOOKMARK_PATH}>
      {isReceived ? (
        // biome-ignore lint/performance/noImgElement: 상세와 같은 오프라인 사진을 쓴다.
        <img className="wk-line__img" src={photoSrc(defaultBackground(card.id))} alt="" />
      ) : (
        <span className="wk-line__img wk-line__mail" aria-hidden="true">
          <span />
        </span>
      )}
      <span className="wk-line__t">
        <span className="wk-line__k">
          <ArrowRightIcon className="wk-line__caret" size={18} aria-hidden="true" />
          이번 주 말씀 카드{note ? <em> {note}</em> : null}
        </span>
        <span className="wk-line__q">{isReceived ? card.text : "새 말씀이 도착했어요"}</span>
        {!isReceived ? (
          <span className="wk-line__src">봉투 열기</span>
        ) : card.source_label ? (
          <span className="wk-line__src">{card.source_label}</span>
        ) : null}
      </span>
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
      aria-label="이번 주 말씀 카드를 불러오는 중"
    />
  );
}

function LastWeekFold({
  week,
  bg,
  cardRef,
  isFirstPin,
  isPending,
  isError,
  onPin,
  onSend,
}: {
  week: WeeklyBookmarkWeek;
  bg: CardBackground | null;
  cardRef: React.Ref<HTMLElement>;
  isFirstPin: boolean;
  isPending: boolean;
  isError: boolean;
  onPin: () => void;
  onSend: (() => void) | null;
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
      {/* 지난주 사진 카드(출처 줄은 뺀다) 오른쪽에 지난주 별자리 */}
      <div className="wk-fold__row">
        {week.card && bg ? (
          <PhotoCard
            card={week.card}
            bg={bg}
            label="지난주 책갈피 카드"
            className="wk-fold__card"
            refs={{ card: cardRef }}
          />
        ) : null}
        <WeekStars weekStart={week.week_start} starDates={week.star_dates} caption="지난주 별자리" />
      </div>
      {week.lines.length > 0 ? (
        <>
          <p className="wk-fold__t">한 주 동안 엮은 책갈피예요</p>
          <ul className="wk-fold__lines" aria-label="지난주 엮인 줄">
            {week.lines.map((line) => (
              <li key={line.open_date}>
                <span>{lineShortLabel(line.open_date)}</span>
                <p>{line.text}</p>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {/* 꽂아 둔 주가 하나도 없는 사람에게만 버튼 위 한 줄(QC). 접기 카드는 주일에만 보이므로 주일에만 나온다 */}
      {isFirstPin ? <p className="wk-fold__hint">꽂아 두면 이번 주 말씀 카드가 열려요</p> : null}
      <button type="button" className="btn btn-line wk-fold__keep" onClick={onPin} disabled={isPending}>
        정원에 꽂아 두기
      </button>
      {isError ? (
        <p className="wk-fold__err" role="alert">
          꽂아 두지 못했어요. 잠시 뒤 다시 눌러 주세요.
        </p>
      ) : null}
      {onSend ? (
        <p className="wk-fold__send">
          <span>이 말씀이 필요한 사람이 떠오르나요? “{SUNDAY_GREETING}” 한 마디와 함께 보내 보세요.</span>
          <GreetingSendButton className="wk-fold__send-btn" label="보내기" onClick={onSend} />
        </p>
      ) : null}
    </section>
  );
}

/** 로그인 사용자의 지난주가 아직 안 꽂혔는지(주일 아침). 탭을 연 채 주가 바뀌면 지난 응답은 쓰지 않는다 */
function useOpenLastWeek(userId: string | null, today: string) {
  const server = useWeeklyBookmark(userId, today);
  const week = server.data?.this_week.week_start === weekStartOf(today) ? server.data : undefined;
  const last = userId ? week?.last_week : undefined;
  return { week, last, isOpen: Boolean(last && last.basis !== null && !last.pinned) };
}

/**
 * 주일 접기 카드. 지난주가 안 꽂혔을 때만 그린다. sendCard 는 지난주 장이 없을 때 보낼 이번 주 말씀 카드(모르면 null).
 * 꽂으면 사진 카드 자리를 넘겨 정원 탭으로 날리고 하늘 아래 열림으로 바꾼다(WeekOpenProvider).
 */
export function SundayFold({ sendCard }: { sendCard: CardPublic | null }) {
  const today = useKstDate();
  const { user } = useCurrentUser();
  const userId = user?.id ?? null;
  const { week, last, isOpen } = useOpenLastWeek(userId, today);
  const pin = usePinLastWeek(userId, today);
  const greeting = useGreetingShare(userId);
  const { open } = useWeekOpen();
  const cardRef = useRef<HTMLElement>(null);
  const bg = last?.card ? cardBackground(last.card.id) : null;

  const onPin = () => {
    const rect = cardRef.current?.getBoundingClientRect();
    const from = last?.card && bg && rect ? { card: last.card, bg, rect } : null;
    // 꽂으면 접기 카드가 사라지므로 결과는 promise 로 받는다. 실패 안내는 pin.isError 가 맡는다
    pin.mutateAsync().then(
      () => open(from),
      () => {},
    );
  };
  // 보내는 장은 접기 카드에 보이는 지난주 책갈피다. 지난주 장이 없을 때만 이번 주 말씀 카드를 보낸다
  const sendTarget = last?.card ?? sendCard;

  return (
    <>
      {last && isOpen ? (
        <LastWeekFold
          week={last}
          bg={bg}
          cardRef={cardRef}
          isFirstPin={week?.has_pinned_week === false}
          isPending={pin.isPending}
          isError={pin.isError}
          onPin={onPin}
          onSend={sendTarget ? () => greeting.send(sendTarget, SUNDAY_GREETING) : null}
        />
      ) : null}
      {greeting.sheet}
      <ShareToast message={greeting.toast} />
    </>
  );
}

/**
 * 홈 책갈피 자리. card 는 호출자가 고른 이번 주 장(useWeeklyCard)이다. after 는 한 줄 아래에 이어 붙는다(정성 마지막 날 마치기 등).
 * 지난주 접기 카드가 보이는 동안(SundayFold)은 한 줄을 두지 않는다.
 * 오늘 줄: 로그인은 계정 이번 주 엮인 줄(134)에 오늘 날짜가 있는지, 비로그인은 이 탭의 오늘 훈독 임시본을 마쳤는지로 본다.
 */
export function WeeklyBookmarkHome({ card, after }: { card: CardPublic; after?: ReactNode }) {
  const today = useKstDate();
  const { user, isLoading } = useCurrentUser();
  const userId = user?.id ?? null;
  const { week, last, isOpen } = useOpenLastWeek(userId, today);
  const guestLine = useGuestTodayLine(!isLoading && !user);
  const hasTodayLine = userId
    ? Boolean(week?.this_week.lines.some((line) => line.open_date === today))
    : guestLine !== null;
  // [가정] 새 책갈피가 오늘 열림 = 로그인 사용자의 지난주가 오늘 꽂혔다(직접 꽂기·월요일 자동). 첫 주(지난주 없음)·비로그인은 해당 없음
  const openedToday = Boolean(last && last.basis !== null && last.pinned_on === today);

  if (isOpen) return after ? <div className="wk-home">{after}</div> : null;
  return (
    <div className="wk-home">
      <WeekBookmarkLine card={card} note={weekLineNote(hasTodayLine, today, openedToday)} />
      {after}
    </div>
  );
}
