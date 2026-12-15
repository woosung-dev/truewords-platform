// 미리보기 전용 — 서버 엔진(app/modules/safety/term_substitution.py)과 같은 규칙으로 바꾼다.
// 실제 답변은 서버가 바꾸며, 이 파일은 관리자가 결과를 눈으로 확인하는 용도다.

export interface TermRule {
  source: string;
  target: string;
}

/** 바뀌지 않은 글은 from 이 없고, 바뀐 조각은 원래 글(조사 포함)을 from 에 둔다. */
export interface Segment {
  text: string;
  from?: string;
}

// (받침 있을 때, 받침 없을 때). 긴 후보를 먼저 본다.
const JOSA_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["이여", "여"],
  ["으로", "로"],
  ["은", "는"],
  ["이", "가"],
  ["을", "를"],
  ["과", "와"],
  ["아", "야"],
];

const isSyllable = (ch: string | undefined) => ch !== undefined && ch >= "가" && ch <= "힣";
const finalOf = (ch: string) => (ch.charCodeAt(0) - 0xac00) % 28;

function hasBatchim(ch: string, pair: readonly [string, string]): boolean {
  const final = finalOf(ch);
  // ㄹ 받침은 "으로" 가 아니라 "로"
  if (pair[0] === "으로") return final !== 0 && final !== 8;
  return final !== 0;
}

function fixJosa(source: string, target: string, text: string, at: number): [number, string] {
  const srcLast = source.at(-1);
  const tgtLast = target.at(-1);
  if (!srcLast || !tgtLast || !isSyllable(srcLast) || !isSyllable(tgtLast)) return [0, ""];
  for (const pair of JOSA_PAIRS) {
    const current = hasBatchim(srcLast, pair) ? pair[0] : pair[1];
    if (!text.startsWith(current, at)) continue;
    // 한 글자 조사 뒤에 한글이 이어지면 조사가 아니다(아멘이다)
    if (current.length === 1 && pair[0] !== "으로" && isSyllable(text[at + 1])) return [0, ""];
    return [current.length, hasBatchim(tgtLast, pair) ? pair[0] : pair[1]];
  }
  return [0, ""];
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** 긴 표현부터 한 번만 바꾼다(바꾼 결과를 다시 바꾸지 않는다). */
export function substituteSegments(text: string, rules: TermRule[]): Segment[] {
  const targets = new Map(rules.filter((r) => r.source).map((r) => [r.source, r.target]));
  if (targets.size === 0) return [{ text }];
  const ordered = [...targets.keys()].sort((a, b) => b.length - a.length);
  const pattern = new RegExp(ordered.map(escapeRegExp).join("|"), "g");
  const out: Segment[] = [];
  let pos = 0;
  for (const m of text.matchAll(pattern)) {
    const start = m.index;
    if (start < pos) continue; // 앞 낱말의 조사로 이미 먹은 자리
    const source = m[0];
    const target = targets.get(source) ?? source;
    const end = start + source.length;
    const [josaLen, josa] = fixJosa(source, target, text, end);
    if (start > pos) out.push({ text: text.slice(pos, start) });
    out.push({ text: target + josa, from: text.slice(start, end + josaLen) });
    pos = end + josaLen;
  }
  if (pos < text.length) out.push({ text: text.slice(pos) });
  return out;
}

export function applyTermRules(text: string, rules: TermRule[]): string {
  return substituteSegments(text, rules)
    .map((s) => s.text)
    .join("");
}
