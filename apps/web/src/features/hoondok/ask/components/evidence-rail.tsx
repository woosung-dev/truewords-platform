"use client";

// 근거 말씀 — 질문 아래 색인 칩, 답 끝 근거 번호(이어서 한 답만), 근거 카드 목록, 전문 시트. 질문 상세·공개 질문이 같이 쓴다.
// 공식 원문은 명조·실선 인용·검은 사각 번호, AI 설명은 머리줄이 붙은 고딕 글(.ai-note)이라 색이 아닌 모양으로 갈린다 (DES §3.3).
// 카드마다 출처 줄이 말씀보다 먼저 오고 모르는 칸은 생략하지 않는다 (REQ-PWA-012).
// 색인 칩·근거 번호·카드 어느 것을 눌러도 화면을 떠나지 않고 같은 전문 시트가 열린다. 근거 글은 답과 함께 이미 받았으므로
// 시트는 따로 불러오지 않는다. 열림 상태는 지역 상태다.
// 근거 글은 PDF 줄바꿈이 든 청크라 문단으로 다시 이어 명조·양쪽 맞춤으로 읽히게 한다(evidence-text.ts). 형광펜은 답이
// 그 근거를 설명한 줄과 가장 가까운 문장이다 — 카드는 그 문장만, 시트는 전체 글에 표시해 보인다.
// 문장마다 근거 번호를 다는 것은 API 가 문장별 인용을 주지 않아 하지 않는다 — 지어낸 연결은 근거 신뢰를 깬다.
import { BookOpen, ChevronLeft, ChevronRight, Info, Lock, Star } from "lucide-react";
import Link from "next/link";
import { Fragment, type ReactNode, useRef, useState } from "react";
import { ReaderSheet } from "@/features/hoondok/library/components/reader-sheet";
import { type EvidenceText, readEvidence } from "../evidence-text";

export type RailItem = {
  key: string;
  /** 저작물 이름(천성경 등). */
  label: string;
  text: string;
  /** 출처 둘째 줄 — 결측 항목 모음. 없으면 그리지 않는다. */
  meta?: string;
  /** 원문으로 갈 수 있으면 주소. 권리 확인 전·불가면 없다. */
  href?: string;
  /** href 가 없을 때 원문 링크 자리에 둘 안내. */
  notice?: string;
  /** 답이 이 근거를 설명한 줄 — 형광펜 문장을 고르는 데 쓴다. */
  hint?: string;
};

/** 열린 근거 번호(0부터)를 들고 있다. 색인 칩·근거 번호·목록이 같은 시트를 연다. */
export function useEvidenceSheet() {
  const [open, setOpen] = useState<number | null>(null);
  return { open, show: setOpen, close: () => setOpen(null) };
}

/** 공식 원문 번호 꼬리표. 답 끝 번호·칩·카드·시트가 같은 모양이라 짝이 바로 보인다. */
function Num({ n, size }: { n: number; size?: "sm" }) {
  return (
    <span className={`ask-num${size ? ` ask-num--${size}` : ""}`} aria-hidden="true">
      {n}
    </span>
  );
}

function SourceHead({ item, index }: { item: RailItem; index: number }) {
  return (
    <div className="ask-src">
      <Num n={index + 1} />
      <div className="ask-src__t">
        <p className="ask-src__name">{item.label}</p>
        {item.meta && (
          <p className="ask-src__meta">
            <Info size={13} aria-hidden="true" />
            {item.meta}
          </p>
        )}
      </div>
    </div>
  );
}

const CUT = "…";

/** 글 순서대로 늘어놓는 조각마다 시작 위치를 붙인다 — 같은 글이 되풀이돼도 겹치지 않는 React key 로 쓴다. */
function withStart<T>(items: readonly T[], lengthOf: (item: T) => number) {
  let start = 0;
  return items.map((item) => {
    const row = { item, start };
    start += lengthOf(item);
    return row;
  });
}

/** 카드 발췌 — 형광펜 문장이 있으면 그 문장만, 없으면 글 첫머리를 보인다(4줄까지). */
function Excerpt({ read }: { read: EvidenceText }) {
  if (read.marked.length === 0) {
    return (
      <>
        {read.isCutBefore && <span className="ask-word__cut">{`${CUT} `}</span>}
        {read.paras.map((para) => para.parts.map((part) => part.text).join("")).join(" ")}
      </>
    );
  }
  // 같은 문장이 두 번 뽑혔으면 한 번만 보인다
  const sentences = [...new Set(read.marked)];
  return sentences.map((sentence) => (
    <Fragment key={sentence}>
      {sentence !== sentences[0] && <span className="ask-word__cut">{` ${CUT} `}</span>}
      <mark>{sentence}</mark>
    </Fragment>
  ));
}

/** 전문 — 문단마다 절 번호·말씀·출처 괄호를 나눠 그린다. */
function Words({ read }: { read: EvidenceText }) {
  const rows = withStart(read.paras, (para) => para.parts.reduce((sum, part) => sum + part.text.length, 1));
  const last = rows.at(-1);
  return rows.map((row) => (
    <p key={row.start}>
      {row.start === 0 && read.isCutBefore && <span className="ask-word__cut">{`${CUT} `}</span>}
      {row.item.verse && <span className="ask-word__vn">{row.item.verse}</span>}
      {withStart(row.item.parts, (part) => part.text.length).map(({ item: part, start }) => {
        if (part.kind === "text") return part.text;
        const body = part.text.trimEnd();
        return (
          <Fragment key={start}>
            {part.kind === "mark" ? <mark>{body}</mark> : <span className="ask-word__rf">{body}</span>}
            {part.text.slice(body.length)}
          </Fragment>
        );
      })}
      {row === last && read.isCutAfter && <span className="ask-word__cut">{` ${CUT}`}</span>}
    </p>
  ));
}

/** 질문 아래 근거 색인 — 근거 이름만 한 줄로 먼저 보이고(넘치면 옆으로 민다) 전문은 목록·시트에서 읽는다. */
export function EvidenceIndex({ items, onOpen }: { items: RailItem[]; onOpen: (index: number) => void }) {
  if (items.length === 0) return null;
  return (
    <div className="ask-idx">
      <p className="ask-idx__k">
        <BookOpen size={14} aria-hidden="true" />
        {`근거 말씀 ${items.length}`}
      </p>
      <div className="ask-idx__chips">
        {items.map((item, index) => (
          <button
            type="button"
            className="ask-idx__chip"
            key={item.key}
            onClick={() => onOpen(index)}
            aria-label={`근거 ${index + 1} ${item.label} 말씀 보기`}
          >
            <Num n={index + 1} size="sm" />
            <span className="ask-idx__name">{item.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** 답 끝 근거 번호 — 근거 목록이 접혀 있는 이어서 한 답에 둔다. 숫자가 의미를 담으므로 색만으로 구분하지 않는다 (DES §2.2). */
export function EvidenceRefs({ items, onOpen }: { items: RailItem[]; onOpen: (index: number) => void }) {
  if (items.length === 0) return null;
  return (
    <p className="ask-refs">
      <span className="ask-refs__k">근거</span>
      {items.map((item, index) => (
        <button
          type="button"
          className="ask-ref"
          key={item.key}
          onClick={() => onOpen(index)}
          aria-label={`근거 ${index + 1} ${item.label} 말씀 보기`}
        >
          <Num n={index + 1} size="sm" />
        </button>
      ))}
    </p>
  );
}

/** 근거 카드 목록. 카드 전체가 전문 시트를 연다(원문 링크는 시트 안에 둔다 — 버튼 안에 링크를 겹치지 않는다). */
export function EvidenceRail({ items, onOpen }: { items: RailItem[]; onOpen: (index: number) => void }) {
  return (
    <ol className="ask-evl">
      {items.map((item, index) => (
        <li key={item.key}>
          <button
            type="button"
            className={`ask-ev${index === 0 ? " ask-ev--key" : ""}`}
            onClick={() => onOpen(index)}
            aria-label={`근거 ${index + 1} ${item.label} 말씀 전문 보기`}
          >
            {index === 0 && (
              <span className="ask-ev__band">
                <Star size={14} aria-hidden="true" />
                핵심 근거
              </span>
            )}
            <SourceHead item={item} index={index} />
            <span className="ask-word ask-ev__t">
              <Excerpt read={readEvidence(item.text, item.hint)} />
            </span>
            <span className="ask-ev__foot">
              {!item.href && item.notice && (
                <span className="ask-ev__notice">
                  <Lock size={14} aria-hidden="true" />
                  {item.notice}
                </span>
              )}
              {/* 카드는 전문 시트를 연다 — 원문(책) 링크는 시트 안에 있다 */}
              <span className="ask-ev__more">
                전문 보기
                <ChevronRight size={16} aria-hidden="true" />
              </span>
            </span>
          </button>
        </li>
      ))}
    </ol>
  );
}

export function EvidenceSheet({
  items,
  index,
  onMove,
  onClose,
}: {
  items: RailItem[];
  index: number;
  onMove: (index: number) => void;
  onClose: () => void;
}): ReactNode {
  const bodyRef = useRef<HTMLDivElement>(null);
  const item = items[index];
  if (!item) return null;
  const read = readEvidence(item.text, item.hint);
  // 문단이 길어 끝까지 내려 읽고 넘기므로, 새 근거는 첫 줄부터 보이게 시트를 맨 위로 올린다.
  // 포커스도 위쪽 그 근거 번호로 옮긴다(화면 낭독기가 새 근거 이름을 읽는다).
  function move(next: number) {
    const panel = bodyRef.current?.closest(".sheet__panel");
    if (panel) panel.scrollTop = 0;
    panel?.querySelectorAll<HTMLElement>(".ask-evs__go")[next]?.focus({ preventScroll: true });
    onMove(next);
  }
  const pager = items.length > 1 && (
    // biome-ignore lint/a11y/useSemanticElements: fieldset 은 기본 테두리·여백·min-width 가 생겨 배치가 바뀌므로 div 에 묶음 역할과 이름만 준다
    <div className="ask-evs__pos" role="group" aria-label="근거 고르기">
      {items.map((other, i) => (
        <button
          type="button"
          key={other.key}
          className="ask-evs__go"
          onClick={() => move(i)}
          aria-current={i === index ? "true" : undefined}
          aria-label={`근거 ${i + 1} ${other.label}`}
        >
          <span>{i + 1}</span>
        </button>
      ))}
    </div>
  );
  return (
    <ReaderSheet title={`근거 ${index + 1} · ${item.label}`} onClose={onClose} head={pager}>
      <div className="ask-evs" ref={bodyRef}>
        <div className="ask-evs__card">
          {read.marked.length > 0 && (
            <p className="ask-evs__cap">
              <span className="ask-evs__sw" aria-hidden="true" />
              답과 가장 가까운 부분
            </p>
          )}
          <div className="ask-word">
            <Words read={read} />
          </div>
        </div>
        {!item.href && item.notice && (
          <p className="ask-evs__note">
            <Lock size={14} aria-hidden="true" />
            {item.notice}
          </p>
        )}
        {(items.length > 1 || item.href) && (
          <nav className="ask-evs__foot" aria-label="근거 넘기기">
            {items.length > 1 && (
              <button type="button" onClick={() => move(index - 1)} disabled={index === 0}>
                <ChevronLeft size={18} aria-hidden="true" />
                이전 근거
              </button>
            )}
            {item.href && (
              <Link className="ask-evs__orig" href={item.href}>
                원문 보기
                <ChevronRight size={16} aria-hidden="true" />
              </Link>
            )}
            {items.length > 1 && (
              <button type="button" onClick={() => move(index + 1)} disabled={index === items.length - 1}>
                다음 근거
                <ChevronRight size={18} aria-hidden="true" />
              </button>
            )}
          </nav>
        )}
      </div>
    </ReaderSheet>
  );
}
