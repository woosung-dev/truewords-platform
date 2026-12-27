"use client";

import { useQuery } from "@tanstack/react-query";
import { ApiError } from "@truewords/api-client-ts";
import type { SummaryDetail } from "@truewords/api-client-ts/types";
import { ArrowRight, BookOpenText, ChevronDown, ChevronLeft, ChevronRight, Info, List, Sparkles } from "lucide-react";
import Link from "next/link";
import { type MouseEvent, type TouchEvent, useEffect, useEffectEvent, useRef, useState } from "react";
import { useLeaveGuard } from "@/components/hoondok";
import { wordsHref, wordsSectionHref } from "../library/api";
import { MeditateWrite, meditateQuestions } from "../library/components/meditate-card";
import { libraryQueryOptions } from "../library/library-query";
import { useMeditateDrafts } from "../library/meditate-drafts";
import { aiSummaryKey, aiSummaryListKey } from "../query-keys";
import { AI_NOTICE } from "./ai-notice";
import { summariesAPI } from "./api";
import { EvidenceViewer, previewableEvidence, rangeLabel, useEvidenceParam, useWide } from "./evidence-viewer";
import { SummaryFigures } from "./figures";
import { SummaryBody } from "./summary-body";

export { AI_NOTICE };

function Status({ pending, missing, retry }: { pending: boolean; missing?: boolean; retry: () => void }) {
  return (
    <div className="empty" role="status">
      <BookOpenText size={28} aria-hidden="true" />
      <p className="empty__title">
        {pending ? "요약을 불러오고 있어요" : missing ? "지금은 읽을 수 없는 요약이에요" : "요약을 불러오지 못했어요"}
      </p>
      {!pending && (
        <>
          <p className="empty__body">
            {missing ? "공개된 요약을 목록에서 확인해 주세요." : "연결을 확인하고 다시 시도해 주세요."}
          </p>
          {missing ? (
            <Link href="/summaries" className="btn btn-line">
              요약 목록
            </Link>
          ) : (
            <button type="button" className="btn btn-line" onClick={retry}>
              다시 시도
            </button>
          )}
        </>
      )}
    </div>
  );
}

function textLength(node: unknown): number {
  if (!node || typeof node !== "object") return 0;
  const value = node as { text?: unknown; content?: unknown };
  const own = typeof value.text === "string" ? value.text.length : 0;
  return (
    own + (Array.isArray(value.content) ? value.content.reduce((sum: number, child) => sum + textLength(child), 0) : 0)
  );
}

/** 한국어 읽기 속도를 분당 약 500자로 잡은 대략값. 최소 1분. */
export function readingMinutes(
  item: Pick<SummaryDetail, "lead" | "key_points" | "body" | "evidence" | "reflection_questions">,
): number {
  const chars =
    item.lead.length +
    item.key_points.join("").length +
    textLength(item.body) +
    item.evidence.map((e) => e.claim).join("").length +
    item.reflection_questions.join("").length;
  return Math.max(1, Math.round(chars / 500));
}

/** 원문 뷰로 가는 링크. 말씀 번호→원문 조각 매핑이 없어 절이 속한 장(목차 위치)으로 보낸다. */
export function sourceHref(item: Pick<SummaryDetail, "volume" | "section_position" | "source">): string {
  if (item.section_position != null) return wordsSectionHref(item.volume, item.section_position);
  return wordsHref(item.volume, item.source.chunk_ids?.[0]);
}

/** group_title 의 마지막 조각(절 제목)은 목록 제목과 겹치므로 그 위 단계(장)만 보인다. */
function parentGroup(groupTitle: string): string {
  const parts = groupTitle.split(" · ").filter(Boolean);
  return parts.length > 1 ? parts[parts.length - 2] : groupTitle;
}

export function SummaryListScreen({ volume }: { volume?: string }) {
  const query = useQuery({
    queryKey: aiSummaryListKey(volume),
    queryFn: ({ signal }) => summariesAPI.list(signal, volume),
    retry: false,
    staleTime: 0,
  });
  // 책 이름은 서고 저작물 제목을 쓴다. 서고를 못 불러와도 목록은 그대로 보이고 이름만 첫 권 제목으로 남는다
  const library = useQuery({ ...libraryQueryOptions, retry: false });
  const workTitles = new Map((library.data?.works ?? []).map((work) => [work.series, work.title]));
  const items = query.data ?? [];
  // 같은 책(book_series)의 여러 권(work_title)은 한 묶음이다. 책 키가 없는 요약만 권 제목으로 묶는다
  const groups = new Map<string, { title: string; summaries: typeof items }>();
  for (const item of items) {
    const key = item.book_series ?? `work:${item.work_title}`;
    const group = groups.get(key) ?? {
      title: (item.book_series && workTitles.get(item.book_series)) || item.work_title,
      summaries: [],
    };
    group.summaries.push(item);
    groups.set(key, group);
  }
  return (
    <section className="sum-page sum-index">
      <header className="sum-index__head">
        <h2>AI 요약</h2>
        <p>핵심 한 줄과 그림으로 먼저 보고, 원문으로 이어 읽어요.</p>
        <p className="sum-notice" role="note">
          <Info size={15} aria-hidden="true" />
          {AI_NOTICE}
        </p>
      </header>
      {query.isPending || query.isError ? (
        <Status pending={query.isPending} retry={() => void query.refetch()} />
      ) : items.length === 0 ? (
        <div className="empty">
          {volume ? (
            <>
              <p className="empty__title">AI 요약은 아직 없어요</p>
              <p className="empty__body">서고에서 원문으로 읽을 수 있어요.</p>
            </>
          ) : (
            <>
              <p className="empty__title">첫 요약을 준비하고 있어요</p>
              <p className="empty__body">검수를 마친 요약부터 차례로 공개해요.</p>
            </>
          )}
          <Link className="btn btn-line" href={volume ? wordsHref(volume) : "/library"}>
            원문 읽기
          </Link>
        </div>
      ) : (
        Array.from(groups, ([key, { title, summaries }], index) => (
          <section className="sum-book" key={key} aria-labelledby={`sum-book-${index}`}>
            <h3 id={`sum-book-${index}`}>
              {title}
              <span>{summaries.length}개</span>
            </h3>
            <ol className="sum-list">
              {summaries.map((item) => (
                <li key={item.id}>
                  <Link href={`/summaries/${item.id}`}>
                    {item.cover_url ? (
                      // biome-ignore lint/performance/noImgElement: 권리 검사를 거치는 같은 origin 표지라 이미지 프록시 캐시를 쓰지 않는다
                      <img src={item.cover_url} alt="" loading="lazy" />
                    ) : (
                      <span className="sum-list__ph" aria-hidden="true">
                        <BookOpenText size={22} />
                      </span>
                    )}
                    <span className="sum-list__bd">
                      <small>{parentGroup(item.group_title)}</small>
                      <strong>{item.title}</strong>
                      <span className="sum-list__lead">{item.lead}</span>
                    </span>
                    <ChevronRight size={18} aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ol>
          </section>
        ))
      )}
    </section>
  );
}

/** 상세 카드 — ①그림·핵심 ②요점 ③차근히 ④근거 ⑤물음+쓰기. 내용이 없는 카드는 건너뛴다 */
type CardId = "lead" | "points" | "body" | "evidence" | "questions";
const CARD_NAMES: Record<CardId, string> = {
  lead: "그림·핵심",
  points: "요점",
  body: "차근히 이해하기",
  evidence: "근거 확인하기",
  questions: "되새길 물음",
};

/** 마지막 카드 끝 — 다음 요약 제목, 없으면 이 저작물의 마지막 요약임을 알린다.
 *  상세 응답에는 다음 요약 id 만 있어 제목은 그 요약을 받아 온다(같은 키라 "다음 요약"을 누르면 바로 보인다). 못 받으면 줄을 뺀다 */
function NextSummaryLine({ nextId, work }: { nextId: string | null; work: string }) {
  const next = useQuery({
    queryKey: aiSummaryKey(nextId ?? ""),
    queryFn: ({ signal }) => summariesAPI.detail(nextId ?? "", signal),
    enabled: nextId !== null,
    retry: false,
  });
  if (nextId === null) return <p className="sum-next">{work}의 마지막 요약이에요</p>;
  if (!next.data) return null;
  return (
    <p className="sum-next">
      다음 요약 · <b>{next.data.title}</b>
    </p>
  );
}

export function SummaryDetailScreen({ id }: { id: string }) {
  const query = useQuery({
    queryKey: aiSummaryKey(id),
    queryFn: ({ signal }) => summariesAPI.detail(id, signal),
    retry: false,
    staleTime: 0,
  });
  const item = query.data;
  // 근거 원문 미리보기 — 단락이 연결된 근거만 연다. 훅이라 이른 return 보다 앞에 둔다.
  const previewable = previewableEvidence(item?.evidence ?? []);
  const evidenceView = useEvidenceParam(previewable.length);
  const wide = useWide();
  const [picked, setPicked] = useState<CardId | null>(null);
  // 적는 중인 묵상 답 — 카드를 넘겨도, 로그인하고 돌아와도 남는다
  const { drafts, onDraft, isDirty, clear } = useMeditateDrafts();
  const guard = useLeaveGuard({
    isDirty,
    title: "쓰던 묵상을 지우고 나갈까요?",
    body: "아직 저장하지 않은 묵상이 사라져요. 되돌릴 수 없어요.",
    // 근거(?ev=)를 닫은 자리처럼 앞 기록이 같은 요약이면 이 화면이 남는다 — 글을 비워야 정말 지워지고, 다시 적을 때 다시 지킨다
    onBack: () => {
      clear();
      window.history.back();
    },
  });
  const cardRef = useRef<HTMLElement>(null);
  const moved = useRef(false);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const questions = item ? meditateQuestions(item) : [];
  const cards: CardId[] = item
    ? [
        "lead",
        ...(item.key_points.length ? (["points"] as const) : []),
        "body",
        ...(item.evidence.length ? (["evidence"] as const) : []),
        ...(questions.length ? (["questions"] as const) : []),
      ]
    : [];
  // 넓은 화면은 ①을 왼쪽에 늘 두고 오른쪽에서 ②~⑤를 넘긴다
  const steps = wide ? cards.filter((card) => card !== "lead") : cards;
  // 근거 주소(?ev=)로 들어오면 근거 카드에서 시작한다
  const current: CardId =
    picked && steps.includes(picked)
      ? picked
      : evidenceView.open !== null && steps.includes("evidence")
        ? "evidence"
        : steps[0];
  const at = steps.indexOf(current);
  const go = (card: CardId) => {
    moved.current = true;
    setPicked(card);
    // 넓은 화면은 근거를 연 채 넘길 수 있다. 답을 적은 뒤 근거를 닫으면(뒤로 가기) 떠나는 줄 알고 묻게 되므로 먼저 닫는다
    if (card === "questions" && evidenceView.open !== null) evidenceView.close();
  };
  /** 앞뒤 카드로 넘긴다 — 끝에서는 멈춘다 */
  const step = (delta: 1 | -1) => {
    const card = steps[at + delta];
    if (card) go(card);
  };
  // 좌우 화살표 키로 넘긴다. 글을 적는 칸·접는 줄·대화상자 안·근거 미리보기가 열린 동안(근거끼리 넘긴다)은 그대로 둔다
  const onArrowKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (evidenceView.open !== null) return;
    const target = event.target;
    if (target instanceof Element && target.closest("textarea, input, select, summary, dialog, [contenteditable]"))
      return;
    event.preventDefault();
    step(event.key === "ArrowRight" ? 1 : -1);
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => onArrowKey(event);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  // 카드를 좌우로 밀어 넘긴다 — 세로 스크롤과 헷갈리지 않게 가로로 충분히 민 것만 센다. 답 칸·가로로 넘기는 표·그림 고르기는 뺀다
  const onTouchStart = (event: TouchEvent<HTMLElement>) => {
    const target = event.target;
    const skip = target instanceof Element && target.closest("textarea, .sum-table, .sum-art__pick");
    const point = event.touches[0];
    touch.current = skip || !point ? null : { x: point.clientX, y: point.clientY };
  };
  const onTouchEnd = (event: TouchEvent<HTMLElement>) => {
    const start = touch.current;
    const point = event.changedTouches[0];
    touch.current = null;
    if (!start || !point) return;
    const dx = point.clientX - start.x;
    const dy = point.clientY - start.y;
    if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.6) step(dx < 0 ? 1 : -1);
  };
  // 카드를 넘기면 새 카드 머리로 초점·화면을 옮긴다(처음 그릴 때는 그대로)
  // biome-ignore lint/correctness/useExhaustiveDependencies: 고른 카드가 바뀔 때만 옮긴다
  useEffect(() => {
    if (!moved.current) return;
    cardRef.current?.focus({ preventScroll: true });
    cardRef.current?.scrollIntoView?.({ block: "start" });
  }, [picked]);
  if (!item || query.isError)
    return (
      <>
        <section className="sum-page">
          <Status
            pending={query.isPending}
            missing={query.error instanceof ApiError && query.error.status === 404}
            retry={() => void query.refetch()}
          />
        </section>
        {guard.confirm}
      </>
    );
  const toSource = sourceHref(item);
  const crumbs = item.group_title.split(" · ").filter(Boolean);
  // 근거 번호 이름 — 천성경 "말씀", 평화경 "문단"(연설문 안 순번)
  const unit = item.paragraph_label ?? "말씀";
  const openEvidence = (event: MouseEvent<HTMLAnchorElement>, index: number) => {
    // 새 탭·새 창(보조키·가운데 버튼)은 지금처럼 원문 뷰로 간다
    if (index < 0 || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    evidenceView.show(index);
  };
  const viewer =
    evidenceView.open === null ? null : (
      <EvidenceViewer
        wide={wide}
        summaryId={item.id}
        volume={item.volume}
        unit={unit}
        evidence={previewable}
        index={evidenceView.open}
        onMove={evidenceView.show}
        onClose={evidenceView.close}
      />
    );

  // 넘기는 카드(ref 가 있는 쪽)만 밀어 넘기기를 받고 넘기는 법을 읽어 준다. 왼쪽에 늘 두는 ①은 넘기지 않는다
  const renderCard = (card: CardId, ref?: typeof cardRef) => (
    <section
      className="sum-card"
      aria-label={CARD_NAMES[card]}
      aria-describedby={ref ? "sum-swipe-hint" : undefined}
      ref={ref}
      tabIndex={ref ? -1 : undefined}
      onTouchStart={ref ? onTouchStart : undefined}
      onTouchEnd={ref ? onTouchEnd : undefined}
    >
      <p className="sum-notice" role="note">
        <Info size={15} aria-hidden="true" />
        {AI_NOTICE}
      </p>
      {card === "lead" && (
        <>
          <SummaryFigures images={item.images} id="sum-figures" />
          <section className="sum-lead-block" aria-labelledby="sum-lead-h">
            <h3 id="sum-lead-h" className="sum-lead-lab">
              핵심 한 줄
            </h3>
            <p className="sum-lead">{item.lead}</p>
          </section>
        </>
      )}
      {card === "points" && (
        <>
          <h3 className="sum-h">요점</h3>
          <ol className="sum-points">
            {item.key_points.map((point, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: 서버가 준 읽기 전용 목록이라 순서가 바뀌지 않고, 같은 내용이 겹칠 수 있어 index 를 쓴다
              <li key={i}>
                <span className="sum-points__no" aria-hidden="true">
                  {i + 1}
                </span>
                <span>{point}</span>
              </li>
            ))}
          </ol>
        </>
      )}
      {card === "body" && (
        <>
          <h3 className="sum-h">차근히 이해하기</h3>
          <SummaryBody body={item.body} assets={item.assets ?? []} />
        </>
      )}
      {card === "evidence" && (
        <>
          <h3 className="sum-h">근거 확인하기</h3>
          <p className="sum-h-note">요약의 주장마다 원문 {unit} 번호를 붙였어요.</p>
          <ul className="sum-evidence">
            {item.evidence.map((e, i) => {
              const pi = previewable.findIndex((p) => p.index === i);
              return (
                // biome-ignore lint/suspicious/noArrayIndexKey: 근거 index 가 미리보기 상태와 짝을 이루는 읽기 전용 목록이라 순서가 바뀌지 않는다
                <li key={i} className={pi >= 0 && pi === evidenceView.open ? "is-open" : undefined}>
                  <p>{e.claim}</p>
                  <Link
                    href={e.chunk_id ? wordsHref(item.volume, e.chunk_id) : toSource}
                    // 미리보기가 되는 근거는 이 화면에서 열린다 — 나가는지 묻지 않는다
                    data-stay={pi >= 0 ? "" : undefined}
                    onClick={(event) => openEvidence(event, pi)}
                    aria-label={`${unit} ${rangeLabel(e.from, e.to)} 원문에서 확인하기`}
                  >
                    {unit} {rangeLabel(e.from, e.to)} 원문 보기 <ArrowRight size={14} aria-hidden="true" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {card === "questions" && (
        <>
          <h3 className="sum-h">되새길 물음</h3>
          <p className="sum-h-note">천천히 떠올려 보세요. 적지 않고 넘어가도 괜찮아요.</p>
          <ol className="sum-questions">
            {questions.map((question, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: 질문 번호가 저장 열쇠(question_index)라 index 가 곧 정체다
              <li key={index}>
                <p className="sum-questions__q" id={`sum-q-${index}`}>
                  {question}
                </p>
                <MeditateWrite
                  summaryId={item.id}
                  volume={item.volume}
                  sectionPosition={item.section_position ?? null}
                  questionIndex={index}
                  question={question}
                  labelId={`sum-q-${index}`}
                  drafts={drafts}
                  onDraft={onDraft}
                  leave={guard.leave}
                />
              </li>
            ))}
          </ol>
        </>
      )}
      {ref && card === steps[steps.length - 1] && (
        <NextSummaryLine nextId={item.next_id ?? null} work={item.work_title} />
      )}
      {/* 폰에서는 ①이 넘겨져 안 보이므로 ②~⑤ 끝에 핵심 한 줄을 접어 둔다(넓은 화면은 왼쪽에 늘 있다) */}
      {!wide && card !== "lead" && (
        <details className="sum-keep">
          <summary>
            핵심 다시 보기
            <ChevronDown size={18} aria-hidden="true" />
          </summary>
          <p className="sum-keep__lead">{item.lead}</p>
        </details>
      )}
    </section>
  );

  return (
    <article className="sum-page sum-reading" aria-labelledby="sum-title">
      <div className="sum-layout">
        {wide && <aside className="sum-side">{viewer ?? renderCard("lead")}</aside>}
        <div className="sum-main">
          <header className="sum-header">
            <nav aria-label="위치">
              <ol className="sum-crumb">
                <li>
                  <Link href="/library">말씀</Link>
                </li>
                <li>
                  <Link href={wordsHref(item.volume)}>{item.work_title}</Link>
                </li>
                {crumbs.map((crumb, i) => (
                  <li key={crumb} aria-current={i === crumbs.length - 1 ? "page" : undefined}>
                    {crumb}
                  </li>
                ))}
              </ol>
            </nav>
            <h2 id="sum-title">{item.title}</h2>
            <p className="sum-meta">
              <Sparkles size={15} aria-hidden="true" />
              AI 요약 · 약 {readingMinutes(item)}분 · {CARD_NAMES[current]}
            </p>
          </header>
          <p className="sr-only" id="sum-swipe-hint">
            AI 요약을 한 장에 한 가지씩 넘겨 봐요. 좌우로 밀거나 화살표 키로 넘길 수 있어요.
          </p>
          {renderCard(current, cardRef)}
          <nav className="sum-steps" aria-label="요약 카드">
            {steps.length > 1 && (
              <ol className="sum-steps__dots">
                {steps.map((card) => (
                  <li key={card}>
                    <button
                      type="button"
                      aria-label={CARD_NAMES[card]}
                      aria-current={card === current ? "step" : undefined}
                      onClick={() => go(card)}
                    />
                  </li>
                ))}
              </ol>
            )}
            {at === steps.length - 1 && (
              <p className="sum-steps__src">{[item.source.edition, item.source.locator].filter(Boolean).join(" · ")}</p>
            )}
            <div className="sum-steps__acts">
              {at > 0 && (
                <button type="button" className="icon-btn" aria-label="이전 카드" onClick={() => go(steps[at - 1])}>
                  <ChevronLeft size={20} aria-hidden="true" />
                </button>
              )}
              {at < steps.length - 1 ? (
                <button type="button" className="btn btn-primary btn--sm" onClick={() => go(steps[at + 1])}>
                  다음
                  <ChevronRight size={16} aria-hidden="true" />
                </button>
              ) : (
                <>
                  <Link className="btn btn-line btn--sm" href={toSource}>
                    원문 읽기
                  </Link>
                  {item.next_id ? (
                    <Link className="btn btn-primary btn--sm" href={`/summaries/${item.next_id}`}>
                      다음 요약
                      <ChevronRight size={16} aria-hidden="true" />
                    </Link>
                  ) : (
                    <Link
                      className="btn btn-primary btn--sm"
                      href={`/summaries?volume=${encodeURIComponent(item.volume)}`}
                    >
                      <List size={16} aria-hidden="true" />
                      전체 요약
                    </Link>
                  )}
                </>
              )}
            </div>
          </nav>
        </div>
      </div>
      {!wide && viewer}
      {guard.confirm}
    </article>
  );
}
