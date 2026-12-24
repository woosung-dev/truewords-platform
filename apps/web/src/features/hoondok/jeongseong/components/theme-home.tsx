"use client";

// 홈의 정성 조각. 세 낱말 구도: 훈독 = 모두 함께, 책갈피 = 나에게, 정성 = 기간.
// - 하늘 안 정성 칩 "정성 12일째 · 가정을 위해" (ThemeJeongseongChip). 공식 정성과 함께하면 칩은 공식 정성이 먼저다(official-home.tsx)
// - "이번 주 말씀 카드" 한 줄 — 정성 주제로 고른 장, 정성 마지막 날이면 아래에 마치기 줄 (ThemeBookmarkHome).
//   주일에는 그 앞에 지난주 접기 카드, 꽂은 직후에는 한 줄 대신 열린 이번 주 말씀 카드
// - 땅 아래 "마음을 정하고 N일 · 정성 [시작]" 또는 "정성 살펴보기" 한 줄 (ThemeJeongseongRow)
// 진행은 글자로만 말한다. 연속일·남은 날·퍼센트·빠진 날은 쓰지 않는다.
import { ArrowRightIcon } from "@phosphor-icons/react/dist/ssr/ArrowRight";
import { ChevronRight, Heart } from "lucide-react";
import Link from "next/link";
import type { SkySlot } from "@/features/hoondok/sky";
import { onboardingHref } from "@/features/identity/gate";
import { useIsClient } from "@/lib/use-is-client";
import type { CardPublic } from "../../cards/api";
import { HomeBoardFallback } from "../../cards/components/home-board";
import { SundayFold, WeekLineSkeleton, WeeklyBookmarkHome } from "../../weekly/components/week-home";
import { useWeekOpen, WeekOpen } from "../../weekly/components/week-open";
import { dayOfText, formatMonthDay, formatMonthDayWeekday, themeChipLabel, themeLabels } from "../theme-state";
import { useThemeHomeCard, useThemeJeongseong } from "../use-theme";
import { OfficialJeongseongChip, officialChipText } from "./official-home";

export const START_SHEET_HREF = "/?sheet=jeongseong";
/** 홈이 아닌 화면(정원·정성)에서 여는 시작 시트. 그만두면 연 화면으로 돌아간다(theme-sheets.tsx UrlSheets) */
export const START_SHEET_FROM_SCREEN_HREF = `${START_SHEET_HREF}&back=1`;
export const OVERVIEW_HREF = "/jeongseong";
export const CLOSE_HREF = "/jeongseong/close";
/** 공식 정성 마치기 — 같은 화면을 공식 정성 대상으로 연다(page 가 ?official=1 을 읽는다) */
export const OFFICIAL_CLOSE_HREF = `${CLOSE_HREF}?official=1`;

/**
 * 하늘 안 정성 칩. 진행 중이면 "정성 12일째 · 가정을 위해"(주제는 첫 마음 하나), 예정이면 시작일을 말한다.
 * 정성이 없거나 오늘 마쳤으면 그리지 않는다 — 시작 입구는 땅 아래 정성 한 줄이 맡는다.
 * 공식 정성과 함께하면 칩은 공식 정성 글자이고, 누르면 공식 정성과 내 정성이 함께 보인다.
 */
export function ThemeJeongseongChip() {
  const { state, official } = useThemeJeongseong();
  if (!state) return null;
  let text: string | null = null;
  let personal: { title: string; sub: string } | null = null;
  if (state.kind === "active" && !state.isClosed) {
    const label = themeLabels(state.period.topic)[0];
    const first = label ? themeChipLabel(label) : label;
    text = first ? `정성 ${state.day}일째 · ${first}` : `정성 ${state.day}일째`;
    personal = { title: first || "정성", sub: `${state.day}일째 · ${state.period.duration_days}일 정성` };
  } else if (state.kind === "upcoming") {
    text = `정성 예정 · ${formatMonthDay(state.period.started_on)}부터`;
    personal = {
      title: themeChipLabel(themeLabels(state.period.topic)[0] ?? "") || "정성",
      sub: `${formatMonthDay(state.period.started_on)}부터 · ${state.period.duration_days}일 정성`,
    };
  }
  const officialText = officialChipText(official);
  if (official && officialText) {
    return (
      <OfficialJeongseongChip
        official={official}
        text={officialText}
        personal={personal ? { ...personal, href: OVERVIEW_HREF } : null}
      />
    );
  }
  if (!text) return null;
  return (
    <Link className="jt-chip" href={OVERVIEW_HREF}>
      {text}
    </Link>
  );
}

export function ThemeBookmarkHome({ todayCard, serverSlot }: { todayCard: CardPublic | null; serverSlot: SkySlot }) {
  const isClient = useIsClient();
  const { card, active, picked, officialToClose } = useThemeHomeCard(todayCard);
  const { opened } = useWeekOpen();
  const isPending = !isClient || card === undefined || picked.status === "loading";

  // 주일에 지난주를 꽂은 직후: 하늘 아래에 이 장을 크게 연다(나머지 블록은 home.css 가 숨긴다). 장이 없으면 열 것이 없다
  if (opened && card !== null) {
    return <WeekOpen card={isPending ? undefined : card} labels={active ? themeLabels(active.period.topic) : []} />;
  }
  // 지난주 접기 카드는 이번 주 장과 상관없이 지난주(134)만 보고 앞에 둔다
  const fold = <SundayFold sendCard={card ?? todayCard} />;
  if (isPending)
    return (
      <>
        {fold}
        <WeekLineSkeleton />
      </>
    );
  if (!card)
    return (
      <>
        {fold}
        <HomeBoardFallback serverSlot={serverSlot} />
      </>
    );

  // 내 정성도 오늘 끝나면 내 정성 줄이 먼저고, 그것을 마치면 공식 정성 줄이 뜬다(마친 날 감사 계기, DEC-PWA-042).
  // 공식 정성 판단은 위 훅 값을 그대로 쓴다 — 줄 안에서 정성 조회를 새로 붙이면 조회 실패 때 다시 읽기·스켈레톤이 되풀이된다
  const closeHref = active?.isLastDay ? CLOSE_HREF : officialToClose ? OFFICIAL_CLOSE_HREF : null;
  return (
    <>
      {fold}
      <WeeklyBookmarkHome card={card} after={closeHref ? <LastDayLine href={closeHref} /> : null} />
    </>
  );
}

/** 정성 마지막 날 마치기 줄. [가정] 공식 정성도 같은 문구다 — 이름은 마치기 화면에서 보인다 */
function LastDayLine({ href }: { href: string }) {
  return (
    <div className="jt-last">
      <p className="jt-last__t">오늘은 정성을 마치는 날이에요. 오늘 훈독을 마친 뒤 마칠 수 있어요.</p>
      <Link className="btn btn-line jt-last__go" href={href}>
        정성 마치기
        <span className="jt-last__nub" aria-hidden="true">
          <ArrowRightIcon size={18} />
        </span>
      </Link>
    </div>
  );
}

function RowLink({ href, title, sub }: { href: string; title: string; sub: string }) {
  return (
    <Link className="jt-row jt-row--link" href={href} scroll={href === START_SHEET_HREF ? false : undefined}>
      <span className="jt-row__heart">
        <Heart size={21} aria-hidden="true" />
      </span>
      <span className="jt-row__bd">
        <span className="jt-row__t">{title}</span>
        <span className="jt-row__s">{sub}</span>
      </span>
      <ChevronRight size={17} aria-hidden="true" />
    </Link>
  );
}

export function ThemeJeongseongRow() {
  const { state, isLoggedIn, isError } = useThemeJeongseong();
  if (!state) return null;
  let row: React.ReactNode;
  let status = "";
  if (!isLoggedIn) {
    row = (
      <RowLink
        href={onboardingHref(START_SHEET_HREF)}
        title="로그인하고 정성 시작하기"
        sub="기간과 마음을 정해 정성을 드려요"
      />
    );
  } else if (isError) {
    row = <RowLink href={OVERVIEW_HREF} title="내 정성을 불러오지 못했어요" sub="정성 화면에서 다시 확인하기" />;
  } else if (state.kind === "none") {
    row = state.ended ? (
      <RowLink
        href={CLOSE_HREF}
        title="지난 정성을 마쳐요"
        sub={`${themeLabels(state.ended.topic).join(" · ")} · ${state.ended.duration_days}일 정성`}
      />
    ) : (
      <RowLink href={START_SHEET_HREF} title="정성 시작하기" sub="7일 · 21일 · 40일 또는 직접 정하기" />
    );
  } else if (state.kind === "active" && state.isClosed) {
    row = <RowLink href="/garden" title="오늘 정성을 마쳤어요" sub="나의 정원에서 돌아보기" />;
  } else {
    const { period } = state;
    status = state.kind === "upcoming" ? "시작 예정" : dayOfText(period.duration_days, state.day);
    row = (
      <RowLink
        href={OVERVIEW_HREF}
        title={themeLabels(period.topic).join(" · ") || "정성 살펴보기"}
        sub={
          state.kind === "upcoming"
            ? `${formatMonthDayWeekday(period.started_on)}부터 ${period.duration_days}일간`
            : `${formatMonthDay(period.started_on)} 시작 · ${formatMonthDay(period.progress.end_on)}까지`
        }
      />
    );
  }
  return (
    <section className="sect jt-row-sect" aria-label="정성">
      <h2 className="jt-row-sect__k">내 정성{status && <span>{status}</span>}</h2>
      {row}
    </section>
  );
}
