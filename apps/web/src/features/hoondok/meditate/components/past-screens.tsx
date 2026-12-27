"use client";

// 지난 훈독 (/garden/past · /garden/past/[date]). 네 단계를 마친 날의 밑줄·고른 답·적은 글을 본인만 다시 읽는다.
// 목록은 날짜순으로만 두고 수·연속일을 세지 않는다. 비로그인은 내쫓지 않고 로그인 안내만 보여준다(gate.ts 원칙).
// 기록 내용은 화면에만 그린다 — 로그·오류 수집에 싣지 않는다.
import { ChevronRight, Footprints } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { HoondokButton, HoondokMascot } from "@/components/hoondok";
import { onboardingHref } from "@/features/identity/gate";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { useDailyNote } from "../../note/use-notes";
import {
  groupByMonth,
  isOpenDate,
  kindsLabel,
  PAST_PATH,
  pastDayHref,
  pastDayTitle,
  pastRowDate,
  safeRereadHref,
} from "../past";
import { usePastDay, usePastRecords } from "../use-past";

const MEDITATE_HREF = "/meditate";
/** 제목이 비어 있는 날의 행 이름. 말씀 문장을 지어 넣지 않는다 */
const UNTITLED = "네 단계 훈독";

function Loading() {
  return <span className="skeleton gd-skeleton--row" role="status" aria-busy="true" aria-label="기록을 불러오는 중" />;
}

function GuestCard({ returnTo }: { returnTo: string }) {
  return (
    <div className="card">
      <div className="empty gd-empty">
        <span className="empty__ic" aria-hidden="true">
          <Footprints size={28} />
        </span>
        <h2 className="empty__title">로그인하면 지난 훈독을 볼 수 있어요</h2>
        <p className="empty__body">네 단계 훈독을 마친 날의 밑줄과 적은 글은 내 계정에 남아요.</p>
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

function PastEmpty() {
  return (
    <div className="card">
      <div className="empty gd-empty">
        <span className="empty__ic" aria-hidden="true">
          <HoondokMascot pose="reading" size={72} fallback={<Footprints size={28} />} />
        </span>
        <h2 className="empty__title">아직 남은 훈독이 없어요</h2>
        <p className="empty__body">네 단계 훈독을 마치면 그날의 밑줄과 적은 글이 여기에 남아요.</p>
        <p className="gd-cta">
          <Link className="btn btn-line btn--sm" href={MEDITATE_HREF}>
            오늘 훈독 하러 가기
          </Link>
        </p>
      </div>
    </div>
  );
}

export function PastListScreen() {
  const { user, isLoading: isUserLoading } = useCurrentUser();
  const list = usePastRecords(user ?? null);

  if (isUserLoading)
    return (
      <section className="col pt-screen">
        <Loading />
      </section>
    );
  if (!user)
    return (
      <section className="col pt-screen">
        <GuestCard returnTo={PAST_PATH} />
      </section>
    );
  if (list.isPending)
    return (
      <section className="col pt-screen">
        <Loading />
      </section>
    );
  if (list.isError && !list.data)
    return (
      <section className="col pt-screen">
        <ErrorCard onRetry={() => void list.refetch()} />
      </section>
    );

  const items = list.data.pages.flatMap((page) => page.items);
  if (items.length === 0)
    return (
      <section className="col pt-screen">
        <PastEmpty />
      </section>
    );

  return (
    <section className="col pt-screen">
      <p className="pt-lede">네 단계로 걸은 날이 날짜순으로 남아요.</p>
      {groupByMonth(items).map((group) => (
        <div className="sect" key={group.key}>
          <div className="sect__head">
            <h2 className="sect__title">{group.label}</h2>
          </div>
          <ul className="card ps-list pt-list">
            {group.items.map((item) => (
              <li key={item.open_date}>
                <Link className="ps-list__row pt-row" href={pastDayHref(item.open_date)}>
                  <time className="pt-row__date" dateTime={item.open_date}>
                    {pastRowDate(item.open_date)}
                  </time>
                  <span className="fm-entry__bd">
                    <b>{item.headline || UNTITLED}</b>
                    {item.kinds.length > 0 && <span>{kindsLabel(item.kinds)}</span>}
                  </span>
                  <ChevronRight size={20} aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {list.hasNextPage && (
        <p className="gd-cta">
          <HoondokButton
            variant="line"
            isSmall
            isLoading={list.isFetchingNextPage}
            onClick={() => void list.fetchNextPage()}
          >
            더 보기
          </HoondokButton>
        </p>
      )}
      {list.isFetchNextPageError && (
        <p className="pt-more-err" role="status">
          더 불러오지 못했어요. 잠시 뒤 다시 눌러 주세요.
        </p>
      )}
    </section>
  );
}

function DaySection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="sect">
      <div className="sect__head">
        <h3 className="sect__title">{title}</h3>
      </div>
      <div className="card pt-sect">{children}</div>
    </div>
  );
}

function DayNotFound() {
  return (
    <div className="card">
      <div className="empty gd-empty">
        <h2 className="empty__title">이날 남은 훈독이 없어요</h2>
        <p className="empty__body">네 단계 훈독을 마친 날만 여기에 남아요.</p>
        <p className="gd-cta">
          <Link className="btn btn-line btn--sm" href={PAST_PATH}>
            지난 훈독 목록
          </Link>
        </p>
      </div>
    </div>
  );
}

export function PastDayScreen({ date }: { date: string }) {
  const isValid = isOpenDate(date);
  const { user, isLoading: isUserLoading } = useCurrentUser();
  const day = usePastDay(user ?? null, date, isValid);
  // 적용 단계 아래에 적은 "오늘의 한 줄"은 훈독 기록과 따로 저장된다 — 같은 날 것을 함께 보인다. 못 읽으면 그 묶음만 뺀다
  const dailyNote = useDailyNote(user && isValid ? user.id : null, date);

  let body: ReactNode;
  if (!isValid) body = <DayNotFound />;
  else if (isUserLoading) body = <Loading />;
  else if (!user) body = <GuestCard returnTo={pastDayHref(date)} />;
  else if (day.isPending) body = <Loading />;
  else if (day.isError) body = <ErrorCard onRetry={() => void day.refetch()} />;
  else if (!day.data) body = <DayNotFound />;
  else {
    const record = day.data;
    const reread = safeRereadHref(record.reread_href);
    const hasChoice = Boolean(record.choice_label || record.note);
    body = (
      <>
        <header className="pt-day">
          <h2 className="pt-day__title">{pastDayTitle(record.open_date)}</h2>
          {record.headline && <p className="pt-day__headline">{record.headline}</p>}
          {record.source_label && <p className="pt-day__src">{record.source_label}</p>}
        </header>

        {record.underlines.length > 0 && (
          <DaySection title="내가 그은 밑줄">
            <ul className="pt-marks">
              {record.underlines.map((line, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: 같은 문장을 두 번 그을 수 있어 순서가 키다
                <li key={index}>
                  <mark>{line}</mark>
                </li>
              ))}
            </ul>
          </DaySection>
        )}

        {hasChoice && (
          <DaySection title="고른 해설과 적은 한 줄">
            {record.choice_label && <p className="pt-choice">{record.choice_label}</p>}
            {record.note && <p className="pt-text">{record.note}</p>}
          </DaySection>
        )}

        {(record.practice || record.practice_note) && (
          <DaySection title="오늘 해 볼 작은 실천">
            {record.practice && <p className={record.practice_note ? "pt-choice" : "pt-text"}>{record.practice}</p>}
            {record.practice_note && <p className="pt-text">{record.practice_note}</p>}
          </DaySection>
        )}

        {dailyNote.data && (
          <DaySection title="오늘의 한 줄">
            <p className="pt-text">{dailyNote.data}</p>
          </DaySection>
        )}

        {record.prayed && (
          <DaySection title="기도">
            <p className="pt-text">기도했어요</p>
          </DaySection>
        )}

        <p className="notice">고른 답과 적은 글은 내 계정에 저장돼요.</p>
        {reread && (
          <p className="gd-cta">
            <Link className="btn btn-line" href={reread}>
              이날 말씀 다시 보기
            </Link>
          </p>
        )}
      </>
    );
  }

  return <section className="col pt-screen">{body}</section>;
}
