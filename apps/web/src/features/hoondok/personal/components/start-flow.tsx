"use client";

import { ArrowLeft, ArrowRight, BookOpen, Clock3, Heart, House, LockKeyhole, Sprout, Sun, Users } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { HOONDOK_LOGO } from "../../pwa";
import { flushPersonal } from "../account-personal";
import {
  INTEREST_GROUPS,
  interestLabel,
  interestOption,
  MAX_MOODS,
  MOOD_OPTIONS,
  moodLabel,
  READING_LENGTH_OPTIONS,
  READING_TIME_OPTIONS,
  toggleMood,
} from "../options";
import { firstWordTitle } from "../pick";
import { type PersonalAnswers, parseAnswers } from "../storage";
import { useFlowDraft, useStepHistory, writeFlowDraft } from "../tab-flow";
import { usePersonalAnswers, usePersonalCard, usePersonalLoaded } from "../use-personal";
import { ChoiceRadioGroup, ChoiceRow } from "./choice-row";
import { FirstWordBody, FirstWordReason } from "./first-word";
import { ReadingScene } from "./reading-scene";

const questions = [
  {
    title: "어떤 말씀을 자주 펼치고 싶으세요?",
    help: "관심 있는 주제를 하나 이상 골라 주세요. 여러 개 골라도 좋아요.",
  },
  {
    title: "요즘 마음은 어떠세요?",
    help: "지금 마음에 가까운 말을 두 개까지 골라 주세요. 첫 말씀을 고를 때 참고할게요.",
  },
  {
    title: "언제, 얼마나 읽고 싶으세요?",
    help: "편한 시간대와 길이를 기록해 두세요. 알림이나 훈독 분량은 바뀌지 않아요.",
  },
];
const TOPICS = 1;
const MOODS = 2;
const READING = 3;
const RESULT = questions.length + 1;
/** 고르는 중인 답의 탭 임시본 이름(tab-flow.ts) */
const FLOW = "start";
const groupIcons = new Map<string, typeof House>([
  ["family", House],
  ["heaven", Sun],
  ["faith", Sprout],
  ["world", Users],
] as const);

function Brand() {
  return (
    <div className="start-brand">
      {/* biome-ignore lint/performance/noImgElement: 앱 공통 정적 로고 */}
      <img src={HOONDOK_LOGO} alt="" width={32} height={32} />
      훈독
    </div>
  );
}

function Topics({ selected, onChange }: { selected: string[]; onChange: (next: string[]) => void }) {
  const [details, setDetails] = useState(false);
  return (
    <>
      {INTEREST_GROUPS.map((group, index) => {
        const Icon = groupIcons.get(group.id) ?? BookOpen;
        return (
          <section key={group.id} aria-labelledby={group.id} className="start-group">
            <div className="start-options">
              <h3 id={group.id}>
                <Icon size={20} aria-hidden="true" />
                {group.title}
              </h3>
              {index === 0 && (
                <button
                  type="button"
                  className="onb-text-btn"
                  aria-pressed={details}
                  onClick={() => setDetails(!details)}
                >
                  <BookOpen size={20} aria-hidden="true" />
                  {details ? "설명 접기" : "주제 설명 보기"}
                </button>
              )}
            </div>
            <div className="start-grid start-topics">
              {[...group.first, ...group.more].map((id) => {
                const option = interestOption(id);
                if (!option) return null;
                const checked = selected.includes(id);
                return (
                  <ChoiceRow
                    key={id}
                    role="checkbox"
                    label={option.label}
                    description={details ? option.description : undefined}
                    isChecked={checked}
                    onSelect={() => onChange(checked ? selected.filter((item) => item !== id) : [...selected, id])}
                  />
                );
              })}
            </div>
          </section>
        );
      })}
    </>
  );
}

function Reading({ draft, update }: { draft: PersonalAnswers; update: (patch: Partial<PersonalAnswers>) => void }) {
  return (
    <>
      <section className="start-group">
        <h3 id="read-when">
          <Clock3 size={20} aria-hidden="true" />
          읽는 때
        </h3>
        <ChoiceRadioGroup
          className="start-grid"
          labelledBy="read-when"
          options={READING_TIME_OPTIONS}
          value={draft.readingTime}
          onChange={(readingTime) => update({ readingTime })}
        />
      </section>
      <section className="start-group">
        <h3 id="read-length">
          <BookOpen size={20} aria-hidden="true" />한 번에 읽는 길이
        </h3>
        <ChoiceRadioGroup
          className="start-grid"
          labelledBy="read-length"
          options={READING_LENGTH_OPTIONS}
          value={draft.readingLength}
          onChange={(readingLength) => update({ readingLength })}
        />
      </section>
    </>
  );
}

function readingSummary(draft: PersonalAnswers) {
  return [
    READING_TIME_OPTIONS.find((o) => o.id === draft.readingTime)?.label,
    READING_LENGTH_OPTIONS.find((o) => o.id === draft.readingLength)?.label,
  ]
    .filter(Boolean)
    .join(" · ");
}

function Result({ draft, name, edit }: { draft: PersonalAnswers; name?: string | null; edit: () => void }) {
  // 첫 말씀은 방금 고른 답으로만 찾고, 주간 책갈피를 바꾸지 않는다.
  const state = usePersonalCard(draft);
  const labels = [...draft.interests.map(interestLabel), ...draft.moods.map(moodLabel), readingSummary(draft)].filter(
    Boolean,
  );
  return (
    <>
      <div className="start-intro">
        <h2 className="onb-title" tabIndex={-1}>
          {state.status === "ready" && state.isFallback ? "오늘 말씀부터 드릴게요" : firstWordTitle(name)}
        </h2>
        <FirstWordReason state={state} />
        <ReadingScene decorative />
      </div>
      <div className="start-content">
        <FirstWordBody state={state} />
        <section className="start-review">
          <div>
            <h3>고르신 답</h3>
            <button className="onb-text-btn" type="button" onClick={edit}>
              답 바꾸기
            </button>
          </div>
          <p>{labels.join(" · ")}</p>
        </section>
        <div className="start-actions">
          <Link href="/" className="btn btn-primary">
            오늘 훈독으로
            <ArrowRight size={20} aria-hidden="true" />
          </Link>
        </div>
      </div>
    </>
  );
}

export function StartFlow() {
  const { user, isLoading, isError, refetch } = useCurrentUser();
  const isSettled = usePersonalLoaded(user?.id);
  // 계정 답은 전체를 교체하므로 처음 읽기 전에 빈 답으로 덮어쓰지 않는다.
  const ready = !isLoading && !isError && isSettled;
  const [attempt, setAttempt] = useState(0);
  const [expiredAttempt, setExpiredAttempt] = useState<number | null>(null);
  useEffect(() => {
    if (ready) return;
    const timer = setTimeout(() => setExpiredAttempt(attempt), 4000);
    return () => clearTimeout(timer);
  }, [ready, attempt]);
  return (
    <StartSteps
      key={user?.id ?? "guest"}
      name={user?.display_name}
      signedIn={!!user}
      ready={ready}
      retry={
        !ready && (expiredAttempt === attempt || isError)
          ? () => {
              setAttempt((n) => n + 1);
              if (isError || !user) void refetch();
              else void flushPersonal(user.id);
            }
          : undefined
      }
    />
  );
}

function StartSteps({
  name,
  signedIn,
  ready,
  retry,
}: {
  name?: string | null;
  signedIn: boolean;
  ready: boolean;
  retry?: () => void;
}) {
  const { answers, save } = usePersonalAnswers();
  const [reached, goTo] = useStepHistory();
  const [edited, setEdited] = useState<PersonalAnswers | null>(null);
  const resumed = useFlowDraft(FLOW, parseAnswers);
  const draft = edited ?? resumed ?? answers;
  // 주제 없이는 다음 질문으로 갈 수 없다 — 임시본이 사라진 채 다시 열렸으면 주제부터 고른다
  const step = draft.interests.length ? reached : Math.min(reached, TOPICS);
  const update = (patch: Partial<PersonalAnswers>) => {
    const next = { ...draft, ...patch };
    setEdited(next);
    writeFlowDraft(FLOW, next);
  };
  const container = useRef<HTMLDivElement>(null);
  const previous = useRef(step);
  useEffect(() => {
    const original = document.title;
    document.title = `${step === 0 ? "시작하기" : step === RESULT ? "첫 말씀" : `질문 ${step} / ${questions.length}`} · 훈독`;
    if (previous.current !== step) {
      window.scrollTo(0, 0);
      container.current?.querySelector("h2")?.focus({ preventScroll: true });
      previous.current = step;
    }
    return () => {
      document.title = original;
    };
  }, [step]);

  const store = (
    <p className="onb-why onb-why--store">
      <LockKeyhole size={20} aria-hidden="true" />
      {signedIn
        ? "고른 답은 내 계정에 저장돼요."
        : "답은 이 기기에 남아요. 새로 가입하거나 이 기기에서 쓰던 계정으로 로그인할 때만 옮겨져요."}
    </p>
  );
  const status =
    !ready &&
    (retry ? (
      <div role="alert">
        이전 답을 확인하지 못했어요.{" "}
        <button type="button" className="onb-text-btn" onClick={retry}>
          다시 시도
        </button>
      </div>
    ) : (
      <p role="status">이전 답을 확인하고 있어요…</p>
    ));
  if (step === 0)
    return (
      <div className="start-flow" data-clarity-mask="true" ref={container}>
        <Brand />
        <div className="start-welcome">
          <ReadingScene decorative />
          <div>
            <h2 className="onb-title" tabIndex={-1}>
              첫 말씀을 함께 골라볼까요?
            </h2>
            <p className="onb-lede">관심 주제만 골라도 첫 말씀을 추천해 드려요.</p>
            <ul>
              <li>
                <BookOpen aria-hidden="true" />
                관심 주제
              </li>
              <li>
                <Heart aria-hidden="true" />
                요즘 마음<span>선택</span>
              </li>
              <li>
                <Clock3 aria-hidden="true" />
                읽는 때와 길이<span>선택</span>
              </li>
            </ul>
            {store}
            {status}
            <button className="btn btn-primary" type="button" disabled={!ready} onClick={() => goTo(TOPICS)}>
              시작하기
              <ArrowRight aria-hidden="true" size={20} />
            </button>
            <Link className="onb-text-btn" href="/">
              질문 없이 시작하기
            </Link>
          </div>
        </div>
      </div>
    );

  function advance(skip = false) {
    if (!ready || !draft.interests.length) return;
    if (step === MOODS && skip) update({ moods: [] });
    if (step === READING) {
      const final = skip ? { ...draft, readingTime: null, readingLength: null } : draft;
      setEdited(final);
      save(final);
      writeFlowDraft(FLOW, null);
    }
    goTo(step + 1);
  }
  const full = draft.moods.length >= MAX_MOODS;
  const count = step === TOPICS ? draft.interests.length : draft.moods.length;
  const summary =
    step === READING
      ? readingSummary(draft) || "선택하지 않아도 돼요"
      : step === MOODS && full
        ? "두 개를 골랐어요. 바꾸려면 하나를 해제해 주세요."
        : count
          ? `${count}개 골랐어요`
          : step === TOPICS
            ? "하나 이상 골라 주세요"
            : "두 개까지 고를 수 있어요";
  return (
    <div className="start-flow" data-clarity-mask="true" ref={container}>
      <div className="start-nav">
        <Brand />
        <button
          type="button"
          className="onb-text-btn"
          aria-label={step === TOPICS ? "처음 화면으로" : "이전 질문"}
          onClick={() => goTo(step - 1)}
        >
          <ArrowLeft size={22} aria-hidden="true" />
        </button>
        {step < RESULT ? (
          <div className="start-progress">
            <progress
              value={step}
              max={questions.length}
              aria-label="질문 진행"
              aria-valuetext={`질문 ${questions.length}개 중 ${step}번째`}
            />
            {step} / {questions.length}
            {step > TOPICS ? " · 선택" : ""}
          </div>
        ) : (
          <span>첫 말씀</span>
        )}
        {step > TOPICS && step < RESULT && (
          <button type="button" className="onb-text-btn" disabled={!ready} onClick={() => advance(true)}>
            건너뛰기
          </button>
        )}
      </div>
      <div className="start-columns">
        {step === RESULT ? (
          <Result draft={draft} name={name} edit={() => goTo(TOPICS)} />
        ) : (
          <>
            <div className="start-intro">
              <h2 className="onb-title" tabIndex={-1}>
                {questions[step - 1].title}
              </h2>
              <p className="onb-lede">{questions[step - 1].help}</p>
              <ReadingScene decorative />
              {store}
            </div>
            <div className="start-content">
              {step === TOPICS && <Topics selected={draft.interests} onChange={(interests) => update({ interests })} />}
              {step === MOODS && (
                <div className="start-grid start-moods">
                  {MOOD_OPTIONS.map((option) => {
                    const checked = draft.moods.includes(option.id);
                    return (
                      <ChoiceRow
                        role="checkbox"
                        key={option.id}
                        label={option.label}
                        isChecked={checked}
                        isDisabled={full && !checked}
                        onSelect={() => update({ moods: toggleMood(draft.moods, option.id) })}
                      />
                    );
                  })}
                </div>
              )}
              {step === READING && <Reading draft={draft} update={update} />}
              <div className="start-actions">
                <div aria-live="polite">{status || summary}</div>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!ready || !draft.interests.length}
                  onClick={() => advance()}
                >
                  {step === READING ? "첫 말씀 보기" : "다음"}
                  <ArrowRight size={20} aria-hidden="true" />
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
