"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import Link from "next/link";
import type { ReactNode } from "react";
import { type NoticeCategoryPublic, type NoticeSummary, noticesAPI } from "../api";
import { formatNoticeDate } from "../format";
import { noticesKey } from "../query-keys";

// 공지 게시판 목록. 블로그 글 목록처럼 얇은 선으로만 나누고, 강조는 굵기로만 한다(색 배지·숫자 배지 없음).
// 분류 칩은 "전체" + 게시 글이 있는 분류(서버 categories). 분류가 하나도 없으면 칩 줄을 그리지 않는다.

type Props = {
  category: string | null;
  onCategoryChange: (category: string | null) => void;
  /** 공지가 하나도 없을 때 보일 빈 상태 */
  empty: ReactNode;
};

export function NoticesPanel({ category, onCategoryChange, empty }: Props) {
  const query = useInfiniteQuery({
    queryKey: noticesKey(category),
    queryFn: ({ pageParam }) => noticesAPI.list(category, pageParam),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page * last.page_size < last.total ? last.page + 1 : undefined),
  });

  if (query.isLoading) {
    return <span className="skeleton ac-skel--hero" role="status" aria-busy="true" aria-label="불러오는 중" />;
  }
  if (query.isError || !query.data) {
    return (
      <div className="nt-error" role="alert">
        <p>공지를 불러오지 못했어요.</p>
        <button type="button" className="btn btn-ghost" onClick={() => void query.refetch()}>
          다시 시도
        </button>
      </div>
    );
  }

  const pages = query.data.pages;
  const categories = pages[0]?.categories ?? [];
  const items = pages.flatMap((p) => p.items);
  // 고른 분류가 사라졌으면(지워졌거나 글이 모두 내려감) 칩에서는 전체로 보이게 한다
  const selected = category && categories.some((c) => c.id === category) ? category : null;

  return (
    <div className="nt">
      {categories.length > 0 && (
        <CategoryChips categories={categories} selected={selected} onChange={onCategoryChange} />
      )}
      {items.length === 0 ? (
        category ? (
          <div className="nt-error">
            <p>이 분류에는 공지가 없어요.</p>
            <button type="button" className="btn btn-ghost" onClick={() => onCategoryChange(null)}>
              전체 공지 보기
            </button>
          </div>
        ) : (
          empty
        )
      ) : (
        <ul className="nt-list" aria-label="공지 목록">
          {items.map((item) => (
            <NoticeRow key={item.id} item={item} showCategory={!selected} />
          ))}
        </ul>
      )}
      {query.hasNextPage && (
        <button
          type="button"
          className="btn btn-ghost nt-more"
          disabled={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          {query.isFetchingNextPage ? "불러오는 중" : "더 보기"}
        </button>
      )}
    </div>
  );
}

function CategoryChips({
  categories,
  selected,
  onChange,
}: {
  categories: NoticeCategoryPublic[];
  selected: string | null;
  onChange: (category: string | null) => void;
}) {
  const options = [{ id: null, name: "전체" }, ...categories];
  return (
    <fieldset className="nt-chips" aria-label="공지 분류">
      {options.map((option) => (
        <button
          key={option.id ?? "all"}
          type="button"
          className="nt-chip"
          aria-pressed={selected === option.id}
          onClick={() => onChange(option.id)}
        >
          {option.name}
        </button>
      ))}
    </fieldset>
  );
}

function NoticeRow({ item, showCategory }: { item: NoticeSummary; showCategory: boolean }) {
  const date = formatNoticeDate(item.published_at);
  return (
    <li className={item.pinned ? "is-pinned" : undefined}>
      <Link className="nt-row" href={`/notices/${item.id}`}>
        <span className="nt-row__meta">
          {item.pinned && <span className="nt-row__pin">고정</span>}
          {showCategory && item.category && <span className="nt-row__cat">{item.category.name}</span>}
          <time dateTime={item.published_at}>{date}</time>
        </span>
        <span className="nt-row__title">{item.title}</span>
        {item.excerpt && <span className="nt-row__excerpt">{item.excerpt}</span>}
      </Link>
    </li>
  );
}
