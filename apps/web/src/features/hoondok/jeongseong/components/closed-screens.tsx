"use client";

import type { JeongseongClosingItem } from "@truewords/api-client-ts/types";
// 마친 정성 (/garden/jeongseong · /garden/jeongseong/[periodId]). 마친 정성을 본인만 다시 본다(API-HD-098·099).
// 수는 해마다 "N개"만 쓴다 — 합계·연속·완료율은 만들지 않는다. 비로그인은 내쫓지 않고 로그인 안내만 보여준다.
// 마치며 남긴 한 줄·처음 정한 마음은 화면에만 그린다 — 로그·오류 수집에 싣지 않는다.
// 정성은 책갈피를 모으는 기간이 아니라(D13) 예전에 고른 한 장·받은 책갈피(API card·received)는 그리지 않는다.
import { ChevronDown, ChevronRight, Sprout } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { HoondokButton } from "@/components/hoondok";
import { onboardingHref } from "@/features/identity/gate";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { useKstDate } from "../../use-kst-date";
import { CLOSINGS_PATH, closingDetailHref, closingRangeText, groupClosingsByYear, isPeriodId } from "../closed";
import { formatMonthDayWeekday, themeLabels } from "../theme-state";
import { useJeongseongClosing, useJeongseongClosings } from "../use-closings";
import { START_SHEET_FROM_SCREEN_HREF } from "./theme-home";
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
        <p className="empty__body">마친 정성과 남긴 한 줄은 내 계정에 남아요.</p>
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

/** 마친 정성 한 줄 — "N일 정성 · 시작일 ~ 마친 날", 마음, 남긴 한 줄. 목록 화면과 나의 정원이 같이 쓴다. */
export function ClosingRow({ item }: { item: JeongseongClosingItem }) {
  return (
    <li>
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
  );
}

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
          <p className="empty__body">정성을 마치면 여기에 한 줄씩 남아요.</p>
          <p className="gd-cta">
            <Link className="btn btn-line btn--sm" href={START_SHEET_FROM_SCREEN_HREF}>
              정성 시작하기
            </Link>
          </p>
        </div>
      </div>
    );
  else
    body = (
      <>
        <p className="pt-lede">마친 정성이 최근 순으로 남아요.</p>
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
                    <ClosingRow key={item.period_id} item={item} />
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

function DetailSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="sect">
      <div className="sect__head">
        <h3 className="sect__title">{title}</h3>
      </div>
      {children}
    </div>
  );
}

function ClosedNotFound() {
  return (
    <div className="card">
      <div className="empty gd-empty">
        <h2 className="empty__title">마친 정성을 찾지 못했어요</h2>
        <p className="empty__body">마친 정성만 여기에 남아요.</p>
        <p className="gd-cta">
          <Link className="btn btn-line btn--sm" href={CLOSINGS_PATH}>
            마친 정성 목록
          </Link>
        </p>
      </div>
    </div>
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
    body = (
      <>
        <header className="jt-closed-head">
          <h2 className="jt-lede">{closing.duration_days}일 정성</h2>
          <p className="jt-sub">
            {formatMonthDayWeekday(closing.started_on)}에 시작 · {formatMonthDayWeekday(closing.closed_on)}에 마쳤어요
          </p>
        </header>

        <DetailSection title="처음 정한 마음">
          <ThemeLabels labels={themeLabels(closing.topic)} />
          {closing.resolution && <ThemeVow text={closing.resolution} />}
        </DetailSection>

        {closing.note && (
          <DetailSection title="마치며 남긴 한 줄">
            <ThemeVow text={closing.note} />
          </DetailSection>
        )}
      </>
    );
  }

  return <section className="col jt-screen">{body}</section>;
}
