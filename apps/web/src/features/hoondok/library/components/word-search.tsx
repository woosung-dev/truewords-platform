"use client";

import { useQuery } from "@tanstack/react-query";
import type { WordSearchResponse } from "@truewords/api-client-ts/types";
import { ChevronRight, History, MessageCircleQuestion, SearchX, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { AuthorityBadge } from "@/components/hoondok";
import { libraryAPI, wordsHref } from "../api";
import { hasSearchHit, highlightSnippet } from "../search-highlight";
import { SEARCH_HOWTO } from "../search-howto";
import { useRecentSearches } from "../use-recent-searches";

// 프로토타입 앱바 입력의 placeholder·aria-label 그대로. /search 화면과 머리글 검색이 같이 쓴다.
export const SEARCH_PLACEHOLDER = "단어, 구절, 상황을 입력해 주세요";
export const SEARCH_LABEL = "말씀 검색";
export const SEARCH_MAX_LENGTH = 200;

/** 찾기를 눌렀을 때만 부른다. 최근 검색 남기기는 부른 쪽이 useRecentSearches().remember 로 한다.
 *  검색어는 검색 API·최근 검색 외에 오류 보고로 보내지 않는다. */
export function submitSearch(value: string): string | null {
  const next = value.trim();
  return next || null;
}

type SearchResult = WordSearchResponse["results"][number];

const filters = ["전체", "키워드", "의미"] as const;
type Filter = (typeof filters)[number];
const tips = {
  전체: "관련도순으로 보여드려요.",
  키워드: "검색어나 그 안의 낱말이 본문에 나와요.",
  의미: "검색어가 그대로 나오지 않아도 뜻이 가까운 말씀이에요.",
};

function SearchResults({
  results,
  query,
  replace,
  id,
}: {
  results: SearchResult[];
  query: string;
  replace: boolean;
  id: string;
}) {
  const [selected, setSelected] = useState<Filter>("전체");
  // 서버 관련도순을 유지하고, 본문 강조와 같은 기준으로만 분류한다.
  const rows = results.map((result) => ({
    result,
    kind: hasSearchHit(result.display_text, query) ? "키워드" : "의미",
  }));
  const hits = rows.filter((row) => row.kind === "키워드").length;
  const counts = { 전체: rows.length, 키워드: hits, 의미: rows.length - hits };
  const active = counts[selected] ? selected : "전체";
  const visible = active === "전체" ? rows : rows.filter((row) => row.kind === active);
  return (
    <section className="sr-group" aria-label="검색 결과">
      <fieldset className="sr-filters" aria-label="검색 결과 종류">
        {filters.map((filter) => (
          <button
            type="button"
            key={filter}
            data-kind={filter}
            aria-controls={id}
            disabled={!counts[filter]}
            aria-pressed={active === filter}
            onClick={() => setSelected(filter)}
          >
            {filter} {counts[filter]}
          </button>
        ))}
      </fieldset>
      <div className="sr-scroll" key={active} id={id}>
        <p role="status" className="sr-group__desc">
          {tips[active]}
        </p>
        <ul className="sr-list">
          {visible.map(({ result, kind }) => {
            const body = (
              <>
                <span className="sr-hd">
                  {active === "전체" && (
                    <span className="sr-tag" data-kind={kind}>
                      {kind}
                    </span>
                  )}
                  <b>{result.work_title}</b>
                  {result.authority_grade !== "R" && <AuthorityBadge grade={result.authority_grade} />}
                </span>
                <span className="sr-snippet">
                  {highlightSnippet(result.display_text, query).map((part, index) =>
                    part.hit ? (
                      // biome-ignore lint/suspicious/noArrayIndexKey: 조각 순서가 곧 본문 순서다
                      <mark key={index} className="sq-hit">
                        {part.text}
                      </mark>
                    ) : (
                      part.text
                    ),
                  )}
                </span>
              </>
            );
            return (
              <li key={result.chunk_id}>
                {result.can_read_full_text ? (
                  <Link href={wordsHref(result.volume, result.chunk_id, query)} replace={replace}>
                    {body}
                  </Link>
                ) : (
                  <div className="sr-unavailable">
                    {body}
                    <p className="notice">검색 인용만 허용된 저작물이에요. 원문 공개 권리는 확인 중입니다.</p>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

/**
 * 검색 입력 아래 본문: 결과 필터·최근 검색·찾는 법 칩·AI 질문 안내.
 * /search 화면과 머리글 검색 패널이 같이 쓴다. 입력 줄은 각자 가진다.
 * replaceLinks 는 모바일 검색 층이 넣어 둔 기록 한 칸을 링크 이동이 대신 쓰게 한다.
 */
export function WordSearchBody({
  idPrefix,
  submitted,
  onRun,
  onFill,
  replaceLinks = false,
}: {
  idPrefix: string;
  /** 마지막으로 찾기를 누른 말. null 이면 아직 입력 전 상태다. */
  submitted: string | null;
  /** 최근 검색 누르기: 바로 찾는다. */
  onRun: (value: string) => void;
  /** 찾는 법 칩 누르기: 입력만 채운다. */
  onFill: (value: string) => void;
  replaceLinks?: boolean;
}) {
  // 최근 검색: 로그인이면 계정, 아니면 이 탭 임시본. 서버 렌더와 첫 렌더는 빈 목록이다.
  const recent = useRecentSearches();
  const search = useQuery({
    queryKey: ["hoondok", "word-search", submitted],
    queryFn: ({ signal }) => libraryAPI.search(submitted ?? "", signal),
    enabled: Boolean(submitted),
    retry: false,
    gcTime: 0,
  });
  const results = search.isError ? [] : (search.data?.results ?? []);
  if (submitted !== null)
    return (
      <div className="sr-output">
        {search.isPending ? (
          <p className="sf-status" role="status" aria-busy="true">
            말씀을 찾고 있어요
          </p>
        ) : search.isError ? (
          <div className="empty" role="status">
            <span className="empty__ic">
              <SearchX size={26} aria-hidden="true" />
            </span>
            <p className="empty__title">검색하지 못했어요</p>
            <p className="empty__body">입력한 검색어는 그대로 있어요. 잠시 뒤 다시 시도해 주세요.</p>
            <button className="btn btn-line" type="button" onClick={() => void search.refetch()}>
              다시 시도
            </button>
          </div>
        ) : results.length === 0 ? (
          <div className="empty" role="status">
            <span className="empty__ic">
              <SearchX size={26} aria-hidden="true" />
            </span>
            <p className="empty__title">검색 결과가 없어요</p>
            <p className="empty__body">검색이 허용된 말씀에서 찾지 못했어요. 다른 단어나 짧은 구절로 찾아보세요.</p>
            <Link className="btn btn-line" href="/library" replace={replaceLinks}>
              서고로 돌아가기
            </Link>
          </div>
        ) : (
          <SearchResults
            key={submitted}
            id={`${idPrefix}-results`}
            results={results}
            query={submitted}
            replace={replaceLinks}
          />
        )}
        <Link className="sr-ask" href="/ask/new" replace={replaceLinks}>
          <MessageCircleQuestion size={18} aria-hidden="true" />
          AI 질문에서 물어보기 <ChevronRight size={16} aria-hidden="true" />
        </Link>
      </div>
    );
  return (
    <>
      {recent.items.length > 0 && (
        <div className="sect">
          <div className="sect__head">
            <h2 className="sect__title">최근 검색</h2>
            <button className="sect__meta" type="button" onClick={recent.clear}>
              모두 지우기
            </button>
          </div>
          <ul className="recent">
            {recent.items.map((item) => (
              <li key={item.query}>
                <button type="button" onClick={() => onRun(item.query)}>
                  <History size={20} aria-hidden="true" />
                  {item.query}
                </button>
                <button
                  className="recent__del"
                  type="button"
                  aria-label={`최근 검색 ${item.query} 지우기`}
                  onClick={() => recent.remove(item)}
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="sect">
        <div className="sect__head">
          <h2 className="sect__title">이렇게도 찾을 수 있어요</h2>
        </div>
        <div className="howto">
          {SEARCH_HOWTO.map((row) => (
            <div key={row.key} className="howto__row" data-kind={row.key}>
              <span className="howto__k">{row.key}</span>
              <div className="chips">
                {row.chips.map((chip) => (
                  <button key={chip} className="term" type="button" onClick={() => onFill(chip)}>
                    {chip}
                    {row.key !== "단어" && <ChevronRight size={16} aria-hidden="true" />}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="sect">
        <Link className="ask-hint" href="/ask/new" replace={replaceLinks}>
          <MessageCircleQuestion size={24} aria-hidden="true" />
          <span>
            <b>궁금한 것이 질문이라면</b>
            <span>{'"왜 정성을 드려야 하나요" 같은 질문은 AI 질문에서 근거 말씀과 함께 답해요'}</span>
          </span>
          <ChevronRight size={20} aria-hidden="true" />
        </Link>
      </div>
    </>
  );
}
