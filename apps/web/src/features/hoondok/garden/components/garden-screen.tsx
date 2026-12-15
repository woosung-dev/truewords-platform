"use client";

import { Bookmark, ChevronRight, Footprints, Highlighter, NotebookPen, Sprout } from "lucide-react";
import Link from "next/link";
// index.ts 의 export 정리는 W4 담당이라 경로를 직접 가리킨다 (PLAN-HD-002 §3.1).
import { HoondokButton, MonthCalendar } from "@/components/hoondok";
import { isHoondokCardsEnabled, isHoondokJeongseongThemeEnabled } from "@/features/hoondok/flag";
import { JeongseongDayBadge, JeongseongProgress } from "@/features/hoondok/jeongseong/components/jeongseong-card";
import { ThemeGardenSections } from "@/features/hoondok/jeongseong/components/theme-screens";
import type { JeongseongPeriodResponse } from "@/features/hoondok/jeongseong-api";
import { PersonalUnsetNote } from "@/features/hoondok/personal/components/garden-entry";
import { DeviceRecordsEntry } from "@/features/hoondok/records/components/device-records";
import { useMonthHistory } from "@/features/hoondok/use-history";
import { useJeongseong } from "@/features/hoondok/use-jeongseong";
import { useSummary } from "@/features/hoondok/use-missions";
import { onboardingHref } from "@/features/identity/gate";
import { useCurrentUser } from "@/features/identity/use-current-user";

// SCR-PWA-014 나의 정원. 쌓인 기록만 둔다: 프로필 → 말씀과 함께한 시간(누적일 + 월 달력 한 카드) → 진행 중인 정성 → 모아 보기.
// 관심사와 마음을 바꾸는 곳은 설정이고, 아직 고르지 않았을 때만 맨 아래 한 줄로 알린다.
// 읽기 화면이므로 비로그인을 자동으로 내쫓지 않고(gate.ts 원칙) 안내 카드만 보여준다.
// 정성 진행은 "N일차"로만 적고 빠진 날 수는 쓰지 않는다 (DEC-PWA-023).
// 모아 보기는 이동 행만 둔다(수를 세지 않는다) — 기록 요청이 실패해도 그대로 보인다.
// 계정(이메일·로그아웃)은 매일 보는 기록과 떨어진 맨 아래에 둔다. 로그아웃하면 이 화면에 머물러 비로그인 카드가 곧 결과 안내가 된다.
const BETA_NOTICE = "독립 운영 베타";
const JEONGSEONG_HREF = "/?sheet=jeongseong";

export type GardenScreenProps = {
  /** 서버가 계산한 KST 월 `YYYY-MM`. 클라이언트가 다시 계산하면 하루 경계(KST 05시)에서 hydration 이 어긋난다 */
  month: string;
  /** 서버가 계산한 KST 오늘 `YYYY-MM-DD` */
  today: string;
};

function GardenNotice() {
  return <p className="notice">{BETA_NOTICE}</p>;
}

/**
 * 불러오는 동안의 자리 지킴. 글자 한 줄이면 데이터가 올 때 통계·달력·정성이 한꺼번에 들어와 화면이 크게 튄다.
 * 높이는 실제 카드(통계 96 · 달력 300 · 정성 120)에 맞춰 잡는다 (DES §1.5 loading).
 */
function GardenSkeleton() {
  return (
    <div className="gd-loading" role="status" aria-busy="true" aria-label="기록을 불러오는 중">
      <span className="skeleton gd-skeleton--stats" />
      <span className="skeleton gd-skeleton--cal" />
      <span className="skeleton gd-skeleton--row" />
    </div>
  );
}

/** 진행 중인 정성 카드. 막대·배지·문구는 홈 카드와 같은 조각이다 — 날짜 기준 일차만 적고 읽은 날 수·퍼센트는 쓰지 않는다. */
function JeongseongSection({ period }: { period: JeongseongPeriodResponse | null }) {
  return (
    <div className="sect">
      <div className="sect__head">
        <h2 className="sect__title">진행 중인 정성</h2>
      </div>
      <div className="card">
        {period ? (
          <>
            <div className="gd-row">
              <b className="gd-row__t">
                {period.duration_days}일 정성 · {period.topic}
              </b>
              <JeongseongDayBadge period={period} />
            </div>
            <JeongseongProgress period={period} />
          </>
        ) : (
          <div className="empty gd-empty">
            <span className="empty__ic" aria-hidden="true">
              <Sprout size={28} />
            </span>
            <h3 className="empty__title">진행 중인 정성이 없어요</h3>
            <p className="empty__body">기간을 정해 두면 여기에서 진행을 볼 수 있어요.</p>
            <p className="gd-cta">
              <Link className="btn btn-line btn--sm" href={JEONGSEONG_HREF}>
                새로 시작
              </Link>
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

/** 모아 보기: 나의 책갈피(플래그) · 지난 훈독 · 나의 기록으로 가는 행 묶음. 수·최근 항목은 싣지 않는다. */
function CollectionsSection() {
  const rows = [
    ...(isHoondokCardsEnabled()
      ? [
          {
            href: "/bookmarks",
            icon: Bookmark,
            title: "나의 책갈피",
            desc: "받은 책갈피가 책별로 꽂혀 있어요 · 건넨 책갈피도 여기에",
          },
        ]
      : []),
    {
      href: "/garden/past",
      icon: Footprints,
      title: "지난 훈독",
      desc: "네 단계로 걸은 날의 밑줄과 적은 글을 다시 읽어요",
    },
    { href: "/records", icon: Highlighter, title: "나의 기록", desc: "형광펜으로 그은 구절과 노트" },
    { href: "/records/notes", icon: NotebookPen, title: "나의 한 줄", desc: "오늘의 한 줄과 마음 한 장에 적은 글" },
  ];
  return (
    <div className="sect">
      <div className="sect__head">
        <h2 className="sect__title">모아 보기</h2>
      </div>
      <div className="card ps-list">
        {rows.map(({ href, icon: Icon, title, desc }) => (
          <Link key={href} className="ps-list__row" href={href}>
            <Icon size={22} aria-hidden="true" />
            <span className="fm-entry__bd">
              <b>{title}</b>
              <span>{desc}</span>
            </span>
            <ChevronRight size={20} aria-hidden="true" />
          </Link>
        ))}
      </div>
    </div>
  );
}

export function GardenScreen({ month, today }: GardenScreenProps) {
  const { user, isLoading: isUserLoading } = useCurrentUser();
  const isLoggedIn = Boolean(user);
  const summary = useSummary(isLoggedIn);
  const history = useMonthHistory(month, isLoggedIn);
  const jeongseong = useJeongseong(isLoggedIn);
  if (isUserLoading)
    return (
      <section className="col gd-screen">
        <GardenSkeleton />
        <GardenNotice />
      </section>
    );

  if (!user)
    return (
      <section className="col gd-screen">
        <div className="card">
          <div className="empty">
            <span className="empty__ic" aria-hidden="true">
              <Sprout size={28} />
            </span>
            <h2 className="empty__title">로그인하면 훈독 기록과 정성을 볼 수 있어요</h2>
            <p className="empty__body">월 달력 · 진행 중인 정성 · 형광펜과 노트가 여기에 모여요.</p>
            {/* 이 화면의 유일한 행동이라 주 버튼이다 (DES §4 한 화면에 primary 하나) */}
            <p className="gd-cta">
              <Link className="btn btn-primary" href={onboardingHref("/garden")}>
                시작하기
              </Link>
            </p>
          </div>
        </div>
        <DeviceRecordsEntry isGuest />
        <PersonalUnsetNote />
        <GardenNotice />
      </section>
    );

  const stats = summary.data;
  const hasFailed = summary.isError || history.isError || jeongseong.isError;
  const isLoadingData = summary.isPending || history.isPending || jeongseong.isPending || !stats;
  const retry = () => {
    void summary.refetch();
    void history.refetch();
    void jeongseong.refetch();
  };

  return (
    <section className="col gd-screen">
      <div className="gd-profile">
        <span className="gd-profile__av" aria-hidden="true">
          {Array.from(user.display_name.trim())[0] ?? ""}
        </span>
        <b className="gd-profile__name">{user.display_name}</b>
      </div>

      {hasFailed ? (
        <div className="card">
          <div className="empty gd-empty" role="status">
            <h2 className="empty__title">기록을 불러오지 못했어요</h2>
            <p className="empty__body">잠시 뒤 다시 시도해 주세요.</p>
            <p className="gd-cta">
              <HoondokButton variant="line" isSmall onClick={retry}>
                다시 시도
              </HoondokButton>
            </p>
          </div>
        </div>
      ) : isLoadingData ? (
        <GardenSkeleton />
      ) : (
        <>
          <div className="sect">
            <div className="sect__head">
              <h2 className="sect__title">말씀과 함께한 시간</h2>
            </div>
            {/* 누적일과 달력을 한 카드에 둔다. 새 합계는 더하지 않는다 */}
            <div className="card gd-time">
              <div className="stats">
                {/* 연속일(현재·최대)은 싣지 않는다 — 끊기면 처음부터라는 압박으로 읽힌다(브랜드 원칙) */}
                <div>
                  <b className="stats__n">{stats.total_days}</b>
                  <span className="stats__lab">누적일</span>
                </div>
              </div>
              <MonthCalendar month={month} days={history.data?.days ?? []} today={today} isBare />
            </div>
          </div>

          {/* 방향 C 에서는 막대·남은 날 대신 "N일 중 M일째" 한 줄과 마친 정성 줄을 둔다 */}
          {isHoondokCardsEnabled() && isHoondokJeongseongThemeEnabled() ? (
            <ThemeGardenSections />
          ) : (
            <JeongseongSection period={jeongseong.data ?? null} />
          )}
        </>
      )}

      <CollectionsSection />

      <DeviceRecordsEntry />

      <PersonalUnsetNote />

      <GardenNotice />
    </section>
  );
}
