"use client";

// 방향 C 홈 조각 (NEXT_PUBLIC_HOONDOK_JEONGSEONG_THEME). 세 낱말 구도: 훈독 = 모두 함께, 책갈피 = 나에게, 정성 = 기간.
// - 하늘 안 "요즘 마음 · ○○ [바꾸기]" 한 줄 (ThemeMoodLine). 비로그인은 고르기 대신 "로그인하고 고르기"
// - 비로그인 판은 그날 공통 책갈피 한 장 + 로그인 안내 한 줄이다 (관심 주제·요즘 마음은 계정에 저장, API-HD-093)
// - 지평선의 "나의 책갈피" 판 — 정성 중이면 "정성 · N일 중 M일째" 와 정성 주제 까닭·내가 쓴 한 줄 (ThemeBookmarkHome)
// - 땅 아래 "마음을 정하고 N일 · 정성 [시작]" 또는 "정성 살펴보기" 한 줄 (ThemeJeongseongRow)
// 진행은 글자로만 말한다. 연속일·남은 날·퍼센트·빠진 날은 쓰지 않는다.
import { ArrowRightIcon } from "@phosphor-icons/react/dist/ssr/ArrowRight";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import type { SkySlot } from "@/features/hoondok/sky";
import { onboardingHref } from "@/features/identity/gate";
import type { CardPublic } from "../../cards/api";
import {
  type BoardTheme,
  HomeBoardFallback,
  HomeBoardSkeleton,
  HomeBookmarkBoard,
} from "../../cards/components/home-board";
import { HomeLoginLine } from "../../personal/components/home-bookmark";
import { moodLabel } from "../../personal/options";
import { FALLBACK_REASON } from "../../personal/pick";
import { hasAnswers } from "../../personal/storage";
import { usePersonalAnswers } from "../../personal/use-personal";
import { dayOfText, formatMonthDayWeekday, themeLabels } from "../theme-state";
import { useThemedCard, useThemeJeongseong } from "../use-theme";
import { ThemeVow } from "./theme-parts";

export const MOOD_SHEET_HREF = "/?sheet=mood";
export const START_SHEET_HREF = "/?sheet=jeongseong";
export const OVERVIEW_HREF = "/jeongseong";
export const CLOSE_HREF = "/jeongseong/close";

/** ‘이름’ 조각만 굵게. 문장 전체는 그대로 읽힌다 */
function ReasonText({ text }: { text: string }) {
  return (
    <>
      {text.split(/(‘[^’]+’)/).map((part, index) =>
        // biome-ignore lint/suspicious/noArrayIndexKey: 문장 조각은 순서가 곧 정체다
        part.startsWith("‘") ? <b key={index}>{part}</b> : <span key={index}>{part}</span>,
      )}
    </>
  );
}

/** 하늘 안 "요즘 마음" 한 줄. 마음은 계정에 있다 — 계정 확인 전에는 빈 자리만 둔다(서버 렌더와 같다) */
export function ThemeMoodLine() {
  const { answers, isLoggedIn, isLoading } = usePersonalAnswers();
  if (isLoading) return <p className="jt-mood" aria-hidden="true" />;
  if (!isLoggedIn)
    return (
      <p className="jt-mood">
        <span>요즘 마음</span>
        {/* 로그인 뒤 홈으로 돌아와 요즘 마음 시트가 열린다 */}
        <Link className="jt-mood__btn" href={onboardingHref(MOOD_SHEET_HREF)} aria-label="로그인하고 요즘 마음 고르기">
          로그인하고 고르기
        </Link>
      </p>
    );
  const names = answers.moods.map(moodLabel).filter((name): name is string => Boolean(name));
  return (
    <p className="jt-mood">
      <span>요즘 마음</span>
      {/* 아직 고르지 않았으면 이름 자리 없이 "요즘 마음 고르기" 한 줄만 둔다 — 좁은 화면에서 두 줄로 넘어가지 않게 */}
      {names.length > 0 && <b>{names.join(" · ")}</b>}
      <Link
        className="jt-mood__btn"
        href={MOOD_SHEET_HREF}
        scroll={false}
        aria-label={names.length > 0 ? "요즘 마음 바꾸기" : "요즘 마음 고르기"}
      >
        {names.length > 0 ? "바꾸기" : "고르기"}
      </Link>
    </p>
  );
}

const BOARD_TITLE = "나의 책갈피";
const NO_ANSWER_REASON = "요즘 마음을 고르면 그 마음에 맞춘 장이 꽂혀요";

export function ThemeBookmarkHome({
  todayCard,
  dateLabel,
  serverSlot,
}: {
  todayCard: CardPublic | null;
  dateLabel: string;
  serverSlot: SkySlot;
}) {
  const { state, isLoggedIn } = useThemeJeongseong();
  const { answers } = usePersonalAnswers();
  const active = state?.kind === "active" && !state.isClosed ? state : null;
  // 비로그인은 고르지 않는다 — 카드 목록도 받지 않는다
  const picked = useThemedCard(active ? active.theme : null, state !== null && isLoggedIn);

  if (state === null) return <HomeBoardSkeleton serverSlot={serverSlot} title={BOARD_TITLE} />;
  if (!isLoggedIn) {
    if (!todayCard) return <HomeBoardFallback serverSlot={serverSlot} />;
    return (
      <HomeBookmarkBoard
        key={todayCard.id}
        card={todayCard}
        dateLabel={dateLabel}
        serverSlot={serverSlot}
        footer={<HomeLoginLine />}
      />
    );
  }
  if (picked.status === "loading") return <HomeBoardSkeleton serverSlot={serverSlot} title={BOARD_TITLE} />;

  const card = picked.status === "ready" ? picked.card : todayCard;
  if (!card) return <HomeBoardFallback serverSlot={serverSlot} />;

  const reason =
    picked.status === "error"
      ? FALLBACK_REASON
      : !active && !hasAnswers(answers) && !picked.pick
        ? NO_ANSWER_REASON
        : picked.reason;

  const theme: BoardTheme = active
    ? {
        title: `정성 · ${dayOfText(active.period.duration_days, active.day)}`,
        badge: "나에게",
        why: <ReasonText text={reason} />,
        vow: active.period.resolution ? <ThemeVow text={active.period.resolution} /> : null,
        tone: "jeong",
        after: active.isLastDay ? (
          <div className="jt-last">
            <p className="jt-last__t">오늘은 정성을 맺는 날이에요. 한 장을 꺼낸 뒤 맺어도, 바로 맺어도 돼요.</p>
            <Link className="btn btn-line jt-last__go" href={CLOSE_HREF}>
              정성 맺기
              <span className="jt-last__nub" aria-hidden="true">
                <ArrowRightIcon size={18} />
              </span>
            </Link>
          </div>
        ) : null,
      }
    : { title: BOARD_TITLE, badge: "나에게", why: <ReasonText text={reason} /> };

  return <HomeBookmarkBoard key={card.id} card={card} dateLabel={dateLabel} serverSlot={serverSlot} theme={theme} />;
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
          <p className="jt-row__t">지난 정성을 맺어요</p>
          <p className="jt-row__s">
            {themeLabels(state.ended.topic).join(" · ")} · {state.ended.duration_days}일 정성
          </p>
        </div>
        <Link className="btn btn-line btn--sm" href={CLOSE_HREF}>
          맺기
        </Link>
      </div>
    );
  } else if (state.kind === "none") {
    row = (
      <div className="card jt-row">
        <div className="jt-row__bd">
          <p className="jt-row__t">마음을 정하고 7·21·40일 · 정성</p>
          <p className="jt-row__s">그동안 책갈피가 정한 마음에 맞춰 와요</p>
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
    row = <RowLink href="/garden" title="오늘 정성을 맺었어요" sub="나의 정원에 한 줄로 남았어요" />;
  } else {
    row = (
      <RowLink
        href={OVERVIEW_HREF}
        title="정성 살펴보기"
        sub={`${formatMonthDayWeekday(state.period.started_on)}에 시작 · 받은 책갈피 · 쉬기`}
      />
    );
  }
  return (
    <section className="sect jt-row-sect" aria-label="정성">
      {row}
    </section>
  );
}
