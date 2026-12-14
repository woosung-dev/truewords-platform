// 공개 요약 ↔ 원문 목차 칸 연결. 서버의 section_position 은 편 아래 한 단계(장·연설문·창조원리의 절)다.
// 참부모경처럼 그 아래에 절(3단계) 칸이 따로 있는 권은 요약 group_title 의 마지막 조각(절 제목)과 같은 이름의
// 하위 칸을 찾아 그 절에 붙인다. 못 찾으면 section_position 칸 그대로 둔다.

type TocSection = {
  position: number;
  level: number;
  title: string;
  start_chunk_index: number;
  end_chunk_index: number;
};
type Linkable = { section_position?: number | null; group_title: string };

function norm(text: string): string {
  return text.replace(/\s+/g, "");
}

/** group_title 의 마지막 조각에서 "1절 ", "제1절 ", "1. " 같은 번호와 끝의 "(날짜)" 를 뗀 제목 */
export function leafTitle(groupTitle: string): string {
  const last = groupTitle.split(" · ").filter(Boolean).at(-1) ?? "";
  return last
    .replace(/^(제?\s*\d+\s*절|\d+\.)\s*/, "")
    .replace(/\s*\([^)]*\)\s*$/, "")
    .trim();
}

/** 요약이 붙는 목차 칸 위치 — 같은 제목의 하위 절 칸이 있으면 그 칸, 없으면 section_position */
export function summaryHome(item: Linkable, sections: readonly TocSection[]): number | null {
  const position = item.section_position ?? null;
  if (position === null) return null;
  const parent = sections.find((section) => section.position === position);
  if (!parent) return position;
  const title = norm(leafTitle(item.group_title));
  const child = sections.find(
    (section) =>
      section.level > parent.level &&
      section.start_chunk_index >= parent.start_chunk_index &&
      section.start_chunk_index <= parent.end_chunk_index &&
      norm(section.title) === title,
  );
  return child?.position ?? position;
}

/** 목차 칸 하나에 걸린 공개 요약. 장 칸은 그 아래 절 요약까지 모두, 절 칸은 그 절 요약만 모은다.
 *  scope 는 화면 문구("이 장의 AI 요약" / "이 절의 AI 요약")에 쓴다. */
export function summariesAt<T extends Linkable>(
  items: readonly T[],
  sections: readonly TocSection[],
  position: number | null | undefined,
): { items: T[]; scope: "장" | "절" } {
  if (position == null) return { items: [], scope: "장" };
  const matched = items.filter(
    (item) => item.section_position === position || summaryHome(item, sections) === position,
  );
  const isLeaf = matched.length > 0 && matched.every((item) => item.section_position !== position);
  return { items: matched, scope: isLeaf ? "절" : "장" };
}

/** 목차에 "AI 요약" 표지를 붙일 칸들 — 장과, 하위 절 칸이 있으면 그 절까지 */
export function summaryPositionSet(items: readonly Linkable[], sections: readonly TocSection[]): Set<number> {
  const positions = new Set<number>();
  for (const item of items) {
    if (item.section_position != null) positions.add(item.section_position);
    const home = summaryHome(item, sections);
    if (home !== null) positions.add(home);
  }
  return positions;
}
