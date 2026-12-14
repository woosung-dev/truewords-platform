// 책 선택 목록의 표시 이름. "문선명선생 말씀선집"처럼 제목이 같은 책이 수백 권이라
// 권 이름(volume)을 함께 붙여 "문선명선생 말씀선집 · 001권" 식으로 구분한다.
export function bookLabel(title: string | null | undefined, volume: string | null | undefined): string {
  const t = (title ?? "").trim();
  const v = (volume ?? "").trim();
  if (!t) return v;
  if (!v || t.includes(v)) return t;
  return `${t} · ${v}`;
}
