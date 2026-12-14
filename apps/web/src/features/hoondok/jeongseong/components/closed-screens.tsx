"use client";

// 마친 정성 (/garden/jeongseong · /garden/jeongseong/[periodId]). 맺은 정성을 본인만 다시 본다(API-HD-098·099).
// 수는 해마다 "N개"만 쓴다 — 합계·연속·완료율은 만들지 않는다. 비로그인은 내쫓지 않고 로그인 안내만 보여준다.
// 맺으며 남긴 한 줄·처음 정한 마음은 화면에만 그린다 — 로그·오류 수집에 싣지 않는다.
import { ChevronDown, ChevronRight, Sprout } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { HoondokButton } from "@/components/hoondok";
import { onboardingHref } from "@/features/identity/gate";
import { useCurrentUser } from "@/features/identity/use-current-user";
import type { CardReceiptItem } from "../../cards/api";
import { bookName } from "../../cards/components/book";
import { cardWordsHref } from "../../cards/share";
import { useKstDate } from "../../use-kst-date";
import { CLOSINGS_PATH, closingDetailHref, closingRangeText, groupClosingsByYear, isPeriodId } from "../closed";
import { formatMonthDay } from "../format";
import { formatMonthDayWeekday, themeLabels } from "../theme-state";
import { useJeongseongClosing, useJeongseongClosings } from "../use-closings";
import { START_SHEET_HREF } from "./theme-home";
import { ThemeLabels, ThemeVow } from "./theme-parts";

function Loading() {
  return <span className="skeleton gd-skeleton--row" role="status" aria-busy="true" aria-label="기록을 불러오는 중" />;
}

function GuestCard({ returnTo }: { returnTo: string }) {
  return (
    <div className="card">
      <div className="empty gd-empty">
        <span className="empty__ic" aria-hidden="true">
          <Sprout size={28} />
        </span>
        <h2 className="empty__title">로그인하면 마친 정성을 볼 수 있어요</h2>
        <p className="empty__body">맺은 정성과 남긴 한 줄은 내 계정에 남아요.</p>
        <p className="gd-cta">
          <Link className="btn btn-primary" href={onboardingHref(returnTo)}>
            시작하기
          </Link>
        </p>
      </div>
    </div>
  );
}

function ErrorCard({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="card">
      <div className="empty gd-empty" role="status">
        <h2 className="empty__title">기록을 불러오지 못했어요</h2>
        <p className="empty__body">잠시 뒤 다시 시도해 주세요.</p>
        <p className="gd-cta">
          <HoondokButton variant="line" isSmall onClick={onRetry}>
            다시 시도
          </HoondokButton>
        </p>
      </div>
    </div>
  );
}

// ---------- 목록 ----------

export function ClosedListScreen() {
  const today = useKstDate();
  const { user, isLoading: isUserLoading } = useCurrentUser();
  const list = useJeongseongClosings(user);
  // 펼친 해 — 처음에는 올해만 펼친다(groupClosingsByYear 의 isOpenByDefault). 누른 해만 여기에 뒤집어 둔다
  const [toggled, setToggled] = useState<ReadonlySet<number>>(new Set());

  let body: ReactNode;
  if (isUserLoading) body = <Loading />;
  else if (!user) body = <GuestCard returnTo={CLOSINGS_PATH} />;
  else if (list.isPending) body = <Loading />;
  else if (list.isError) body = <ErrorCard onRetry={() => void list.refetch()} />;
  else if (list.data.length === 0)
    body = (
      <div className="card">
        <div className="empty gd-empty">
          <p className="empty__body">정성을 맺으면 여기에 한 줄씩 남아요.</p>
          <p className="gd-cta">
            <Link className="btn btn-line btn--sm" href={START_SHEET_HREF}>
              정성 시작하기
            </Link>
          </p>
        </div>
      </div>
    );
  else
    body = (
      <>
        <p className="pt-lede">맺은 정성이 최근 순으로 남아요. 나만 볼 수 있어요.</p>
        {groupClosingsByYear(list.data, today).map((group) => {
          const isOpen = group.isOpenByDefault !== toggled.has(group.year);
          const listId = `jt-year-${group.year}`;
          return (
            <div className="sect" key={group.year}>
              <button
                type="button"
                className="jt-year"
                aria-expanded={isOpen}
                aria-controls={listId}
                onClick={() =>
                  setToggled((prev) => {
                    const next = new Set(prev);
                    if (next.has(group.year)) next.delete(group.year);
                    else next.add(group.year);
                    return next;
                  })
                }
              >
                <span className="jt-year__t">{group.year}년</span>
                <span className="jt-year__n">{group.items.length}개</span>
                <ChevronDown size={20} aria-hidden="true" className="jt-year__ic" />
              </button>
              {isOpen && (
                <ul className="card jt-list jt-closed" id={listId}>
                  {group.items.map((item) => (
                    <li key={item.period_id}>
                      <Link className="jt-row jt-row--link" href={closingDetailHref(item.period_id)}>
                        <span className="jt-row__bd">
                          <span className="jt-row__s">
                            {item.duration_days}일 정성 · {closingRangeText(item.started_on, item.ended_on)}
                          </span>
                          <span className="jt-row__t jt-row__topic">{themeLabels(item.topic).join(" · ")}</span>
                          {item.note && <span className="jt-row__s jt-row__note">“{item.note}”</span>}
                        </span>
                        <ChevronRight size={20} aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </>
    );

  return <section className="col jt-screen">{body}</section>;
}

// ---------- 상세 ----------

function DetailSection({ title, meta, children }: { title: string; meta?: string; children: ReactNode }) {
  return (
    <div className="sect">
      <div className="sect__head">
        <h3 className="sect__title">{title}</h3>
        {meta && <span className="sect__meta">{meta}</span>}
      </div>
      {children}
    </div>
  );
}

function ClosedNotFound() {
  return (
    <div className="card">
      <div className="empty gd-empty">
        <h2 className="empty__title">맺은 정성을 찾지 못했어요</h2>
        <p className="empty__body">맺은 정성만 여기에 남아요.</p>
        <p className="gd-cta">
          <Link className="btn btn-line btn--sm" href={CLOSINGS_PATH}>
            마친 정성 목록
          </Link>
        </p>
      </div>
    </div>
  );
}

function ReceivedRow({ item, isPicked }: { item: CardReceiptItem; isPicked: boolean }) {
  return (
    <li className="jt-ritem">
      <span className="jt-ritem__mark" aria-hidden="true" />
      <div>
        {isPicked && <span className="badge badge--accent jt-ritem__badge">고른 한 장</span>}
        <p className="jt-ritem__q">{item.card.text}</p>
        <p className="jt-ritem__s">
          {bookName(item.card)} · {formatMonthDay(item.received_on)}에 받음
        </p>
      </div>
    </li>
  );
}

export function ClosedDetailScreen({ periodId }: { periodId: string }) {
  const isValid = isPeriodId(periodId);
  const { user, isLoading: isUserLoading } = useCurrentUser();
  const detail = useJeongseongClosing(user, periodId, isValid);

  let body: ReactNode;
  if (!isValid) body = <ClosedNotFound />;
  else if (isUserLoading) body = <Loading />;
  else if (!user) body = <GuestCard returnTo={closingDetailHref(periodId)} />;
  else if (detail.isPending) body = <Loading />;
  else if (detail.isError) body = <ErrorCard onRetry={() => void detail.refetch()} />;
  else if (!detail.data) body = <ClosedNotFound />;
  else {
    const closing = detail.data;
    const picked = closing.card;
    body = (
      <>
        <header className="jt-closed-head">
          <h2 className="jt-lede">{closing.duration_days}일 정성</h2>
          <p className="jt-sub">
            {formatMonthDayWeekday(closing.started_on)}에 시작 · {formatMonthDayWeekday(closing.closed_on)}에 맺었어요
          </p>
        </header>

        <DetailSection title="처음 정한 마음">
          <ThemeLabels labels={themeLabels(closing.topic)} />
          {closing.resolution && <ThemeVow text={closing.resolution} />}
        </DetailSection>

        {closing.note && (
          <DetailSection title="맺으며 남긴 한 줄">
            <ThemeVow text={closing.note} caption="나만 봐요" />
          </DetailSection>
        )}

        {picked && (
          <DetailSection title="고른 한 장">
            <div className="card jt-pick">
              <p className="jt-pick__q">{picked.card.text}</p>
              <p className="jt-pick__s">
                {bookName(picked.card)} · {formatMonthDay(picked.received_on)}에 받음 ·{" "}
                {closing.way === "share" ? "한 사람에게 건넴" : "나에게 보관"}
              </p>
              {picked.card.can_read_full_text && (
                <Link className="btn btn-line btn--sm jt-pick__go" href={cardWordsHref(picked.card)}>
                  원문에서 읽기
                </Link>
              )}
            </div>
          </DetailSection>
        )}

        {closing.received.length > 0 && (
          <DetailSection title="이 정성으로 받은 책갈피" meta="받은 날 순">
            <div className="card jt-list">
              <ul className="jt-rlist">
                {closing.received.map((item) => (
                  <ReceivedRow
                    key={`${item.card.id}:${item.received_on}`}
                    item={item}
                    isPicked={item.card.id === picked?.card.id}
                  />
                ))}
              </ul>
            </div>
          </DetailSection>
        )}
      </>
    );
  }

  return <section className="col jt-screen">{body}</section>;
}
