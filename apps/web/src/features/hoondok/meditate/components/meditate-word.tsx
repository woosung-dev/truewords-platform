"use client";

// 오늘 말씀 원문(새김 단계 카드 · 어느 단계에서나 여는 말씀 보기 시트). 문장 하나가 버튼이고 누르면 밑줄이 켜지고 꺼진다.
// 밑줄 키는 "절 순서-문장 순서"(progress.ts 의 marks)다.
import { BookOpenIcon } from "@phosphor-icons/react/dist/ssr/BookOpen";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/ssr/PencilSimple";
import { XIcon } from "@phosphor-icons/react/dist/ssr/X";
import { PathSheet } from "@/features/hoondok/path/components/path-sheet";
import type { AiDailyToday } from "../api";
import { rangeLabel, type Verse } from "../text";

export const markKey = (verseIndex: number, sentenceIndex: number) => `${verseIndex}-${sentenceIndex}`;

/** 밑줄 키를 문장으로. 원문이 바뀌어 못 찾으면 null */
export function markSentence(verses: Verse[], key: string): string | null {
  const [v, s] = key.split("-").map(Number);
  return verses[v]?.sentences[s] ?? null;
}

export function Verses({
  verses,
  marks,
  onToggle,
}: {
  verses: Verse[];
  marks: string[];
  onToggle: (key: string) => void;
}) {
  return (
    <div className="md-verses">
      {verses.map((verse, vi) => (
        <div key={verse.n ?? `i${vi}`} className="md-verse">
          <span className="md-verse__n">{verse.n ?? ""}</span>
          <div className="md-verse__s">
            {verse.sentences.map((sentence, si) => {
              const key = markKey(vi, si);
              return (
                <button
                  key={key}
                  type="button"
                  className="md-sent"
                  aria-pressed={marks.includes(key)}
                  onClick={() => onToggle(key)}
                >
                  {sentence}
                </button>
              );
            })}
            {verse.cite && <span className="md-verse__cite">{verse.cite}</span>}
          </div>
        </div>
      ))}
    </div>
  );
}

export function ReWordButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="md-reword" onClick={onClick}>
      <BookOpenIcon size={20} aria-hidden="true" />
      말씀 다시 보기
    </button>
  );
}

export function MeditateWordSheet({
  content,
  verses,
  marks,
  onToggle,
  onClose,
}: {
  content: AiDailyToday;
  verses: Verse[];
  marks: string[];
  onToggle: (key: string) => void;
  onClose: () => void;
}) {
  return (
    <PathSheet
      title={
        <>
          {rangeLabel(content)}
          <span className="badge">원문</span>
        </>
      }
      onClose={onClose}
    >
      <div className="md-sheet">
        <button type="button" className="md-ibtn md-sheet__x" onClick={onClose} aria-label="말씀 보기 닫기">
          <XIcon size={24} aria-hidden="true" />
        </button>
        <p className="md-sheet__note">
          <PencilSimpleIcon size={20} aria-hidden="true" />
          밑줄 친 문장이 내 밑줄이에요. 여기서 눌러 고칠 수 있어요.
        </p>
        <Verses verses={verses} marks={marks} onToggle={onToggle} />
        <p className="md-sheet__src">{content.location_label}</p>
      </div>
    </PathSheet>
  );
}
