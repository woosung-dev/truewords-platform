import { queryOptions } from "@tanstack/react-query";
import type { LibraryCategoryPublic, LibraryWork } from "@truewords/api-client-ts/types";
import { LIBRARY_KEY, sectionsKey } from "../query-keys";
import { libraryAPI } from "./api";

/** 서고 목록 쿼리의 키·함수. staleTime 은 호출처마다 다르게 두므로 여기서 정하지 않는다. */
export const libraryQueryOptions = queryOptions({ queryKey: LIBRARY_KEY, queryFn: () => libraryAPI.list() });

/** 권의 장 목차(API-HD-024) 쿼리. 서고·원문·나의 기록·홈 이어 읽기가 캐시 한 칸을 함께 쓰므로 옵션도 하나로 둔다. */
export const sectionsQueryOptions = (volume: string) =>
  queryOptions({
    queryKey: sectionsKey(volume),
    queryFn: ({ signal }) => libraryAPI.sections(volume, signal),
    retry: false,
    staleTime: 0,
  });

/** 서고 칩 하나. key 는 필터 상태 값이다(분류는 "c:{id}", 기타는 "etc") */
export type ShelfCategory = { key: string; name: string; works: LibraryWork[] };

/** 서고 칩으로 보일 분류. 서버가 보낸 공개 분류(숨긴 분류는 오지 않는다)를 그 순서대로 두고, 안의 책도 분류에 넣은 순서를 따른다.
 *  지금 서고에 책이 없는 분류는 뺀다 [가정]. 어느 분류에도 없는 책은 맨 끝 "기타"로 묶는다.
 *  분류가 하나도 없거나 책이 든 분류가 없으면 빈 배열이다 — 칩 줄을 숨긴다(분류 0개로 시작). */
export function shelfCategories(
  works: LibraryWork[],
  categories: LibraryCategoryPublic[] | undefined,
): ShelfCategory[] {
  const bySeries = new Map(works.map((work) => [work.series, work]));
  const placed = new Set<string>();
  const groups: ShelfCategory[] = [];
  for (const category of categories ?? []) {
    const inside: LibraryWork[] = [];
    for (const series of category.series) {
      const work = bySeries.get(series);
      // 시리즈는 분류 하나에만 속한다 — 겹쳐 오면 먼저 나온 분류에 둔다
      if (!work || placed.has(series)) continue;
      placed.add(series);
      inside.push(work);
    }
    if (inside.length > 0) groups.push({ key: `c:${category.id}`, name: category.name, works: inside });
  }
  if (groups.length === 0) return [];
  const rest = works.filter((work) => !placed.has(work.series));
  return rest.length > 0 ? [...groups, { key: "etc", name: "기타", works: rest }] : groups;
}
