"use client";

// [확인 필요] 3권 기준(3차 b): 최근 읽은 책 → 핀(즐겨찾기) → 서고 목록 앞 순서, 같은 책은 한 번만. 비로그인은 목록 앞 3권.
import { useQuery } from "@tanstack/react-query";
import type { LibraryItem, LibraryWork, ReadingPositionItem } from "@truewords/api-client-ts/types";
import { BookOpen, Leaf, Sunrise } from "lucide-react";
import Link from "next/link";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { seriesHref } from "../../library/api";
import { libraryQueryOptions } from "../../library/library-query";
import { useReadingPositions } from "../../library/use-reading";
import { useFavorites } from "../../menu/favorites";

export type ShelfBook = { series: string; title: string; isReading: boolean };

const SHELF_SIZE = 3;

/**
 * 표지 3권. works 는 서고 기본 목록 순서 그대로다.
 * 로그인: 최근 읽은 책(읽던 기록 순) → 핀 → 목록 앞. 서고에 없는 책은 건너뛴다. 가장 최근 책에 "읽는 중"을 단다.
 * 비로그인: 목록 앞 3권, "읽는 중" 없음 [가정].
 */
export function pickShelfBooks({
  works,
  items,
  positions,
  pinnedSeries,
  isLoggedIn,
}: {
  works: readonly LibraryWork[];
  items: readonly LibraryItem[];
  positions: readonly ReadingPositionItem[];
  pinnedSeries: readonly string[];
  isLoggedIn: boolean;
}): ShelfBook[] {
  const bySeries = new Map(works.map((work) => [work.series, work]));
  // 읽던 기록에 책(series)이 비어 오면 서고 권 목록에서 그 권의 책을 찾는다
  const seriesOfVolume = new Map(items.map((item) => [item.volume, item.book_series]));
  const recent = isLoggedIn
    ? positions.map((position) => position.series ?? seriesOfVolume.get(position.volume) ?? null)
    : [];
  const reading = recent.find((series) => series !== null && bySeries.has(series)) ?? null;
  const listed = works.map((work) => work.series);
  const order = isLoggedIn ? [...recent, ...pinnedSeries, ...listed] : listed;

  const books: ShelfBook[] = [];
  const seen = new Set<string>();
  for (const series of order) {
    const work = series === null ? undefined : bySeries.get(series);
    if (!work || seen.has(work.series)) continue;
    seen.add(work.series);
    books.push({ series: work.series, title: work.title, isReading: work.series === reading });
    if (books.length === SHELF_SIZE) break;
  }
  return books;
}

export function HomePcShelf() {
  const { user, isLoading } = useCurrentUser();
  const isLoggedIn = Boolean(user);
  const positions = useReadingPositions(isLoggedIn);
  const favorites = useFavorites();
  const library = useQuery({ ...libraryQueryOptions, retry: false, staleTime: 0 });

  const isReady = !isLoading && !positions.isPending && library.isSuccess;
  const books = isReady
    ? pickShelfBooks({
        works: library.data.works ?? [],
        items: library.data.items,
        positions: positions.items,
        pinnedSeries: favorites.works.map((work) => work.series),
        isLoggedIn,
      })
    : [];

  const covers = new Map(library.data?.works?.map((work) => [work.series, work.cover_url]));
  return (
    <section className="home-shelf" aria-labelledby="home-shelf-title">
      <div className="home-shelf__head">
        <h2 className="home-shelf__title" id="home-shelf-title">
          말씀 서고
        </h2>
        <Link className="home-shelf__all" href="/library">
          서고 전체 보기 <span aria-hidden="true">→</span>
        </Link>
      </div>
      {/* 불러오는 동안 표지 자리만 잡는다. 못 읽으면 표지 없이 전체 보기만 남는다 */}
      {!isReady && !library.isError ? (
        <div className="home-shelf__books" aria-hidden="true">
          <span className="home-shelf__slot" />
          <span className="home-shelf__slot" />
          <span className="home-shelf__slot" />
        </div>
      ) : (
        books.length > 0 && (
          <ul className="home-shelf__books">
            {books.map((book, index) => {
              const cover = covers.get(book.series);
              const Icon = [Leaf, Sunrise, BookOpen][index] ?? BookOpen;
              return (
                <li key={book.series} className="home-shelf__book">
                  <Link className="home-shelf__cover" href={seriesHref(book.series)}>
                    {book.isReading && <span className="home-shelf__now">읽는 중</span>}
                    {cover && (
                      // biome-ignore lint/performance/noImgElement: 말씀 서고와 같은 표지 경로를 쓴다.
                      <img
                        key={cover}
                        className="home-shelf__image"
                        src={cover}
                        alt=""
                        loading="lazy"
                        onError={(event) => {
                          event.currentTarget.hidden = true;
                        }}
                      />
                    )}
                    <Icon size={23} aria-hidden="true" />
                    <span className="home-shelf__t">{book.title}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )
      )}
    </section>
  );
}
