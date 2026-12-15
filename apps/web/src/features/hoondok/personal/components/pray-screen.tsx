"use client";

// /pray — 마음 한 장 (기본값 9). ① 마음 고르기 ② 맞춘 말씀 ③ 한 줄 적기 ④ 건네기.
// 건네기는 기존 책갈피 공유 시트로 말씀 카드만 보낸다. 한 줄은 로그인하면 계정에 남기고(API-HD-115),
// 비로그인은 이 탭에만 두었다가 로그인하면 계정으로 넘긴다(note/note-sync.ts).
// 이 화면에서 고른 마음은 저장된 답(질문 흐름·관심사 바꾸기)을 바꾸지 않는다. 그 순간의 마음이라 카드 고르기에만 쓴다.
import { Check, Info, Lock } from "lucide-react";
import Link from "next/link";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { useCurrentUser } from "@/features/identity/use-current-user";
import type { CardPublic } from "../../cards/api";
import { type ShareOutcome, ShareSheet } from "../../cards/components/share-sheet";
import { addGuestPray, newNoteId, type SendResult, savePrayNote } from "../../note/note-sync";
import { useNoteSync } from "../../note/use-notes";
import { useKstDate } from "../../use-kst-date";
import { MOOD_OPTIONS } from "../options";
import { FALLBACK_REASON } from "../pick";
import { NOTE_MAX_LENGTH } from "../storage";
import { usePersonalCard } from "../use-personal";
import { FirstWordBody, FirstWordReason } from "./first-word";

type Step = "mood" | "card" | "note" | "share" | "done";

const STEP_LABEL: Record<Exclude<Step, "done">, string> = {
  mood: "1 / 4 · 마음",
  card: "2 / 4 · 말씀",
  note: "3 / 4 · 한 줄",
  share: "4 / 4 · 건네기",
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
  guest: "적은 한 줄은 이 탭에만 있어요. 로그인하면 계정에 남아요.",
};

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
  mood,
  onCard,
  titleRef,
}: {
  mood: string;
  onCard: (card: CardPublic | null) => void;
  titleRef: React.RefObject<HTMLHeadingElement | null>;
}) {
  const input = useMemo(() => ({ interests: [], moods: [mood] }), [mood]);
  const state = usePersonalCard(input);
  const card = state.status === "ready" ? state.card : null;
  useEffect(() => onCard(card), [card, onCard]);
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

export function PrayScreen() {
  const today = useKstDate();
  const [step, setStep] = useState<Step>("mood");
  const [mood, setMood] = useState<string | null>(null);
  const [card, setCard] = useState<CardPublic | null>(null);
  const [text, setText] = useState("");
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const { user } = useCurrentUser();
  const userId = user?.id ?? null;
  useNoteSync(userId);
  // 한 줄을 보낸 결과. 마침 화면 문구에 쓴다(guest 는 이 탭에 둠)
  const [noteResult, setNoteResult] = useState<SendResult | "guest" | "sending" | null>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const hasMoved = useRef(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: 단계가 바뀔 때마다 새 제목으로 옮긴다
  useEffect(() => {
    if (!hasMoved.current) return;
    // 단계 전환은 애니메이션 없이 바꾸고 새 제목으로 포커스를 옮긴다
    window.scrollTo(0, 0);
    titleRef.current?.focus();
  }, [step]);

  function go(next: Step) {
    hasMoved.current = true;
    setStatus(null);
    setStep(next);
  }

  function saveAndGo(next: Step) {
    const value = text.trim().slice(0, NOTE_MAX_LENGTH);
    if (value) {
      const draft = { id: newNoteId(), note_date: today, card_id: card?.id ?? null, text: value };
      if (userId) {
        setNoteResult("sending");
        void savePrayNote(userId, draft).then(setNoteResult);
      } else {
        addGuestPray(draft);
        setNoteResult("guest");
      }
    }
    go(next);
  }

  function handleShareDone(outcome: ShareOutcome) {
    if (outcome === "file" || outcome === "link" || outcome === "kakao") {
      setIsSheetOpen(false);
      go("done");
      return;
    }
    setStatus(SHARE_STATUS[outcome] ?? null);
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
        <MoodRadios value={mood} onChange={setMood} />
        <Bar isSplit={false}>
          <p className="ps-bar__t">고른 마음은 말씀을 고르는 데만 써요</p>
          <button type="button" className="btn btn-primary" disabled={!mood} onClick={() => go("card")}>
            말씀 받기
          </button>
        </Bar>
      </section>
    );

  if (step === "card" && mood)
    return (
      <section className="col ps-form">
        <CardStep mood={mood} onCard={setCard} titleRef={titleRef} />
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
            <span className="badge">{userId ? "내 계정에 남아요" : "로그인하면 계정에 남아요"}</span>
          </div>
          <textarea
            id="ps-note"
            className="my-note"
            rows={4}
            maxLength={NOTE_MAX_LENGTH}
            value={text}
            onChange={(event) => setText(event.target.value)}
            aria-describedby="ps-note-count ps-note-store"
          />
          <p className="ps-memo__count" id="ps-note-count">
            {text.length} / {NOTE_MAX_LENGTH}
          </p>
        </div>
        <p className="onb-why onb-why--store" id="ps-note-store">
          <Lock size={20} aria-hidden="true" />
          <span>{userId ? "적은 한 줄은 내 계정에 남아요" : "적은 한 줄은 로그인하면 계정에 남아요"}</span>
        </p>
        <Bar>
          <button type="button" className="btn btn-ghost" onClick={() => go("share")}>
            적지 않고 넘어가기
          </button>
          <button type="button" className="btn btn-primary" disabled={!hasNote} onClick={() => saveAndGo("share")}>
            다음
          </button>
        </Bar>
      </section>
    );

  if (step === "share" && card)
    return (
      <section className="col ps-form">
        <StepHead
          step="share"
          title="이 말씀을 건넬까요?"
          lede="말씀 카드만 건네요. 적은 한 줄은 함께 보내지 않아요."
          titleRef={titleRef}
        />
        <article className="card malssum onb-word" aria-label={`${card.source_label} 단락`}>
          <div className="src-line">
            <div className="src">{card.source_label}</div>
          </div>
          <p className="scripture">{card.text}</p>
        </article>
        <p className="ps-bar__t ps-status" role="status" aria-live="polite">
          {status}
        </p>
        <Bar>
          <button type="button" className="btn btn-ghost" onClick={() => go("done")}>
            건네지 않고 마치기
          </button>
          <button type="button" className="btn btn-primary" onClick={() => setIsSheetOpen(true)}>
            건네기
          </button>
        </Bar>
        {isSheetOpen && <ShareSheet card={card} onClose={() => setIsSheetOpen(false)} onDone={handleShareDone} />}
      </section>
    );

  // 마침 (또는 카드 없이 들어온 단계는 처음으로)
  if (step !== "done") {
    return (
      <section className="col ps-form">
        <button type="button" className="btn btn-line" onClick={() => go("mood")}>
          처음부터 다시
        </button>
      </section>
    );
  }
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
