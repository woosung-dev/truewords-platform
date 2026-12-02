"use client";

// /meditate — 네 단계 훈독. 표지(처음·이어하기) → 새김 → 발견 → 적용 → 기도 → 마침. 단계는 이 화면의 상태이고 주소에 싣지 않는다.
// 진행·고른 답·적은 글은 이 기기에만 둔다(progress.ts). 화면 상태가 원본이고 저장은 바뀔 때마다 덮어쓴다 — 저장이 막혀도 화면은 이어진다.
// 화면이 바뀌면 맨 위로 올리고 새 제목(h2)으로 포커스를 옮긴다. 앱 셸이 h1 을 그리므로 제목은 h2 다.
import { LockIcon } from "@phosphor-icons/react/dist/ssr/Lock";
import { ShareIcon } from "@phosphor-icons/react/dist/ssr/Share";
import { WarningCircleIcon } from "@phosphor-icons/react/dist/ssr/WarningCircle";
import Link from "next/link";
import { type ReactNode, type RefObject, useEffect, useId, useMemo, useRef, useState } from "react";
import { HoondokButton, HoondokMascot } from "@/components/hoondok";
import { PathTop } from "@/features/hoondok/path/components/path-top";
import { ChoiceRadioGroup } from "@/features/hoondok/personal/components/choice-row";
import type { AiDailyToday } from "../api";
import {
  closeAt,
  completeStep,
  freshProgress,
  hasProgress,
  nextFrom,
  OWN_CHOICE,
  type Progress,
  parseProgress,
  prayOnly,
  prevFrom,
  readProgressRaw,
  STEP_NUMBERS,
  type Step,
  skipStep,
  start,
  writeProgress,
} from "../progress";
import {
  imagesFor,
  KNUM,
  openDateLabel,
  parseVerses,
  rangeLabel,
  STEP_DESC,
  STEP_MINUTES,
  STEP_NAMES,
  STEP_TITLES,
  stampLabel,
} from "../text";
import { useAiDailyToday } from "../use-ai-daily";
import { MeditateWordSheet, Verses } from "./meditate-word";

type Screen = "cover" | Step | "done";
const LINE_MAX = 500;

export function MeditateFlow() {
  const today = useAiDailyToday();
  if (today.isPending) {
    return (
      <Frame>
        <div className="path-skel" aria-busy="true">
          <span className="wd-skel wd-skel--head" aria-hidden="true" />
          <span className="wd-skel path-skel__choice" aria-hidden="true" />
          <span className="wd-skel path-skel__choice" aria-hidden="true" />
        </div>
      </Frame>
    );
  }
  // 서버 null 만 쉬는 날이다. 네트워크·서버 오류는 다시 시도를 둔다([가정])
  if (today.isError) {
    return (
      <Frame>
        <div className="path-alert md-alert" role="alert">
          <WarningCircleIcon size={20} aria-hidden="true" />
          <span className="path-alert__tx">오늘 훈독을 불러오지 못했어요.</span>
          <HoondokButton variant="line" isSmall className="path-alert__retry" onClick={() => today.refetch()}>
            다시 시도
          </HoondokButton>
        </div>
      </Frame>
    );
  }
  if (!today.data) {
    return (
      <Frame>
        <div className="empty md-empty">
          <HoondokMascot pose="rest" size={96} />
          <h2 className="empty__title">오늘은 쉬는 날이에요</h2>
          <p className="empty__body">네 단계 훈독은 새 말씀이 열리는 날 다시 찾아와요.</p>
          <Link className="btn btn-primary" href="/">
            홈으로
          </Link>
        </div>
      </Frame>
    );
  }
  return <Flow key={today.data.id} content={today.data} />;
}

function Frame({ children, top }: { children: ReactNode; top?: ReactNode }) {
  return (
    <section className="col col--read path md">
      {top ?? (
        <PathTop left={{ label: "닫기", href: "/" }} center={<span className="path-top__t">네 단계 훈독</span>} />
      )}
      {children}
    </section>
  );
}

function Title({
  titleRef,
  id,
  children,
}: {
  titleRef: RefObject<HTMLHeadingElement | null>;
  id?: string;
  children: ReactNode;
}) {
  return (
    <h2 className="md-title" id={id} tabIndex={-1} ref={titleRef}>
      {children}
    </h2>
  );
}

function Flow({ content }: { content: AiDailyToday }) {
  // 데이터가 온 뒤(브라우저)에만 그려지므로 저장소를 첫 상태로 바로 읽어도 서버 렌더와 어긋나지 않는다
  const [progress, setProgress] = useState<Progress>(() => parseProgress(readProgressRaw(content.id)));
  const [screen, setScreen] = useState<Screen>(() => (progress.finished ? "done" : "cover"));
  const [isSaved, setIsSaved] = useState(true);
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const hasMoved = useRef(false);
  const verses = useMemo(
    () => parseVerses(content.source_paragraphs, content.content.key_paragraph, content.content.key_sentence),
    [content],
  );

  useEffect(() => {
    if (!hasMoved.current) return;
    window.scrollTo(0, 0);
    titleRef.current?.focus();
  }, [screen]);

  function save(next: Progress) {
    setProgress(next);
    setIsSaved(writeProgress(content.id, next));
  }

  function go(next: Progress, target: Screen) {
    save(next);
    hasMoved.current = true;
    setScreen(target);
  }

  const toStep = (next: Progress): Screen => (next.finished ? "done" : next.at === 0 ? "cover" : next.at);
  const openSheet = () => setIsSheetOpen(true);
  const sheet = isSheetOpen && (
    <MeditateWordSheet content={content} verses={verses} onClose={() => setIsSheetOpen(false)} />
  );

  if (screen === "cover") {
    return (
      <Frame>
        <Cover
          content={content}
          progress={progress}
          titleRef={titleRef}
          onStart={(short) => go(start(progress, short), 1)}
          onResume={() => go(progress, toStep(progress))}
          onPrayOnly={() => go(prayOnly(progress), 4)}
          onRestart={() => go(freshProgress(), "cover")}
        />
      </Frame>
    );
  }

  if (screen === "done") {
    return (
      <Frame>
        <Done
          content={content}
          progress={progress}
          titleRef={titleRef}
          onOpenWord={openSheet}
          onRestart={() => go(freshProgress(), "cover")}
        />
        {sheet}
      </Frame>
    );
  }

  const step = screen;
  const next = nextFrom(progress, step);
  const prev = prevFrom(progress, step);
  const top = (
    <PathTop
      left={{ label: "닫기", onClick: () => go(closeAt(progress, step), "cover") }}
      center={<Trail progress={progress} step={step} />}
      right={
        step < 4
          ? { label: "건너뛰기", onClick: () => go(skipStep(progress, step), toStep(skipStep(progress, step))) }
          : null
      }
    />
  );

  return (
    <Frame top={top}>
      <p className="md-kicker">
        {STEP_NAMES[step]} · {step}/4
      </p>
      <Title titleRef={titleRef}>{STEP_TITLES[step]}</Title>
      {step === 1 && <StepWord content={content} verses={verses} />}
      {step === 2 && (
        <StepChoose
          kind="find"
          content={content}
          progress={progress}
          isSaved={isSaved}
          onChange={save}
          onOpenWord={openSheet}
        />
      )}
      {step === 3 && (
        <StepChoose
          kind="act"
          content={content}
          progress={progress}
          isSaved={isSaved}
          onChange={save}
          onOpenWord={openSheet}
        />
      )}
      {step === 4 && <StepPray content={content} progress={progress} onChange={save} onOpenWord={openSheet} />}
      <div className="onb-bar md-bar">
        <div className="md-bar__row">
          <HoondokButton
            variant="line"
            onClick={() => (prev ? go({ ...progress, at: prev }, prev) : go(progress, "cover"))}
          >
            이전
          </HoondokButton>
          <HoondokButton
            onClick={() => {
              const done = completeStep(progress, step);
              go(done, toStep(done));
            }}
          >
            {next && step < 4 ? `다음 · ${STEP_NAMES[next]}` : "훈독 마치기"}
          </HoondokButton>
        </div>
      </div>
      {sheet}
    </Frame>
  );
}

/** 단계 머리의 네 점. 색만으로 알리지 않게 현재 단계는 aria-current, 화면 읽기에는 단계 이름이 읽힌다 */
function Trail({ progress, step }: { progress: Progress; step: Step }) {
  return (
    <ol className="md-trail" aria-label="네 단계">
      {STEP_NUMBERS.map((s) => {
        const state =
          s === step ? "now" : progress.skipped.includes(s) ? "skip" : progress.completed.includes(s) ? "done" : "todo";
        return (
          <li key={s} className="md-trail__node" data-s={state} aria-current={s === step ? "step" : undefined}>
            <span className="md-trail__dot" aria-hidden="true" />
            <span className="md-trail__name">{STEP_NAMES[s]}</span>
          </li>
        );
      })}
    </ol>
  );
}

function Cover({
  content,
  progress,
  titleRef,
  onStart,
  onResume,
  onPrayOnly,
  onRestart,
}: {
  content: AiDailyToday;
  progress: Progress;
  titleRef: RefObject<HTMLHeadingElement | null>;
  onStart: (short: boolean) => void;
  onResume: () => void;
  onPrayOnly: () => void;
  onRestart: () => void;
}) {
  const isResume = hasProgress(progress) && !progress.finished && progress.at !== 0;
  const at = progress.at === 0 ? 1 : progress.at;
  const { content: draft } = content;

  function tag(s: Step): string {
    if (isResume && s === at) return "여기서 멈춤";
    if (progress.skipped.includes(s)) return progress.short && (s === 2 || s === 3) ? "짧게 하기에서 빠짐" : "건너뜀";
    if (progress.completed.includes(s)) return "마침";
    return STEP_MINUTES[s];
  }

  return (
    <>
      <p className="md-meta">
        {openDateLabel(content.open_date)} · {rangeLabel(content)} · {progress.short ? "짧게 약 3분" : "네 단계 약 7분"}
      </p>
      <Title titleRef={titleRef}>{draft.title}</Title>
      {draft.opening && (
        // 여는 글은 앱의 안내 문장으로 둔다. 부엉이를 옆에 두면 말하는 것처럼 보여 여기에는 두지 않는다
        <div className="md-guide">
          <p className="md-guide__tx">{draft.opening}</p>
        </div>
      )}
      <ol className="md-path">
        {STEP_NUMBERS.map((s) => (
          <li
            key={s}
            className="md-path__step"
            data-s={
              isResume && s === at
                ? "now"
                : progress.skipped.includes(s)
                  ? "skip"
                  : progress.completed.includes(s)
                    ? "done"
                    : "todo"
            }
          >
            <span className="md-path__num" aria-hidden="true">
              {s}
            </span>
            <span className="md-path__bd">
              <span className="md-path__name">{STEP_NAMES[s]}</span>
              <span className="md-path__desc">{STEP_DESC[s]}</span>
            </span>
            <span className="md-path__tag">{tag(s)}</span>
          </li>
        ))}
      </ol>
      {isResume && (
        <>
          <Traces content={content} progress={progress} />
          <p className="md-resume">
            <b>{STEP_NAMES[at]}</b>에서 멈췄어요. 고른 답과 적은 글은 그대로 있어요.
          </p>
        </>
      )}
      <div className="onb-bar md-bar">
        {isResume ? (
          <>
            <HoondokButton onClick={onResume}>{STEP_NAMES[at]}부터 이어하기</HoondokButton>
            {at < 4 && (
              <HoondokButton variant="line" onClick={onPrayOnly}>
                기도만 하고 마치기 · 약 1분
              </HoondokButton>
            )}
            <HoondokButton variant="ghost" onClick={onRestart}>
              처음부터
            </HoondokButton>
          </>
        ) : (
          <>
            <HoondokButton onClick={() => onStart(false)}>네 단계로 시작 · 약 7분</HoondokButton>
            <HoondokButton variant="line" onClick={() => onStart(true)}>
              짧게 하기 · 새김과 기도만, 약 3분
            </HoondokButton>
          </>
        )}
      </div>
    </>
  );
}

/** 이어하기 표지에 남긴 흔적: 고른 답 · 고른 실천 */
function Traces({ content, progress }: { content: AiDailyToday; progress: Progress }) {
  const { discover_options: findOptions, apply_missions: actOptions } = content.content;
  const label = (choice: number | null, options: readonly string[], own: string) =>
    choice === null ? null : choice === OWN_CHOICE ? own : (options[choice] ?? null);
  const find = label(progress.choice.find, findOptions, "내 말로 적기로 했어요");
  const act = label(progress.choice.act, actOptions, "내 실천을 적기로 했어요");
  if (!find && !act) return null;
  return (
    <dl className="md-traces">
      {find && (
        <div className="md-trace">
          <dt>고른 답</dt>
          <dd>{find}</dd>
        </div>
      )}
      {act && (
        <div className="md-trace">
          <dt>고른 실천</dt>
          <dd>{act}</dd>
        </div>
      )}
    </dl>
  );
}

function StepWord({ content, verses }: { content: AiDailyToday; verses: ReturnType<typeof parseVerses> }) {
  return (
    <>
      <p className="md-lead">소리 내어 천천히 읽어요. 굵은 문장이 오늘 마음에 새길 말씀이에요.</p>
      <Verses verses={verses} />
      <p className="md-src">{content.location_label}</p>
    </>
  );
}

function Explain({
  label,
  note,
  images,
  body,
  grounds,
}: {
  label: string;
  note?: string;
  images?: AiDailyToday["images"];
  body: string;
  grounds?: number[];
}) {
  return (
    <div className="md-ai">
      <p className="md-ai__label">
        {label}
        {note && <span className="md-ai__note">{note}</span>}
      </p>
      {images?.map((image) => (
        <figure key={image.id} className="md-fig">
          {/* 관리자가 올린 그림을 원본 크기 그대로 보인다(next/image 최적화 경로를 거치지 않는다) */}
          {/* biome-ignore lint/performance/noImgElement: 위 주석의 이유(원본 크기 그대로) */}
          <img
            src={image.url}
            width={image.width}
            height={image.height}
            alt={image.caption ?? ""}
            loading="lazy"
            decoding="async"
          />
          {image.caption && <figcaption>{image.caption}</figcaption>}
        </figure>
      ))}
      <p className="md-ai__body">{body}</p>
      {grounds && grounds.length > 0 && <p className="md-ai__src">근거 말씀 {grounds.join("·")}</p>}
    </div>
  );
}

function ReReadButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="md-reread" onClick={onClick}>
      말씀 다시 보기
    </button>
  );
}

const CHOOSE_TEXT = {
  find: {
    label: "해설",
    hint: "하나만 고르면 돼요",
    own: "내 말로 적을래요",
    lineLabel: "한 줄 더 적어 볼까요",
    placeholder: "그래서 나는…",
  },
  act: {
    label: "적용 도움말",
    hint: "하나만 고르면 돼요",
    own: "내 실천을 적을래요",
    lineLabel: "누구에게, 언제?",
    placeholder: "예: 점심에 어머니께 전화",
  },
} as const;

function StepChoose({
  kind,
  content,
  progress,
  isSaved,
  onChange,
  onOpenWord,
}: {
  kind: "find" | "act";
  content: AiDailyToday;
  progress: Progress;
  isSaved: boolean;
  onChange: (next: Progress) => void;
  onOpenWord: () => void;
}) {
  const questionId = useId();
  const lineId = useId();
  const text = CHOOSE_TEXT[kind];
  const draft = content.content;
  const isFind = kind === "find";
  const options = [...(isFind ? draft.discover_options : draft.apply_missions), text.own].map((label, index) => ({
    id: String(index),
    label,
    description: "",
  }));
  const choice = progress.choice[kind];
  const line = progress.lines[kind];

  return (
    <>
      <ReReadButton onClick={onOpenWord} />
      <Explain
        label={text.label}
        images={imagesFor(content.images, isFind ? "s2" : "s3")}
        body={isFind ? draft.discover_explanation : draft.apply_explanation}
        grounds={isFind ? draft.grounds : undefined}
      />
      <h3 className="md-q" id={questionId}>
        {isFind ? draft.discover_question : "오늘 해 볼 작은 실천을 하나 골라요"}
      </h3>
      <p className="md-hint">{text.hint}</p>
      <ChoiceRadioGroup
        className="onb-choices md-opts"
        labelledBy={questionId}
        options={options}
        value={choice === null ? null : String(choice)}
        onChange={(id) =>
          onChange({ ...progress, choice: { ...progress.choice, [kind]: id === null ? null : Number(id) } })
        }
      />
      <label className="md-line__label" htmlFor={lineId}>
        {text.lineLabel} <span>안 적어도 돼요</span>
      </label>
      <textarea
        id={lineId}
        className="md-line"
        rows={3}
        maxLength={LINE_MAX}
        placeholder={text.placeholder}
        value={line}
        onChange={(event) => onChange({ ...progress, lines: { ...progress.lines, [kind]: event.target.value } })}
      />
      {line.trim() !== "" && (
        <p className="md-saved" role="status">
          {isSaved ? "이 기기에 저장했어요" : "이 기기에 저장하지 못했어요. 화면을 닫으면 사라져요"}
        </p>
      )}
    </>
  );
}

function StepPray({
  content,
  progress,
  onChange,
  onOpenWord,
}: {
  content: AiDailyToday;
  progress: Progress;
  onChange: (next: Progress) => void;
  onOpenWord: () => void;
}) {
  return (
    <>
      <ReReadButton onClick={onOpenWord} />
      <Explain label="기도문" note="내 말로 바꿔 드려도 좋아요" body={content.content.prayer} />
      <button
        type="button"
        className="md-prayed"
        aria-pressed={progress.prayed}
        onClick={() => onChange({ ...progress, prayed: !progress.prayed })}
      >
        {progress.prayed ? "기도했어요 · 남겼어요" : "기도했어요"}
      </button>
      <p className="md-private">
        <LockIcon size={16} aria-hidden="true" />
        고른 답과 적은 글은 이 기기에만 남아요. 서버로 보내지 않아요.
      </p>
    </>
  );
}

type ShareState = "idle" | "copied" | "failed";

function Done({
  content,
  progress,
  titleRef,
  onOpenWord,
  onRestart,
}: {
  content: AiDailyToday;
  progress: Progress;
  titleRef: RefObject<HTMLHeadingElement | null>;
  onOpenWord: () => void;
  onRestart: () => void;
}) {
  const [shareState, setShareState] = useState<ShareState>("idle");
  const count = progress.completed.length;
  const skipped = progress.skipped.map((s) => STEP_NAMES[s]);
  const { key_sentence: sentence } = content.content;

  async function share() {
    // 나누는 것은 말씀 문장과 출처뿐이다. 고른 답·적은 글은 싣지 않는다
    const text = `${sentence}\n— ${content.location_label}`;
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ text });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      setShareState("copied");
    } catch {
      setShareState("failed");
    }
  }

  return (
    <div className="md-done">
      <HoondokMascot pose="welcome" size={72} />
      <Title titleRef={titleRef}>
        {count >= 4 ? "네 단계를 모두 걸었어요" : `네 단계 중 ${KNUM[count]} 단계를 걸었어요`}
      </Title>
      <ol className="md-mini" aria-label="오늘 걸은 단계">
        {STEP_NUMBERS.map((s) => (
          <li key={s} className="md-mini__step" data-s={progress.completed.includes(s) ? "done" : "skip"}>
            {progress.completed.includes(s) ? STEP_NAMES[s] : `${STEP_NAMES[s]} · 건너뜀`}
          </li>
        ))}
      </ol>
      {skipped.length > 0 && <p className="md-skipnote">건너뛴 단계: {skipped.join(", ")}</p>}
      <figure className="md-bm">
        <p className="md-bm__date">{stampLabel(content.open_date)} · 오늘 훈독</p>
        <blockquote className="md-bm__q">{sentence}</blockquote>
        <figcaption className="md-bm__src">{content.location_label}</figcaption>
      </figure>
      <HoondokButton onClick={share}>
        <ShareIcon size={18} aria-hidden="true" />
        문장 나누기
      </HoondokButton>
      <p className="md-saved" role="status">
        {shareState === "copied"
          ? "문장을 복사했어요"
          : shareState === "failed"
            ? "복사하지 못했어요. 문장을 길게 눌러 복사해 주세요"
            : ""}
      </p>
      <div className="md-links">
        <button type="button" className="md-reread" onClick={onOpenWord}>
          오늘 말씀 다시 보기
        </button>
        <button type="button" className="md-reread" onClick={onRestart}>
          처음부터 다시
        </button>
        <Link className="md-reread" href="/">
          홈으로
        </Link>
      </div>
    </div>
  );
}
