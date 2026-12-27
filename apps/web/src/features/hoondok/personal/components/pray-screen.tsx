"use client";

// /pray — 마음 한 장 (기본값 9). ① 마음 고르기 ② 맞춘 말씀 ③ 한 줄 적기 ④ 보내기.
// 보내기는 기존 책갈피 공유 시트로 말씀 카드만 보낸다. 한 줄은 로그인하면 계정에 남기고(API-HD-115),
// 비로그인은 이 탭에만 두었다가 로그인하면 계정으로 넘긴다(note/note-sync.ts).
// 이 화면에서 고른 마음은 저장된 답(질문 흐름·관심사 바꾸기)을 바꾸지 않는다. 그 순간의 마음이라 카드 고르기에만 쓴다.
// 단계는 폰의 뒤로 가기·새로고침과 맞추고, 고른 마음과 적던 글은 마칠 때까지 이 탭에 둔다(tab-flow.ts).
import { Check, Info, Lock } from "lucide-react";
import Link from "next/link";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { type ShareOutcome, ShareSheet, ShareToast } from "../../cards/components/share-sheet";
import { addGuestPray, GUEST_MOVE_TEXT, newNoteId, type SendResult, savePrayNote } from "../../note/note-sync";
import { useNoteSync } from "../../note/use-notes";
import { useKstDate } from "../../use-kst-date";
import { isMoodId, MOOD_OPTIONS } from "../options";
import { FALLBACK_REASON } from "../pick";
import { NOTE_MAX_LENGTH } from "../storage";
import { useFlowDraft, useStepHistory, writeFlowDraft } from "../tab-flow";
import { type PersonalCardState, usePersonalCard } from "../use-personal";
import { FirstWordBody, FirstWordReason } from "./first-word";

const STEPS = ["mood", "card", "note", "share", "done"] as const;
type Step = (typeof STEPS)[number];

const STEP_LABEL: Record<Exclude<Step, "done">, string> = {
  mood: "1 / 4 · 마음",
  card: "2 / 4 · 말씀",
  note: "3 / 4 · 한 줄",
  share: "4 / 4 · 보내기",
};

const SHARE_STATUS: Partial<Record<ShareOutcome, string>> = {
  clipboard: "말씀과 출처·링크를 복사했어요. 대화방에 붙여 넣어 주세요",
  copied: "말씀과 출처·링크를 글로 복사했어요",
  "copy-failed": "복사하지 못했어요. 시트에 보이는 링크를 직접 보내 주세요",
};

const NOTE_DONE: Record<SendResult | "guest" | "sending", string> = {
  sending: "적은 한 줄을 계정에 보내고 있어요.",
  saved: "적은 한 줄은 내 계정에 남았어요.",
  retry: "적은 한 줄은 아직 보내지 못했어요. 연결되면 다시 보내요.",
  failed: "적은 한 줄을 저장하지 못했어요.",
  guest: `적은 한 줄은 지금 연 창에만 있어요. ${GUEST_MOVE_TEXT}`,
};

/** 마치기 전 탭 임시본. saved·savedId 는 이미 저장한 글 — 앞 단계로 돌아왔다 다시 와도 같은 글을 두 번 남기지 않고, 고쳤으면 앞 글을 바꾼다 */
type PrayFlow = { date: string; mood: string | null; text: string; saved: string; savedId?: string };
const FLOW = "pray";

function parseFlow(raw: string): PrayFlow | null {
  try {
    const data: unknown = JSON.parse(raw);
    if (typeof data !== "object" || data === null) return null;
    const { date, mood, text, saved, savedId } = data as Record<string, unknown>;
    if (typeof date !== "string" || typeof text !== "string" || typeof saved !== "string") return null;
    return {
      date,
      mood: typeof mood === "string" && isMoodId(mood) ? mood : null,
      text: text.slice(0, NOTE_MAX_LENGTH),
      saved,
      savedId: typeof savedId === "string" ? savedId : undefined,
    };
  } catch {
    return null;
  }
}

function StepHead({
  step,
  title,
  lede,
  titleRef,
}: {
  step: Exclude<Step, "done">;
  title: string;
  lede?: string;
  titleRef: React.RefObject<HTMLHeadingElement | null>;
}) {
  return (
    <div className="ps-head">
      <p className="ps-head__step">{STEP_LABEL[step]}</p>
      <h2 className="ps-head__t" ref={titleRef} tabIndex={-1}>
        {title}
      </h2>
      {lede && <p className="ps-head__lede">{lede}</p>}
    </div>
  );
}

/** 하단 행동 막대. 보조 행동(글자 버튼)이 있으면 split — 보조는 왼쪽, 주 버튼은 오른쪽 */
function Bar({ children, isSplit = true }: { children: React.ReactNode; isSplit?: boolean }) {
  return <div className={isSplit ? "ps-bar ps-bar--split" : "ps-bar"}>{children}</div>;
}

// 마음 한 장의 0점 폴백 까닭. 질문 흐름(FALLBACK_REASON)과 같은 문장에서 "주제"만 "마음"으로 바꾼다
const PRAY_FALLBACK_REASON = FALLBACK_REASON.replace("고르신 주제에", "고르신 마음에");

function CardStep({
  state,
  titleRef,
}: {
  state: PersonalCardState;
  titleRef: React.RefObject<HTMLHeadingElement | null>;
}) {
  const isFallback = state.status === "ready" && state.isFallback;
  // 겹치는 장이 없어 오늘 편성 카드로 돌아갔으면 "맞춘" 말씀이라고 부르지 않는다(질문 흐름 ResultStep 과 같은 규칙)
  const title = isFallback ? "오늘 말씀부터 드릴게요" : "지금 마음에 맞춘 말씀이에요";
  return (
    <>
      <StepHead step="card" title={title} titleRef={titleRef} />
      {state.status === "ready" && !state.isFallback && <FirstWordReason state={state} />}
      {state.status === "ready" && state.isFallback && state.card && (
        <p className="onb-why onb-result__why">
          <Info size={20} aria-hidden="true" />
          <span>{PRAY_FALLBACK_REASON}</span>
        </p>
      )}
      <FirstWordBody state={state} />
    </>
  );
}

/** 마음 라디오 칩. Tab 은 고른 칩(없으면 첫 칩)에만 멈추고 화살표로 옮기며 고른다(APG radio group, 질문 3 ChoiceRadioGroup 과 같다). */
function MoodRadios({ value, onChange }: { value: string | null; onChange: (id: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const current = MOOD_OPTIONS.findIndex((o) => o.id === value);
  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = current < 0 ? 0 : (current + step + MOOD_OPTIONS.length) % MOOD_OPTIONS.length;
    onChange(MOOD_OPTIONS[next].id);
    ref.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus();
  }
  return (
    <div className="chips" role="radiogroup" aria-label="지금 마음" ref={ref} onKeyDown={handleKeyDown}>
      {MOOD_OPTIONS.map((o, index) => {
        const isOn = value === o.id;
        return (
          // biome-ignore lint/a11y/useSemanticElements: 버튼 모양 선택지에 radio 역할만 준다. input[type=radio] 로 바꾸면 선택지 컴포넌트를 새로 짜야 한다
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={isOn}
            tabIndex={index === Math.max(current, 0) ? 0 : -1}
            className="chip-btn ps-chip"
            onClick={() => onChange(o.id)}
          >
            {isOn && <Check size={18} aria-hidden="true" />}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** 보내기 단계. 시트가 열린 채 앞 단계로 돌아가면 시트와 안내도 함께 사라진다 */
function ShareStep({
  state,
  onFinish,
  titleRef,
}: {
  state: PersonalCardState;
  onFinish: () => void;
  titleRef: React.RefObject<HTMLHeadingElement | null>;
}) {
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const card = state.status === "ready" ? state.card : null;
  // 토스트가 시트 아래쪽 버튼을 계속 가리지 않게 잠시 뒤 지운다(useShareFlow 와 같은 시간)
  useEffect(() => {
    if (!status) return;
    const timer = setTimeout(() => setStatus(null), 2400);
    return () => clearTimeout(timer);
  }, [status]);

  function handleShareDone(outcome: ShareOutcome) {
    if (outcome === "file" || outcome === "link" || outcome === "kakao") onFinish();
    else setStatus(SHARE_STATUS[outcome] ?? null);
  }

  return (
    <section className="col ps-form">
      <StepHead
        step="share"
        title="이 말씀을 보낼까요?"
        lede="말씀 카드만 보내요. 적은 한 줄은 함께 보내지 않아요."
        titleRef={titleRef}
      />
      {card ? (
        <article className="card malssum onb-word" aria-label={`${card.source_label} 단락`}>
          <div className="src-line">
            <div className="src">{card.source_label}</div>
          </div>
          <p className="scripture">{card.text}</p>
        </article>
      ) : (
        <FirstWordBody state={state} />
      )}
      <p className="ps-bar__t ps-status" role="status" aria-live="polite">
        {status}
      </p>
      <Bar>
        <button type="button" className="btn btn-ghost" onClick={onFinish}>
          보내지 않고 마치기
        </button>
        <button type="button" className="btn btn-primary" disabled={!card} onClick={() => setIsSheetOpen(true)}>
          보내기
        </button>
      </Bar>
      {isSheetOpen && card && (
        <ShareSheet
          card={card}
          onClose={() => setIsSheetOpen(false)}
          onDone={handleShareDone}
          toast={<ShareToast message={status} />}
        />
      )}
    </section>
  );
}

export function PrayScreen() {
  const today = useKstDate();
  const [reached, goTo] = useStepHistory();
  const [edited, setEdited] = useState<PrayFlow | null>(null);
  const resumed = useFlowDraft(FLOW, parseFlow);
  const draft = edited ?? (resumed?.date === today ? resumed : { date: today, mood: null, text: "", saved: "" });
  const { mood, text } = draft;
  // 마음을 고르지 않고는 다음으로 갈 수 없다 — 임시본이 사라진 채 다시 열렸으면 마음부터 고른다
  const step: Step = (reached < STEPS.length - 1 && !mood ? STEPS[0] : STEPS[reached]) ?? STEPS[0];
  // 같은 마음이면 같은 장이 나온다(주 단위 씨앗) — 새로고침해도 읽던 장이 이어진다
  const input = useMemo(() => ({ interests: [], moods: mood ? [mood] : [] }), [mood]);
  const state = usePersonalCard(input);
  const card = state.status === "ready" ? state.card : null;
  const { user } = useCurrentUser();
  const userId = user?.id ?? null;
  useNoteSync(userId);
  // 한 줄을 보낸 결과. 마침 화면 문구에 쓴다(guest 는 이 탭에 둠)
  const [noteResult, setNoteResult] = useState<SendResult | "guest" | "sending" | null>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const shownStep = useRef(step);

  useEffect(() => {
    if (shownStep.current === step) return;
    shownStep.current = step;
    // 단계 전환은 애니메이션 없이 바꾸고 새 제목으로 포커스를 옮긴다
    window.scrollTo(0, 0);
    titleRef.current?.focus();
  }, [step]);

  function update(patch: Partial<PrayFlow>) {
    const next = { ...draft, ...patch };
    setEdited(next);
    writeFlowDraft(FLOW, next);
  }

  const go = (next: Step) => goTo(STEPS.indexOf(next));

  function receive() {
    // 이미 남긴 한 줄이 있으면 새 장에는 빈칸으로 시작한다
    if (draft.saved) update({ text: "", saved: "", savedId: undefined });
    go("card");
  }

  function saveNote() {
    const value = text.trim().slice(0, NOTE_MAX_LENGTH);
    if (value && value !== draft.saved) {
      const note = {
        id: newNoteId(),
        note_date: today,
        card_id: card?.id ?? null,
        text: value,
        replaces: draft.savedId,
      };
      if (userId) {
        setNoteResult("sending");
        void savePrayNote(userId, note).then(setNoteResult);
      } else {
        addGuestPray(note);
        setNoteResult("guest");
      }
      update({ saved: value, savedId: note.id });
    }
    go("share");
  }

  function finish() {
    writeFlowDraft(FLOW, null);
    go("done");
  }

  const hasNote = text.trim().length > 0;

  if (step === "mood")
    return (
      <section className="col ps-form">
        <StepHead
          step="mood"
          title="지금 마음은 어떠세요?"
          lede="기도 뒤나 하루를 마칠 때 한 장 받아 보세요. 마음 하나를 고르면 그에 맞는 말씀을 드려요."
          titleRef={titleRef}
        />
        <MoodRadios value={mood} onChange={(id) => update({ mood: id })} />
        <Bar isSplit={false}>
          <p className="ps-bar__t">고른 마음은 말씀을 고르는 데만 써요</p>
          <button type="button" className="btn btn-primary" disabled={!mood} onClick={receive}>
            말씀 받기
          </button>
        </Bar>
      </section>
    );

  if (step === "card")
    return (
      <section className="col ps-form">
        <CardStep state={state} titleRef={titleRef} />
        <Bar>
          <Link className="btn btn-ghost" href="/">
            여기서 마치기
          </Link>
          <button type="button" className="btn btn-primary" disabled={!card} onClick={() => go("note")}>
            한 줄 적기
          </button>
        </Bar>
      </section>
    );

  if (step === "note")
    return (
      <section className="col ps-form">
        <StepHead step="note" title="말씀을 읽고 떠오른 한 줄을 적어 보세요" titleRef={titleRef} />
        <div className="ps-memo">
          <div className="ps-memo__h">
            <label htmlFor="ps-note">내 메모</label>
            <span className="badge">{userId ? "내 계정에 남아요" : "지금 연 창에만"}</span>
          </div>
          <textarea
            id="ps-note"
            className="my-note"
            rows={4}
            maxLength={NOTE_MAX_LENGTH}
            value={text}
            onChange={(event) => update({ text: event.target.value })}
            aria-describedby="ps-note-count ps-note-store"
          />
          <p className="ps-memo__count" id="ps-note-count">
            {text.length} / {NOTE_MAX_LENGTH}
          </p>
        </div>
        <p className="onb-why onb-why--store" id="ps-note-store">
          <Lock size={20} aria-hidden="true" />
          <span>
            {userId ? "적은 한 줄은 내 계정에 남아요" : `적은 한 줄은 지금 연 창에만 있어요. ${GUEST_MOVE_TEXT}`}
          </span>
        </p>
        <Bar>
          <button type="button" className="btn btn-ghost" onClick={() => go("share")}>
            적지 않고 넘어가기
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!hasNote || state.status === "loading"}
            onClick={saveNote}
          >
            다음
          </button>
        </Bar>
      </section>
    );

  if (step === "share") return <ShareStep state={state} onFinish={finish} titleRef={titleRef} />;

  return (
    <section className="col ps-form ps-done">
      <h2 className="ps-head__t" ref={titleRef} tabIndex={-1}>
        오늘 마음 한 장을 마쳤어요
      </h2>
      <p className="ps-head__lede">
        {noteResult ? NOTE_DONE[noteResult] : "말씀은 원문에서 언제든 다시 읽을 수 있어요."}
      </p>
      <Link className="btn btn-primary" href="/">
        오늘 훈독으로
      </Link>
    </section>
  );
}
