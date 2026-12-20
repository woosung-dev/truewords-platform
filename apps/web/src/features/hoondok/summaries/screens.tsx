"use client";

import { useQuery } from "@tanstack/react-query";
import { ApiError } from "@truewords/api-client-ts";
import type { SummaryDetail } from "@truewords/api-client-ts/types";
import { ArrowLeft, ArrowRight, BookOpenText, ChevronRight, Info, Sparkles } from "lucide-react";
import Link from "next/link";
import { type MouseEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { wordsHref, wordsSectionHref } from "../library/api";
import { libraryQueryOptions } from "../library/library-query";
import { aiSummaryKey, aiSummaryListKey } from "../query-keys";
import { summariesAPI } from "./api";
import { EvidenceViewer, previewableEvidence, rangeLabel, useEvidenceParam, useWide } from "./evidence-viewer";
import { SummaryFigures } from "./figures";
import { bodyHeadingId, bodyHeadings, SummaryBody } from "./summary-body";

export const AI_NOTICE = "AI가 만든 이해 도움 자료예요. 공식 해설이 아니에요.";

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

type TocEntry = { id: string; label: string; sub?: boolean };

/** 넓은 화면 오른쪽 목차가 지금 읽는 블록을 따라가게 한다. IntersectionObserver 가 없으면 첫 항목에 머문다. */
function useActiveSection(ids: string[]) {
  const [active, setActive] = useState(ids[0] ?? "");
  const key = ids.join("|");
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const targets = key
      .split("|")
      .map((id) => document.getElementById(id))
      .filter((el): el is HTMLElement => Boolean(el));
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setActive(visible[0].target.id);
      },
      { rootMargin: "-160px 0px -55% 0px" },
    );
    for (const target of targets) observer.observe(target);
    return () => observer.disconnect();
  }, [key]);
  return active;
}

function SummaryToc({ entries }: { entries: TocEntry[] }) {
  const active = useActiveSection(entries.map((entry) => entry.id));
  return (
    <nav className="sum-toc" aria-label="이 요약에서">
      <p className="sum-toc__lab">이 요약에서</p>
      <ol>
        {entries.map((entry) => (
          <li key={entry.id} className={entry.sub ? "is-sub" : undefined}>
            <a href={`#${entry.id}`} aria-current={active === entry.id ? "location" : undefined}>
              {entry.label}
            </a>
          </li>
        ))}
      </ol>
    </nav>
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
  // 넓은 화면에서 패널이 열리고 닫히면 본문 폭이 바뀌어 위쪽 글이 다시 흐른다 — 보던 근거를 화면 같은 자리에 붙잡아 둔다
  const anchor = useRef<{ el: Element; top: number } | null>(null);
  const keepInView = (el: Element | null) => {
    if (el) anchor.current = { el, top: el.getBoundingClientRect().top };
  };
  const evidenceView = useEvidenceParam(previewable.length, () =>
    keepInView(document.querySelector(".sum-evidence li.is-open")),
  );
  const wide = useWide();
  const hasPanel = wide && evidenceView.open !== null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: 근거 패널이 열리고 닫힐 때(hasPanel) 스크롤 앵커를 보정하는 트리거
  useLayoutEffect(() => {
    const a = anchor.current;
    anchor.current = null;
    if (a?.el.isConnected) window.scrollBy(0, a.el.getBoundingClientRect().top - a.top);
  }, [hasPanel]);
  if (!item || query.isError)
    return (
      <section className="sum-page">
        <Status
          pending={query.isPending}
          missing={query.error instanceof ApiError && query.error.status === 404}
          retry={() => void query.refetch()}
        />
      </section>
    );
  const toSource = sourceHref(item);
  const crumbs = item.group_title.split(" · ").filter(Boolean);
  const headings = bodyHeadings(item.body);
  // 근거 번호 이름 — 천성경 "말씀", 평화경 "문단"(연설문 안 순번)
  const unit = item.paragraph_label ?? "말씀";
  const toc: TocEntry[] = [
    { id: "sum-lead", label: "핵심 한 줄" },
    ...(item.key_points.length ? [{ id: "sum-points", label: "요점" }] : []),
    ...(item.images.length ? [{ id: "sum-figures", label: "그림" }] : []),
    { id: "sum-body", label: "차근히 이해하기" },
    ...headings.flatMap((label, i) => (label ? [{ id: bodyHeadingId(i), label, sub: true }] : [])),
    ...(item.evidence.length ? [{ id: "sum-evidence", label: "근거 확인하기" }] : []),
    ...(item.reflection_questions.length ? [{ id: "sum-questions", label: "되새길 물음" }] : []),
    { id: "sum-source", label: "원문과 함께 읽기" },
  ];
  const openEvidence = (event: MouseEvent<HTMLAnchorElement>, index: number) => {
    // 새 탭·새 창(보조키·가운데 버튼)은 지금처럼 원문 뷰로 간다
    if (index < 0 || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    keepInView(event.currentTarget.closest("li"));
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
  return (
    <article className="sum-page sum-reading" aria-labelledby="sum-title">
      <div className={wide && viewer ? "sum-layout has-ev" : "sum-layout"}>
        <div className="sum-main">
          {/* 1. 머리 — 위치·제목·읽기 시간·고정 안내 */}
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
              AI 요약 · 약 {readingMinutes(item)}분
            </p>
            <p className="sum-notice" role="note">
              <Info size={15} aria-hidden="true" />
              {AI_NOTICE}
            </p>
          </header>
          {/* 2. 핵심 한 줄 — 가장 먼저 눈에 들어오게 */}
          <section className="sum-lead-block" id="sum-lead" aria-labelledby="sum-lead-h">
            <h3 id="sum-lead-h" className="sum-lead-lab">
              핵심 한 줄
            </h3>
            <p className="sum-lead">{item.lead}</p>
          </section>
          {/* 3. 요점 */}
          {item.key_points.length > 0 && (
            <section id="sum-points" aria-labelledby="sum-points-h">
              <h3 id="sum-points-h" className="sum-h">
                요점
              </h3>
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
            </section>
          )}
          {/* 4. 그림 — 개념/장면 토글·크게 보기 */}
          <SummaryFigures images={item.images} id="sum-figures" />
          {/* 5. 차근히 이해하기 */}
          <section id="sum-body" aria-labelledby="sum-body-h">
            <h3 id="sum-body-h" className="sum-h">
              차근히 이해하기
            </h3>
            <SummaryBody body={item.body} assets={item.assets ?? []} />
          </section>
          {/* 6. 근거 확인하기 */}
          {item.evidence.length > 0 && (
            <section id="sum-evidence" aria-labelledby="sum-evidence-h">
              <h3 id="sum-evidence-h" className="sum-h">
                근거 확인하기
              </h3>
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
                        onClick={(event) => openEvidence(event, pi)}
                        aria-label={`${unit} ${rangeLabel(e.from, e.to)} 원문에서 확인하기`}
                      >
                        {unit} {rangeLabel(e.from, e.to)} 원문 보기 <ArrowRight size={14} aria-hidden="true" />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          {/* 7. 되새길 물음 */}
          {item.reflection_questions.length > 0 && (
            <section id="sum-questions" className="sum-reflection" aria-labelledby="sum-questions-h">
              <h3 id="sum-questions-h">되새길 물음</h3>
              <ul>
                {item.reflection_questions.map((q, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: 서버가 준 읽기 전용 목록이라 순서가 바뀌지 않고, 같은 내용이 겹칠 수 있어 index 를 쓴다
                  <li key={i}>{q}</li>
                ))}
              </ul>
            </section>
          )}
          {/* 8. 원문과 함께 읽기 */}
          <section id="sum-source" className="sum-source" aria-labelledby="sum-source-h">
            <BookOpenText size={22} aria-hidden="true" />
            <div>
              <h3 id="sum-source-h">원문과 함께 읽기</h3>
              <p>{[item.source.edition, item.source.locator].filter(Boolean).join(" · ")}</p>
            </div>
            <Link className="btn btn-line" href={toSource}>
              원문 읽기
            </Link>
          </section>
          <nav className="sum-next" aria-label="요약 이동">
            <Link href="/summaries">
              <ArrowLeft size={16} aria-hidden="true" />
              전체 요약
            </Link>
            {item.next_id ? (
              <Link href={`/summaries/${item.next_id}`}>
                다음 요약 읽기 <ArrowRight size={16} aria-hidden="true" />
              </Link>
            ) : (
              <span>다음 요약은 준비 중이에요</span>
            )}
          </nav>
        </div>
        <aside className="sum-aside">{wide && viewer ? viewer : <SummaryToc entries={toc} />}</aside>
      </div>
      {!wide && viewer}
    </article>
  );
}
