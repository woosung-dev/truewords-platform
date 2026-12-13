// biome-ignore-all lint/performance/noImgElement: 장식·사진은 크기를 맞춘 public 정적 자산이고 CSS 가 크기를 정한다. /_next/image 는 SW 오프라인 대체를 우회한다
"use client";

// 맞춤 첫 말씀 질문 흐름 (/start): 환영 → 질문 1 관심 주제 → 질문 2 요즘 마음 → 첫 말씀.
// 단계는 이 화면의 상태이고 주소에 답을 싣지 않는다. 단계가 바뀌면 새 제목(h2)으로 포커스를 옮기고 document.title 을 고친다.
// 답은 첫 말씀으로 넘어갈 때 계정에 저장한다(API-HD-093). 분석·오류 수집으로 보내지 않는다.
// 비로그인은 질문 대신 로그인 안내를 보고, 로그인 뒤 이 화면으로 돌아온다. 계정 확인 전에는 어느 쪽도 그리지 않는다.
import { ArrowLeft, Lock } from "lucide-react";
import Link from "next/link";
import { type ReactNode, type RefObject, useEffect, useMemo, useRef, useState } from "react";
import { HoondokMascot } from "@/components/hoondok";
import { isHoondokMascotEnabled } from "@/features/hoondok/flag";
import { onboardingHref } from "@/features/identity/gate";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { HOONDOK_LOGO } from "../../pwa";
import { INTEREST_OPTIONS, interestLabel, MAX_MOODS, MOOD_OPTIONS, moodLabel, toggleMood } from "../options";
import { firstWordTitle } from "../pick";
import { START_PATH } from "../start";
import { EMPTY_ANSWERS, type PersonalAnswers } from "../storage";
import { usePersonalAnswers, usePersonalCard } from "../use-personal";
import { ChoiceRow } from "./choice-row";
import { FirstWordBody, FirstWordReason } from "./first-word";

type Step = "welcome" | "interests" | "moods" | "result";

const QUESTION_COUNT = 2;

const DOCUMENT_TITLES: Record<Step, string> = {
  welcome: "시작하기",
  interests: `질문 1 / ${QUESTION_COUNT}`,
  moods: `질문 2 / ${QUESTION_COUNT}`,
  result: "첫 말씀",
};

const PHOTO = "/hoondok/photos/onboarding-sunlit-field.webp";
// 저장 안내 문장은 화면마다 같은 한 문장이다(DESIGN-PLAN §8-8)
const STORE_LINE = "고른 답은 계정에 저장돼요";
const BETA_NOTICE = "독립 운영 베타";
const SAVE_ERROR = "저장하지 못했어요. 연결을 확인하고 다시 눌러 주세요";

type Draft = PersonalAnswers;

function toggle(list: readonly string[], id: string): string[] {
  return list.includes(id) ? list.filter((v) => v !== id) : [...list, id];
}

function Brand() {
  return (
    <div className="onb__brand">
      <img src={HOONDOK_LOGO} alt="" width={32} height={32} />
      훈독
    </div>
  );
}

function StoreLine({ className = "" }: { className?: string }) {
  return (
    <p className={`onb-why onb-why--store ${className}`}>
      <Lock size={20} aria-hidden="true" />
      <span>{STORE_LINE}</span>
    </p>
  );
}

function AsideFoot({ hasStoreLine = true }: { hasStoreLine?: boolean }) {
  return (
    <div className="onb__foot only-pc">
      {hasStoreLine && <StoreLine />}
      <p className="notice">{BETA_NOTICE}</p>
    </div>
  );
}

/** 지금까지 고른 이름(읽기 전용 칩). */
function PickedChips({ labels }: { labels: string[] }) {
  return (
    <ul className="chips">
      {labels.map((label) => (
        <li key={label} className="onb-chip">
          {label}
        </li>
      ))}
    </ul>
  );
}

function pickedLabels(draft: Draft, withMoods: boolean): string[] {
  const interests = draft.interests.map(interestLabel);
  const moods = withMoods ? draft.moods.map(moodLabel) : [];
  return [...interests, ...moods].filter((label): label is string => Boolean(label));
}

type StepHeaderProps = {
  index: 1 | 2;
  onBack: () => void;
  backLabel: string;
  onSkip?: () => void;
};

/** [뒤로 44] [진행 막대 + "1 / 2"] [건너뛰기]. */
function StepHeader({ index, onBack, backLabel, onSkip }: StepHeaderProps) {
  return (
    <div className="onb-step">
      <button type="button" className="onb-step__back" aria-label={backLabel} onClick={onBack}>
        <ArrowLeft size={22} aria-hidden="true" />
      </button>
      <div
        className="onb-step__prog"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={QUESTION_COUNT}
        aria-valuenow={index}
        aria-valuetext={`질문 ${QUESTION_COUNT}개 중 ${index}번째`}
      >
        <span className="onb-step__track">
          <span className="onb-step__fill" style={{ width: `${(index / QUESTION_COUNT) * 100}%` }} />
        </span>
        <span className="onb-step__label" aria-hidden="true">
          {index} / {QUESTION_COUNT}
        </span>
      </div>
      {onSkip ? (
        <button type="button" className="onb-step__skip" onClick={onSkip}>
          건너뛰기
        </button>
      ) : (
        <span />
      )}
    </div>
  );
}

function Title({ titleRef, children }: { titleRef: RefObject<HTMLHeadingElement | null>; children: ReactNode }) {
  return (
    <h2 className="onb-title" tabIndex={-1} ref={titleRef}>
      {children}
    </h2>
  );
}

/** 하단 행동 막대 — 질문 화면 셋이 같은 높이 · 같은 자리에 주 버튼을 둔다. 개수 문구는 바뀔 때마다 읽어 준다. */
function ActionBar({
  count,
  hint,
  isWarn,
  children,
}: {
  count: string;
  hint: string;
  isWarn?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="onb-bar">
      <div className="onb-bar__info">
        <span className="onb-bar__count" aria-live="polite" data-warn={isWarn || undefined}>
          {count}
        </span>
        <span className="onb-bar__hint">{hint}</span>
      </div>
      {children}
    </div>
  );
}

export function StartFlow() {
  const [step, setStep] = useState<Step>("welcome");
  const [draft, setDraft] = useState<Draft>(EMPTY_ANSWERS);
  const [saveError, setSaveError] = useState<string | null>(null);
  const { answers, save, isSaving, isLoggedIn, isLoading } = usePersonalAnswers();
  const { user } = useCurrentUser();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const hasMoved = useRef(false);

  useEffect(() => {
    const previous = document.title;
    return () => {
      document.title = previous;
    };
  }, []);

  useEffect(() => {
    document.title = `${DOCUMENT_TITLES[step]} · 훈독`;
    if (!hasMoved.current) return;
    // 단계 전환은 애니메이션 없이 교체하고 새 제목으로 포커스를 옮긴다(스크린 리더가 새 질문부터 읽는다)
    window.scrollTo(0, 0);
    titleRef.current?.focus();
  }, [step]);

  function go(next: Step) {
    hasMoved.current = true;
    setStep(next);
  }

  function begin() {
    // 계정에 남은 답이 있으면 이어서 고친다
    setDraft({ interests: answers.interests, moods: answers.moods });
    go("interests");
  }

  async function finish(next: Draft) {
    setDraft(next);
    setSaveError(null);
    try {
      await save(next);
    } catch {
      // 저장하지 못하면 질문 2에 머문다 — 첫 말씀을 보여 주고 나서 홈 책갈피가 다르면 혼란스럽다
      setSaveError(SAVE_ERROR);
      return;
    }
    go("result");
  }

  const pickInput = useMemo(() => ({ interests: draft.interests, moods: draft.moods }), [draft.interests, draft.moods]);

  if (isLoading) return <div className="onb onb-welcome" role="status" aria-busy="true" aria-label="불러오는 중" />;

  if (!isLoggedIn) {
    return (
      <div className="onb onb-welcome">
        <div className="onb__aside">
          <div className="onb-welcome__photo">
            <img src={PHOTO} alt="" width={1440} height={960} />
          </div>
        </div>
        <div className="onb__main">
          <div className="onb-welcome__body">
            <Brand />
            <Title titleRef={titleRef}>로그인하면 나에게 맞춘 첫 말씀을 골라 드려요</Title>
            <p className="onb-lede">관심 주제와 요즘 마음을 고르면 첫 말씀과 오늘 훈독에 꽂아 둘 장을 골라 드려요.</p>
            <StoreLine />
            <div className="onb-welcome__cta">
              <Link className="btn btn-primary btn--pc-auto" href={onboardingHref(START_PATH)}>
                로그인하고 시작하기
              </Link>
              <Link className="onb-text-btn" href="/">
                질문 없이 시작하기
              </Link>
            </div>
            <p className="notice">{BETA_NOTICE}</p>
          </div>
        </div>
      </div>
    );
  }

  if (step === "welcome") {
    return (
      <div className="onb onb-welcome">
        <div className="onb__aside">
          <div className="onb-welcome__photo">
            <img src={PHOTO} alt="" width={1440} height={960} />
          </div>
        </div>
        <div className="onb__main">
          <div className="onb-welcome__body">
            <Brand />
            {/* 부엉이는 첫 화면에만 둔다 — 질문 단계·첫 말씀에는 두지 않는다 */}
            <HoondokMascot pose="welcome" size={72} />
            <Title titleRef={titleRef}>먼저 두 가지만 여쭐게요</Title>
            <p className="onb-lede">답에 맞춰 첫 말씀과 오늘 훈독에 꽂아 둘 장을 골라 드려요.</p>
            {isHoondokMascotEnabled() && <p className="onb-why">고른 답은 나의 정원에서 언제든 바꿀 수 있어요.</p>}
            <dl className="onb-asks">
              <div className="onb-asks__row">
                <dt>관심 주제</dt>
                <dd>자주 펼치고 싶은 말씀의 주제</dd>
              </div>
              <div className="onb-asks__row">
                <dt>요즘 마음</dt>
                <dd>지금 마음에 가까운 말, 두 개까지</dd>
              </div>
            </dl>
            <p className="onb-why onb-asks-not">소속 교회와 직분은 묻지 않아요.</p>
            <StoreLine />
            <div className="onb-welcome__cta">
              <button type="button" className="btn btn-primary btn--pc-auto" onClick={begin}>
                시작하기
              </button>
              <Link className="onb-text-btn" href="/">
                질문 없이 시작하기
              </Link>
            </div>
            <p className="notice">{BETA_NOTICE}</p>
          </div>
        </div>
      </div>
    );
  }

  if (step === "interests") {
    const count = draft.interests.length;
    return (
      <div className="onb">
        <div className="onb__aside">
          <Brand />
          <StepHeader index={1} backLabel="처음 화면으로" onBack={() => go("welcome")} />
          <div className="onb__intro">
            <Title titleRef={titleRef}>어떤 말씀을 자주 펼치고 싶으세요?</Title>
            <p className="onb-lede">고른 주제에 맞춰 첫 말씀과 오늘의 책갈피를 꽂아 둘게요.</p>
          </div>
          <div className="onb__pic only-pc">
            <img src={PHOTO} alt="" width={1440} height={960} loading="lazy" />
          </div>
          <AsideFoot />
        </div>
        <div className="onb__main">
          <div className="onb-choices onb-choices--pc-two" role="group" aria-label="관심 주제">
            {INTEREST_OPTIONS.map((option) => (
              <ChoiceRow
                key={option.id}
                role="checkbox"
                isChecked={draft.interests.includes(option.id)}
                label={option.label}
                description={option.description}
                onSelect={() => setDraft((d) => ({ ...d, interests: toggle(d.interests, option.id) }))}
              />
            ))}
          </div>
          <StoreLine className="only-m" />
          <div className="onb__spacer" />
          <ActionBar
            count={count === 0 ? "하나 이상 고르면 넘어갈 수 있어요" : `${count}개 골랐어요`}
            hint="여러 개 골라도 돼요"
          >
            <button type="button" className="btn btn-primary" disabled={count === 0} onClick={() => go("moods")}>
              다음
            </button>
          </ActionBar>
        </div>
      </div>
    );
  }

  if (step === "moods") {
    const limited = draft.moods.length;
    const isAtLimit = limited >= MAX_MOODS;
    const setMood = (id: string) => setDraft((d) => ({ ...d, moods: toggleMood(d.moods, id) }));
    return (
      <div className="onb">
        <div className="onb__aside">
          <Brand />
          <StepHeader
            index={2}
            backLabel="이전 질문"
            onBack={() => go("interests")}
            // 건너뛰면 이 질문의 답만 비우고 첫 말씀으로 간다
            onSkip={() => void finish({ ...draft, moods: [] })}
          />
          <div className="onb__intro">
            <Title titleRef={titleRef}>요즘 마음은 어떠세요?</Title>
            <p className="onb-lede">
              지금 마음에 가까운 말을 두 개까지 골라 주세요. 그 마음에 닿는 단락을 먼저 보여 드려요.
            </p>
          </div>
          <section className="onb-picked only-pc" aria-labelledby="onb-sofar-2">
            <div className="onb-picked__h">
              <h3 id="onb-sofar-2">지금까지 고르신 답</h3>
            </div>
            <PickedChips labels={pickedLabels(draft, false)} />
          </section>
          <AsideFoot />
        </div>
        <div className="onb__main">
          <div className="onb-choices onb-choices--md-two" role="group" aria-label="요즘 마음">
            {MOOD_OPTIONS.map((option) => {
              const isChecked = draft.moods.includes(option.id);
              return (
                <ChoiceRow
                  key={option.id}
                  role="checkbox"
                  isChecked={isChecked}
                  isDisabled={isAtLimit && !isChecked}
                  label={option.label}
                  onSelect={() => setMood(option.id)}
                />
              );
            })}
          </div>
          <StoreLine className="only-m" />
          <div className="onb__spacer" />
          <ActionBar
            count={
              saveError ??
              (isAtLimit
                ? "두 개까지 고를 수 있어요"
                : limited === 0
                  ? "고르지 않아도 넘어갈 수 있어요"
                  : `${limited}개 골랐어요`)
            }
            hint={isAtLimit ? "하나를 풀면 다른 것을 고를 수 있어요" : "두 개까지"}
            isWarn={isAtLimit || saveError !== null}
          >
            <button type="button" className="btn btn-primary" disabled={isSaving} onClick={() => void finish(draft)}>
              첫 말씀 보기
            </button>
          </ActionBar>
        </div>
      </div>
    );
  }

  return (
    <ResultStep
      titleRef={titleRef}
      input={pickInput}
      name={user?.display_name}
      labels={pickedLabels(draft, true)}
      onBack={() => go("moods")}
      onEdit={() => go("interests")}
    />
  );
}

function ResultStep({
  titleRef,
  input,
  name,
  labels,
  onBack,
  onEdit,
}: {
  titleRef: RefObject<HTMLHeadingElement | null>;
  input: PersonalAnswers;
  name: string | null | undefined;
  labels: string[];
  onBack: () => void;
  onEdit: () => void;
}) {
  const state = usePersonalCard(input);
  // 겹치는 장이 없어 오늘 편성 카드로 돌아갔으면 "고른" 말씀이라고 부르지 않는다
  const title = state.status === "ready" && state.isFallback ? "오늘 말씀부터 드릴게요" : firstWordTitle(name);
  const picked = (id: string) => (
    <section className="onb-picked" aria-labelledby={id}>
      <div className="onb-picked__h">
        <h3 id={id}>고르신 답</h3>
        <button type="button" className="onb-text-btn onb-text-btn--accent" onClick={onEdit}>
          답 바꾸기
        </button>
      </div>
      {labels.length > 0 ? <PickedChips labels={labels} /> : <p className="onb-why">고르신 답이 없어요</p>}
    </section>
  );
  return (
    <div className="onb onb-result">
      <div className="onb__aside">
        <Brand />
        <div className="onb-step">
          <button type="button" className="onb-step__back" aria-label="이전 질문" onClick={onBack}>
            <ArrowLeft size={22} aria-hidden="true" />
          </button>
          <span className="onb-step__label">첫 말씀</span>
          <span />
        </div>
        <div className="onb__intro">
          <Title titleRef={titleRef}>{title}</Title>
          <FirstWordReason state={state} />
        </div>
        <div className="only-pc">{picked("onb-picked-pc")}</div>
        <AsideFoot hasStoreLine={false} />
      </div>
      <div className="onb__main">
        <FirstWordBody state={state} />
        <div className="only-m">
          {picked("onb-picked-m")}
          <StoreLine />
        </div>
        <div className="onb__spacer" />
        <ActionBar count="매일 이런 장이 홈에 꽂혀요" hint="">
          <Link className="btn btn-line" href="/">
            오늘 훈독으로
          </Link>
        </ActionBar>
      </div>
    </div>
  );
}
