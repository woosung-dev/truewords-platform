"use client";

// 홈의 정성 조각. 세 낱말 구도: 훈독 = 모두 함께, 책갈피 = 나에게, 정성 = 기간.
// - 하늘 안 정성 칩 "정성 12일째 · 가정을 위해" (ThemeJeongseongChip). 공식 정성과 함께하면 칩은 공식 정성이 먼저다(official-home.tsx)
// - 하늘 안 "요즘 마음 [바꾸기]" + 마음 칩 줄 (ThemeMoodLine)
// - "이번 주 책갈피" 한 줄 — 정성 주제로 고른 장, 정성 마지막 날이면 아래에 마치기 줄 (ThemeBookmarkHome)
// - 땅 아래 "마음을 정하고 N일 · 정성 [시작]" 또는 "정성 살펴보기" 한 줄 (ThemeJeongseongRow)
// 진행은 글자로만 말한다. 연속일·남은 날·퍼센트·빠진 날은 쓰지 않는다.
import { ArrowRightIcon } from "@phosphor-icons/react/dist/ssr/ArrowRight";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import type { SkySlot } from "@/features/hoondok/sky";
import { useIsClient } from "@/lib/use-is-client";
import type { CardPublic } from "../../cards/api";
import { HomeBoardFallback } from "../../cards/components/home-board";
import { moodLabel, moodShortLabel } from "../../personal/options";
import { usePersonalAnswers } from "../../personal/use-personal";
import { WeekLineSkeleton, WeeklyBookmarkHome } from "../../weekly/components/week-home";
import { formatMonthDay, formatMonthDayWeekday, themeLabels } from "../theme-state";
import { useThemeHomeCard, useThemeJeongseong } from "../use-theme";
import { OfficialJeongseongChip, officialChipText } from "./official-home";

export const MOOD_SHEET_HREF = "/?sheet=mood";
export const START_SHEET_HREF = "/?sheet=jeongseong";
export const OVERVIEW_HREF = "/jeongseong";
export const CLOSE_HREF = "/jeongseong/close";

/**
 * 하늘 안 정성 칩. 진행 중이면 "정성 12일째 · 가정을 위해"(주제는 첫 마음 하나), 예정이면 시작일을 말한다.
 * 정성이 없거나 오늘 마쳤으면 그리지 않는다 — 시작 입구는 땅 아래 정성 한 줄이 맡는다.
 * 공식 정성과 함께하면 칩은 공식 정성 글자이고, 누르면 공식 정성과 내 정성이 함께 보인다.
 */
export function ThemeJeongseongChip() {
  const { state, official } = useThemeJeongseong();
  if (!state) return null;
  let text: string | null = null;
  let personal: string | null = null;
  if (state.kind === "active" && !state.isClosed) {
    const first = themeLabels(state.period.topic)[0];
    text = first ? `정성 ${state.day}일째 · ${first}` : `정성 ${state.day}일째`;
    personal = `${first ? `${first} ` : ""}${state.day}일째 · ${state.period.duration_days}일 정성`;
  } else if (state.kind === "upcoming") {
    text = `정성 예정 · ${formatMonthDay(state.period.started_on)}부터`;
    personal = `${formatMonthDay(state.period.started_on)}부터 · ${state.period.duration_days}일 정성`;
  }
  const officialText = officialChipText(official);
  if (official && officialText) {
    return (
      <OfficialJeongseongChip
        official={official}
        text={officialText}
        personal={personal ? { text: personal, href: OVERVIEW_HREF } : null}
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

/** 하늘 안 "요즘 마음" 한 줄. 마음은 로그인이면 계정, 아니면 이 기기에 있다 */
export function ThemeMoodLine() {
  const isClient = useIsClient();
  const { answers } = usePersonalAnswers();
  if (!isClient) return <p className="jt-mood" aria-hidden="true" />;
  // 칩은 짧은 이름(긴 문장 둘이면 줄이 세 줄로 부푼다). 화면 읽기는 원래 문장을 읽는다
  const moods = answers.moods
    .map((id) => ({ id, short: moodShortLabel(id), label: moodLabel(id) }))
    .filter((mood): mood is { id: string; short: string; label: string } => Boolean(mood.short && mood.label));
  return (
    <p className="jt-mood">
      <span className="jt-mood__label">요즘 마음</span>
      <Link
        className="jt-mood__btn"
        href={MOOD_SHEET_HREF}
        scroll={false}
        aria-label={moods.length > 0 ? "요즘 마음 바꾸기" : "요즘 마음 고르기"}
      >
        {moods.length > 0 ? "바꾸기" : "고르기"}
      </Link>
      {/* 아직 고르지 않았으면 칩 줄 없이 "요즘 마음 · 고르기" 한 줄만 둔다 */}
      {moods.length > 0 && (
        <span className="jt-mood__chips">
          {moods.map((mood) => (
            <b key={mood.id} className="jt-mood__chip">
              <span aria-hidden="true">{mood.short}</span>
              <span className="sr-only">{mood.label}</span>
            </b>
          ))}
        </span>
      )}
    </p>
  );
}

export function ThemeBookmarkHome({ todayCard, serverSlot }: { todayCard: CardPublic | null; serverSlot: SkySlot }) {
  const isClient = useIsClient();
  const { card, active, picked } = useThemeHomeCard(todayCard);

  if (!isClient || card === undefined || picked.status === "loading") return <WeekLineSkeleton />;
  if (!card) return <HomeBoardFallback serverSlot={serverSlot} />;

  return (
    <WeeklyBookmarkHome
      card={card}
      after={
        active?.isLastDay ? (
          <div className="jt-last">
            <p className="jt-last__t">오늘은 정성을 마치는 날이에요. 책갈피를 본 뒤 마쳐도, 바로 마쳐도 돼요.</p>
            <Link className="btn btn-line jt-last__go" href={CLOSE_HREF}>
              정성 마치기
              <span className="jt-last__nub" aria-hidden="true">
                <ArrowRightIcon size={18} />
              </span>
            </Link>
          </div>
        ) : null
      }
    />
  );
}

function RowLink({ href, title, sub }: { href: string; title: string; sub: string }) {
  return (
    <Link className="card jt-row jt-row--link" href={href}>
      <span className="jt-row__bd">
        <span className="jt-row__t">{title}</span>
        <span className="jt-row__s">{sub}</span>
      </span>
      <ChevronRight size={20} aria-hidden="true" />
    </Link>
  );
}

/** 땅 아래 정성 한 줄. 상태를 모르는 동안은 그리지 않는다(시작 줄과 정성 줄이 번갈아 보이지 않게) */
export function ThemeJeongseongRow() {
  const { state } = useThemeJeongseong();
  if (!state) return null;

  let row: React.ReactNode;
  if (state.kind === "none" && state.ended) {
    row = (
      <div className="card jt-row">
        <div className="jt-row__bd">
          <p className="jt-row__t">지난 정성을 마쳐요</p>
          <p className="jt-row__s">
            {themeLabels(state.ended.topic).join(" · ")} · {state.ended.duration_days}일 정성
          </p>
        </div>
        <Link className="btn btn-line btn--sm" href={CLOSE_HREF}>
          마치기
        </Link>
      </div>
    );
  } else if (state.kind === "none") {
    row = (
      <div className="card jt-row">
        <div className="jt-row__bd">
          <p className="jt-row__t">마음을 정하고 7·21·40일 · 정성</p>
          <p className="jt-row__s">정성 동안 이번 주 책갈피가 이 마음에 맞춰 와요</p>
        </div>
        <Link className="btn btn-line btn--sm" href={START_SHEET_HREF} scroll={false} aria-label="정성 시작하기">
          시작
        </Link>
      </div>
    );
  } else if (state.kind === "upcoming") {
    row = (
      <RowLink
        href={OVERVIEW_HREF}
        title="정성 살펴보기"
        sub={`${formatMonthDayWeekday(state.period.started_on)}부터 시작해요`}
      />
    );
  } else if (state.isClosed) {
    row = <RowLink href="/garden" title="오늘 정성을 마쳤어요" sub="나의 정원에 한 줄로 남았어요" />;
  } else {
    row = (
      <RowLink
        href={OVERVIEW_HREF}
        title="정성 살펴보기"
        sub={`${formatMonthDayWeekday(state.period.started_on)}에 시작 · 그만하기`}
      />
    );
  }
  return (
    <section className="sect jt-row-sect" aria-label="정성">
      {row}
    </section>
  );
}
