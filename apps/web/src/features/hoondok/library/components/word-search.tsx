"use client";

import { useQuery } from "@tanstack/react-query";
import type { WordSearchResponse } from "@truewords/api-client-ts/types";
import { ChevronRight, History, MessageCircleQuestion, SearchX, X } from "lucide-react";
import Link from "next/link";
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

/** 검색 결과 한 묶음. 뜻이 가까운 묶음은 검색어가 본문에 없으니 밑줄 없이 앞부분이 그대로 보인다. */
function ResultGroup({
  id,
  title,
  description,
  results,
  query,
  replace,
}: {
  id: string;
  title: string;
  description?: string;
  results: SearchResult[];
  query: string;
  replace: boolean;
}) {
  return (
    <section className="sr-group" aria-labelledby={id}>
      <div className="sect__head">
        <h3 className="sect__title" id={id}>
          {title}
        </h3>
        <span className="sect__meta">{results.length}건</span>
      </div>
      {description && <p className="sr-group__desc">{description}</p>}
      <ul className="sr-list">
        {results.map((result) => {
          const body = (
            <>
              <span className="sr-hd">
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
    </section>
  );
}

/**
 * 검색 입력 아래 본문: 결과 두 묶음·최근 검색·찾는 법 칩·AI 질문 안내.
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
  // 서버는 의미·단어 검색을 섞어 점수순으로 준다. 목록 밑줄과 같은 규칙으로 나누고 각 묶음 안은 서버 순서를 지킨다.
  const wordHits = submitted ? results.filter((result) => hasSearchHit(result.display_text, submitted)) : [];
  const meaningHits = submitted ? results.filter((result) => !hasSearchHit(result.display_text, submitted)) : [];

  return (
    <>
      {submitted !== null && (
        <div className="sect">
          <div className="sect__head">
            <h2 className="sect__title">검색 결과</h2>
          </div>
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
            <>
              {wordHits.length > 0 && (
                <ResultGroup
                  id={`${idPrefix}-word`}
                  title="검색어가 나온 말씀"
                  results={wordHits}
                  query={submitted}
                  replace={replaceLinks}
                />
              )}
              {meaningHits.length > 0 && (
                <ResultGroup
                  id={`${idPrefix}-meaning`}
                  title="뜻이 가까운 말씀"
                  description="검색어가 그대로 나오지는 않지만 뜻이 가까워요."
                  results={meaningHits}
                  query={submitted}
                  replace={replaceLinks}
                />
              )}
            </>
          )}
        </div>
      )}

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
            <div key={row.key} className="howto__row">
              <span className="howto__k">{row.key}</span>
              <div className="chips">
                {row.chips.map((chip) => (
                  <button key={chip} className="term" type="button" onClick={() => onFill(chip)}>
                    {chip}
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
