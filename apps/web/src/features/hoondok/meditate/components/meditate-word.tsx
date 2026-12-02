"use client";

// 오늘 말씀 원문(새김 단계 본문 · 어느 단계에서나 여는 말씀 보기 시트). 핵심 문장 한 곳만 굵게 둔다.
import { PathSheet } from "@/features/hoondok/path/components/path-sheet";
import type { AiDailyToday } from "../api";
import type { Verse } from "../text";

export function Verses({ verses }: { verses: Verse[] }) {
  return (
    <div className="md-word">
      {verses.map((verse, index) => (
        <p key={verse.n ?? `i${index}`} className="md-verse">
          {verse.n !== null && <span className="md-verse__n">{verse.n}</span>}
          <span className="md-verse__tx">
            {verse.sentences.map((sentence, i) => (
              <span key={i}>
                {i > 0 && " "}
                {i === verse.keyIndex ? <strong className="md-key">{sentence}</strong> : sentence}
              </span>
            ))}
            {verse.cite && <span className="md-verse__cite"> {verse.cite}</span>}
          </span>
        </p>
      ))}
    </div>
  );
}

export function MeditateWordSheet({
  content,
  verses,
  onClose,
}: {
  content: AiDailyToday;
  verses: Verse[];
  onClose: () => void;
}) {
  return (
    <PathSheet title="오늘 말씀" onClose={onClose}>
      <p className="md-sheet__src">
        <span className="badge">원문</span> {content.location_label}
      </p>
      <div className="md-sheet__body">
        <Verses verses={verses} />
      </div>
      <button type="button" className="btn btn-line" onClick={onClose} aria-label="말씀 보기 닫기">
        닫기
      </button>
    </PathSheet>
  );
}
