"use client";

import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/ssr/MagnifyingGlass";
import { XIcon } from "@phosphor-icons/react/dist/ssr/X";
import Link from "next/link";
import { type KeyboardEvent, type MouseEvent, useEffect, useId, useRef, useState } from "react";
import { useSheetDragDismiss } from "@/components/hoondok/use-sheet-drag-dismiss";
import { useRecentSearches } from "../use-recent-searches";
import { SEARCH_LABEL, SEARCH_MAX_LENGTH, SEARCH_PLACEHOLDER, submitSearch, WordSearchBody } from "./word-search";

export type HeaderSearchVariant = "pc" | "mobile";

// 앱 셸은 열기·닫기와 모바일 뒤로 가기를 관리한다.
export function HeaderSearch({
  id,
  variant,
  onClose,
  onLeave,
}: {
  id: string;
  variant: HeaderSearchVariant;
  /** Esc 또는 닫기 버튼으로 닫는다. 셸이 여는 버튼으로 초점을 돌려준다. */
  onClose: () => void;
  /** 패널 안 링크를 눌러 다른 화면으로 떠난다. 초점을 돌려주지 않는다. */
  onLeave: () => void;
}) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  useSheetDragDismiss(sheetRef, onClose);
  const [query, setQuery] = useState("");
  const [submitted, setSubmitted] = useState<string | null>(null);
  const isMobile = variant === "mobile";
  const recent = useRecentSearches();

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  function runSearch(value: string) {
    const next = submitSearch(value);
    if (!next) return;
    recent.remember(next);
    setQuery(next);
    setSubmitted(next);
    if (isMobile) inputRef.current?.blur();
  }

  function fillQuery(value: string) {
    setQuery(value);
    inputRef.current?.focus();
  }

  function clearQuery() {
    setQuery("");
    setSubmitted(null);
    inputRef.current?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Tab") {
      const focusable = event.currentTarget.querySelectorAll<HTMLElement>("button:enabled, input, a[href]");
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && event.target === first) {
        event.preventDefault();
        last?.focus();
      }
      if (!event.shiftKey && event.target === last) {
        event.preventDefault();
        first?.focus();
      }
    }
    if (event.key !== "Escape") return;
    event.preventDefault();
    onClose();
  }

  // 결과·안내 링크를 누르면 이동하면서 닫는다(같은 주소로 가는 링크도 닫힌다).
  function onLinkClick(event: MouseEvent<HTMLDivElement>) {
    if (event.target instanceof Element && event.target.closest("a[href]")) onLeave();
  }

  const clearButton = (
    <button className="hs__clear" type="button" aria-label="검색어 지우기" onClick={clearQuery}>
      <XIcon size={20} aria-hidden="true" />
    </button>
  );

  return (
    <div
      id={id}
      // 하단 시트 모양일 때만 끌어 닫는다. PC 패널에는 ref 를 걸지 않아 훅이 아무 일도 하지 않는다
      ref={isMobile ? sheetRef : undefined}
      className={`hs hs--${variant}`}
      role="dialog"
      aria-modal="true"
      aria-label={SEARCH_LABEL}
      onKeyDown={onKeyDown}
      onClick={onLinkClick}
    >
      {isMobile && <div className="sheet__grip" aria-hidden="true" />}
      <div className="hs__title">
        <h2>{SEARCH_LABEL}</h2>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="검색 닫기">
          <XIcon size={22} aria-hidden="true" />
        </button>
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: <search> 요소는 iOS Safari 17 미만에서 지원되지 않아 form 에 search 역할을 준다 */}
      <form
        className="hs__bar"
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          runSearch(query);
        }}
      >
        <div className="hs__field">
          <MagnifyingGlassIcon size={20} aria-hidden="true" />
          <input
            ref={inputRef}
            id={inputId}
            className="hs__input"
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            maxLength={SEARCH_MAX_LENGTH}
            placeholder={SEARCH_PLACEHOLDER}
            aria-label={SEARCH_LABEL}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          {query && clearButton}
        </div>
        <button type="submit" disabled={!query.trim()} className="btn btn-primary">
          찾기
        </button>
      </form>
      <div className="hs__panel">
        <div className="hs__body">
          <WordSearchBody
            idPrefix={inputId}
            submitted={submitted}
            onRun={runSearch}
            onFill={fillQuery}
            replaceLinks={isMobile}
          />
        </div>
        {!isMobile && (
          <div className="hs__foot">
            <span>Enter 찾기 · Esc 닫기</span>
            {submitted && (
              <Link href={`/search?q=${encodeURIComponent(submitted)}`} prefetch={false}>
                결과 페이지로 크게 보기 ›
              </Link>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
