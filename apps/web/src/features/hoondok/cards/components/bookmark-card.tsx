// 예전 종이 책갈피 카드(`.bm`)에서 남은 글자 크기 단계. 사진 카드(photo-card.tsx)가 쓴다.
// 말씀은 원문 그대로 싣는다 — 줄임·편집 없음(결정 6). 글자 크기만 길이에 따라 네 단계로 줄인다.

/** 본문 길이 → 글자 크기 단계. 시안은 22~24px 을 Pretext 로 맞췄다 — 여기서는 글자 수로 근사한다. */
export function quoteSize(text: string): "l" | "m" | "s" | "xs" {
  const length = Array.from(text).length;
  if (length <= 48) return "l";
  if (length <= 80) return "m";
  if (length <= 130) return "s";
  return "xs";
}
