"use client";

// 원문 본문 + 구절 메뉴 (API-HD-053). 글자를 고르면 "고른 구절" 메뉴가, 칠한 구절을 누르면 "칠한 구절" 메뉴가 뜬다
// (phrase-menu.tsx). 둘 다 본문 감싸개 안에 absolute 로 놓여 글과 함께 스크롤된다. 기본 선택 메뉴(복사·찾기)는
// 막지 않는다 — 손가락 조작이면 메뉴를 선택 아래에 두어 겹치지 않게 한다. 쓰기·시트·알림은 원문 뷰가 맡는다.
import type { HighlightItem, WordChunk } from "@truewords/api-client-ts/types";
import { type MouseEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { type HighlightColor, itemRange, type TextRange, toHighlightColor } from "../highlight-range";
import { isPendingHighlight } from "../use-reading";
import { type Anchor, anchorFrom, useTextSelection } from "../use-text-selection";
import { PhraseMenu } from "./phrase-menu";

const GAP = 8;
/** 손가락 선택은 끝 손잡이가 글자 아래로 늘어진다 — 손잡이를 피해 조금 더 띄운다 */
const TOUCH_GAP = 28;

export type HighlightActions = {
  /** 고른 구절을 이 색으로 칠한다(비로그인이면 로그인 안내) */
  onCreate: (range: TextRange, color: HighlightColor) => void;
  /** 노트 시트 — 새 구절이면 range, 이미 칠한 구절이면 형광펜 id */
  onOpenMemo: (target: { range: TextRange } | { id: string }) => void;
  onCopy: (quote: string, chunkIndex: number) => void;
  /** 구절 사진 보내기(SCR-PWA-024 모양 시트). 주지 않으면 메뉴에 보내기 칸이 없다. */
  onShare?: (range: TextRange) => void;
  onRecolor: (item: HighlightItem, color: HighlightColor) => void;
  onErase: (item: HighlightItem) => void;
};

type ChunkText = Pick<WordChunk, "chunk_id" | "chunk_index" | "display_text">;

export function HighlightLayer({
  chunks,
  items,
  actions,
  onOpenChange,
  children,
}: {
  chunks: ChunkText[];
  items: HighlightItem[];
  actions: HighlightActions;
  /** 구절 메뉴(고른 구절·칠한 구절)가 열리고 닫힐 때 */
  onOpenChange: (isOpen: boolean) => void;
  children: ReactNode;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const articleRef = useRef<HTMLElement>(null);
  const selection = useTextSelection({ rootRef: articleRef, wrapRef, chunks });
  const { picked, release, dismiss, hold } = selection;
  const share = actions.onShare;
  const [popover, setPopover] = useState<{ id: string; anchor: Anchor } | null>(null);
  // 새로 고른 구절이 있으면 칠한 구절 메뉴는 물러난다. 지워진 형광펜의 메뉴도 그리지 않는다.
  const current = popover && !picked ? items.find((item) => item.id === popover.id) : undefined;
  const isOpen = Boolean(picked || current);
  // 칠한 구절은 지금 본문에서 구간을 다시 찾는다. 못 찾으면(표시 텍스트가 바뀜) 보내기 칸을 두지 않는다.
  const currentRange = current ? itemRange(current, chunks) : null;

  useEffect(() => {
    if (!isOpen) return;
    onOpenChange(true);
    return () => onOpenChange(false);
  }, [isOpen, onOpenChange]);
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      release();
      setPopover(null);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest(".hl-bar")) return;
      // 손가락이면 고른 구절 메뉴를 여기서 닫지 않는다 — 닫았다가 손을 뗄 때(touchend) 다시 그리면 iPhone 이 그 누르기를
      // 취소해 빈 곳을 눌러도 선택이 풀리지 않는다. 그대로 두면 브라우저가 선택을 풀고 메뉴도 따라 닫힌다.
      if (event.pointerType === "mouse") dismiss();
      setPopover(null);
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [isOpen, release, dismiss]);

  // 칠한 구절·노트 표지 누르기. 글자를 끌어 고르는 중이면(선택이 남아 있으면) 메뉴를 열지 않는다.
  function handleClick(event: MouseEvent<HTMLElement>) {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const memo = target.closest<HTMLElement>("[data-hl-memo]")?.dataset.hlMemo;
    if (memo) {
      setPopover(null);
      actions.onOpenMemo({ id: memo });
      return;
    }
    const mark = target.closest<HTMLElement>("mark[data-hl-id]");
    const id = mark?.dataset.hlId;
    const wrap = wrapRef.current;
    if (!mark || !id || !wrap || isPendingHighlight(id)) return;
    if (window.getSelection()?.isCollapsed === false) return;
    setPopover({ id, anchor: anchorFrom(mark.getClientRects(), wrap.getBoundingClientRect(), selection.isTouch()) });
  }

  function closePopover() {
    setPopover(null);
  }

  return (
    <div className="wd-body" ref={wrapRef}>
      {/* 칠한 구절은 포인터 보조 경로다 — 키보드·스크린리더는 노트 표지 버튼, 노트 목록, 단락 시트로 같은 일을 한다 */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: 위임 클릭 — 키보드 경로는 안쪽 버튼이 따로 있다 */}
      <article aria-label="원문 본문" ref={articleRef} onClick={handleClick}>
        {children}
      </article>
      {picked && (
        <PhraseMenu
          label="고른 구절"
          anchor={picked.anchor}
          wrapRef={wrapRef}
          gapBelow={TOUCH_GAP}
          onHold={hold}
          onPick={(color) => {
            actions.onCreate(picked.range, color);
            release();
          }}
          onNote={() => {
            actions.onOpenMemo({ range: picked.range });
            release();
          }}
          onCopy={() => {
            actions.onCopy(picked.range.quote, picked.range.startChunkIndex);
            release();
          }}
          onShare={
            share &&
            (() => {
              share(picked.range);
              release();
            })
          }
        />
      )}
      {current && popover && (
        <PhraseMenu
          label="칠한 구절"
          anchor={popover.anchor}
          wrapRef={wrapRef}
          gapBelow={GAP}
          color={toHighlightColor(current.color)}
          hasNote={Boolean(current.note)}
          onHold={hold}
          onPick={(color) => {
            if (color !== current.color) actions.onRecolor(current, color);
            closePopover();
          }}
          onNote={() => {
            actions.onOpenMemo({ id: current.id });
            closePopover();
          }}
          onCopy={() => {
            actions.onCopy(current.quote, current.start_chunk_index);
            closePopover();
          }}
          onShare={
            share && currentRange
              ? () => {
                  share(currentRange);
                  closePopover();
                }
              : undefined
          }
          onErase={() => {
            actions.onErase(current);
            closePopover();
          }}
        />
      )}
    </div>
  );
}
