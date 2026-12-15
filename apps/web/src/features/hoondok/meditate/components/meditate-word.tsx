"use client";

// 오늘 말씀 원문(새김 단계 카드 · 어느 단계에서나 여는 말씀 보기 시트). 밑줄은 절 본문의 글자 범위다(marks.ts).
// 긋는 길은 둘이다. ① "밑줄 긋기" 버튼으로 밑줄 모드를 켜고 글자 위를 그으면 바로 밑줄이 생긴다(use-pen-drag) —
// 휴대폰 Chrome 의 기본 선택 메뉴·Google 검색 시트가 뜨지 않는 길이다. ② 브라우저 기본 선택(길게 눌러 끌기·마우스)으로
// 고르면 아래에 "고른 글자에 밑줄" 막대가 뜬다. 그은 밑줄을 누르면 "밑줄 지우기" 가 뜬다.
import { BookOpenIcon } from "@phosphor-icons/react/dist/ssr/BookOpen";
import { EraserIcon } from "@phosphor-icons/react/dist/ssr/Eraser";
import { HighlighterIcon } from "@phosphor-icons/react/dist/ssr/Highlighter";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/ssr/PencilSimple";
import { XIcon } from "@phosphor-icons/react/dist/ssr/X";
import { type KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DialogSheet, PenBar, PenPreview, PenToggle } from "@/components/hoondok";
import { scrollPage, usePenDrag } from "@/features/hoondok/pen/use-pen-drag";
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
  onChange,
}: {
  verses: Verse[];
  marks: string[];
  onChange: (marks: string[]) => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<Part[]>([]);
  const [tapped, setTapped] = useState<Part | null>(null);
  // 막대를 누르는 동안 선택이 풀려도(휴대폰) 막대가 사라지지 않게 한다
  const isPressingBar = useRef(false);
  const byVerse = useMemo(() => rangesByVerse(verses, marks), [verses, marks]);
  const [isPen, setIsPen] = useState(false);
  // 밑줄 모드에서 다 그으면 고르기 막대 없이 바로 긋는다
  const commitPen = useCallback(
    (range: Range) => {
      const root = rootRef.current;
      if (!root) return;
      const parts = selectionParts(root, range);
      if (parts.length === 0) return;
      onChange(parts.reduce((acc, p) => addMark(verses, acc, p.verse, p.range), marks));
      setTapped(null);
    },
    [marks, onChange, verses],
  );
  const { preview } = usePenDrag({ rootRef, overlayRef: rootRef, isOn: isPen, onCommit: commitPen });

  // 밑줄 모드에서는 기본 선택을 보지 않는다 — 마우스로 그을 때 생긴 선택이 "고른 글자에 밑줄" 막대를 띄우지 않게
  useEffect(() => {
    if (isPen) {
      setSelected([]);
      return;
    }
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
  }, [isPen]);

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
    <>
      <div className="md-verses" ref={rootRef} data-pen-text="" data-pen={isPen ? "" : undefined}>
        <PenPreview boxes={preview} />
        {verses.map((verse, vi) => {
          const text = verseText(verse);
          return (
            <div key={verse.n ?? `i${vi}`} className="md-verse">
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
            className={isPen ? "md-markbar md-markbar--pen" : "md-markbar"}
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
                고른 글자에 밑줄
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
      {/* 켜는 버튼은 화면 오른쪽 아래에 떠 있고, 켜면 같은 자리에 아래 막대(위·아래 · 마치기)가 뜬다 */}
      {!isPen && <PenToggle className="pen-toggle--float md-pen-fab" isOn={false} onToggle={() => setIsPen(true)} />}
      {isPen && (
        <PenBar
          hint="글자 위를 그으면 밑줄이 생겨요"
          onScroll={(direction) => scrollPage(rootRef.current, direction)}
          onDone={() => {
            setIsPen(false);
            setTapped(null);
          }}
        />
      )}
    </>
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
  onChange,
  onClose,
}: {
  content: AiDailyToday;
  verses: Verse[];
  marks: string[];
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
          “밑줄 긋기”를 켜고 글자 위를 그으면 밑줄을 더 긋고, 밑줄을 누르면 지울 수 있어요.
        </p>
        <Verses verses={verses} marks={marks} onChange={onChange} />
        <p className="md-sheet__src">{content.location_label}</p>
      </div>
    </DialogSheet>
  );
}
