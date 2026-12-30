"use client";

// 오늘 말씀 원문(새김 단계 카드 · 어느 단계에서나 여는 말씀 보기 시트). 원하는 만큼 글자를 끌어 고르면 아래에
// "밑줄 긋기" 막대가 뜬다. 그은 밑줄을 누르면 "밑줄 지우기" 가 뜬다. 밑줄은 절 본문의 글자 범위다(marks.ts).
// 고르기는 브라우저 기본 텍스트 선택을 쓴다 — 휴대폰은 길게 눌러 끌고, 컴퓨터는 마우스로 끈다.
import { BookOpenIcon } from "@phosphor-icons/react/dist/ssr/BookOpen";
import { EraserIcon } from "@phosphor-icons/react/dist/ssr/Eraser";
import { HighlighterIcon } from "@phosphor-icons/react/dist/ssr/Highlighter";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/ssr/PencilSimple";
import { XIcon } from "@phosphor-icons/react/dist/ssr/X";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { DialogSheet } from "@/components/hoondok";
import type { AiDailyToday } from "../api";
import { addMark, type MarkRange, overlapsMark, rangesByVerse, removeMark, segments, verseText } from "../marks";
import { rangeLabel, type Verse } from "../text";

type Part = { verse: number; range: MarkRange };

/** el 안에서 (node, offset) 까지의 글자 수 */
function textOffset(el: Element, node: Node, offset: number): number {
  const range = document.createRange();
  range.selectNodeContents(el);
  range.setEnd(node, offset);
  return range.toString().length;
}

/** 지금 고른 글자 범위를 절마다 나눈다. 말씀 밖을 고르면 빈 배열 */
export function selectionParts(root: HTMLElement, range: Range): Part[] {
  const parts: Part[] = [];
  for (const el of root.querySelectorAll<HTMLElement>("[data-v]")) {
    if (!range.intersectsNode(el)) continue;
    const length = el.textContent?.length ?? 0;
    const start = el.contains(range.startContainer) ? textOffset(el, range.startContainer, range.startOffset) : 0;
    const end = el.contains(range.endContainer) ? textOffset(el, range.endContainer, range.endOffset) : length;
    if (end > start) parts.push({ verse: Number(el.dataset.v), range: { start, end } });
  }
  return parts;
}

export function Verses({
  verses,
  marks,
  citation,
  listening,
  onChange,
}: {
  verses: Verse[];
  marks: string[];
  citation?: number;
  /** 지금 소리 내어 읽는 절의 순번 */
  listening?: number | null;
  onChange: (marks: string[]) => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (citation === undefined) return;
    // 바깥 시트의 showModal과 제목 포커스가 끝난 뒤 해당 항을 보인다.
    const frame = requestAnimationFrame(() => {
      rootRef.current?.querySelector("[data-citation]")?.scrollIntoView?.({ block: "center" });
    });
    return () => cancelAnimationFrame(frame);
  }, [citation]);
  const [selected, setSelected] = useState<Part[]>([]);
  const [tapped, setTapped] = useState<Part | null>(null);
  // 막대를 누르는 동안 선택이 풀려도(휴대폰) 막대가 사라지지 않게 한다
  const isPressingBar = useRef(false);
  const byVerse = useMemo(() => rangesByVerse(verses, marks), [verses, marks]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    function onSelection() {
      const root = rootRef.current;
      const selection = document.getSelection();
      clearTimeout(timer);
      if (!root || !selection || selection.isCollapsed || selection.rangeCount === 0) {
        timer = setTimeout(() => {
          if (!isPressingBar.current) setSelected([]);
        }, 250);
        return;
      }
      const parts = selectionParts(root, selection.getRangeAt(0));
      setSelected(parts);
      if (parts.length > 0) setTapped(null);
    }
    document.addEventListener("selectionchange", onSelection);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("selectionchange", onSelection);
    };
  }, []);

  function finish(next: string[]) {
    onChange(next);
    document.getSelection()?.removeAllRanges();
    setSelected([]);
    setTapped(null);
    isPressingBar.current = false;
  }
  const add = () => finish(selected.reduce((acc, p) => addMark(verses, acc, p.verse, p.range), marks));
  const targets = selected.length > 0 ? selected : tapped ? [tapped] : [];
  const canRemove = targets.some((p) => overlapsMark(verses, marks, p.verse, p.range));
  const remove = () => finish(targets.reduce((acc, p) => removeMark(verses, acc, p.verse, p.range), marks));

  function onMarkKey(event: KeyboardEvent<HTMLElement>, part: Part) {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    setTapped(part);
  }

  return (
    <div className="md-verses" ref={rootRef}>
      {verses.map((verse, vi) => {
        const text = verseText(verse);
        return (
          <div
            key={verse.n ?? `i${vi}`}
            className="md-verse"
            data-citation={verse.n === citation || undefined}
            data-listening={vi === listening || undefined}
          >
            <span className="md-verse__n">{verse.n ?? ""}</span>
            <div className="md-verse__s">
              <p className="md-vtext" data-v={vi}>
                {segments(text, byVerse.get(vi) ?? []).map((seg) =>
                  seg.isMarked ? (
                    // biome-ignore lint/a11y/useSemanticElements: button 으로 바꾸면 문장 줄바꿈·텍스트 선택이 깨진다
                    <mark
                      key={seg.start}
                      className="md-mark"
                      // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: 문장 흐름 속 밑줄 글자를 눌러 고치는 자리라 mark 를 유지하고 버튼 역할만 준다
                      role="button"
                      tabIndex={0}
                      aria-label={`밑줄: ${seg.text}`}
                      onClick={() => {
                        if (document.getSelection()?.isCollapsed !== false)
                          setTapped({ verse: vi, range: { start: seg.start, end: seg.start + seg.text.length } });
                      }}
                      onKeyDown={(e) =>
                        onMarkKey(e, { verse: vi, range: { start: seg.start, end: seg.start + seg.text.length } })
                      }
                    >
                      {seg.text}
                    </mark>
                  ) : (
                    <span key={seg.start}>{seg.text}</span>
                  ),
                )}
              </p>
              {verse.cite && <span className="md-verse__cite">{verse.cite}</span>}
            </div>
          </div>
        );
      })}
      {targets.length > 0 && (
        <div
          className="md-markbar"
          role="toolbar"
          aria-label="밑줄"
          onPointerDown={() => {
            isPressingBar.current = true;
          }}
          onMouseDown={(e) => e.preventDefault()}
        >
          {selected.length > 0 && (
            <button type="button" className="md-markbar__btn" onClick={add}>
              <HighlighterIcon size={20} aria-hidden="true" />
              밑줄 긋기
            </button>
          )}
          {canRemove && (
            <button type="button" className="md-markbar__btn" onClick={remove}>
              <EraserIcon size={20} aria-hidden="true" />
              밑줄 지우기
            </button>
          )}
          <button type="button" className="md-markbar__x" aria-label="닫기" onClick={() => finish(marks)}>
            <XIcon size={18} aria-hidden="true" />
          </button>
        </div>
      )}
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
  citation,
  onChange,
  onClose,
}: {
  content: AiDailyToday;
  verses: Verse[];
  marks: string[];
  citation?: number;
  onChange: (marks: string[]) => void;
  onClose: () => void;
}) {
  return (
    <DialogSheet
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
          글자를 끌어 고르면 밑줄을 더 긋고, 밑줄을 누르면 지울 수 있어요.
        </p>
        <Verses verses={verses} marks={marks} citation={citation} onChange={onChange} />
        <p className="md-sheet__src">{content.location_label}</p>
      </div>
    </DialogSheet>
  );
}
