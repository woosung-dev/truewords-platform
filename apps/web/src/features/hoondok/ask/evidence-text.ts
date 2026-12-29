// 근거 말씀 글을 읽기 좋게 다시 잇는 순수 함수 — 근거 카드·전문 시트가 쓴다.
// 저장된 근거는 PDF 의 줄바꿈과 쪽 머리말이 그대로 든 검색 청크다. 글자는 바꾸지 않고 줄·문단만 다시 잇는다.
// 형광펜은 답이 그 근거를 설명한 줄과 글자가 가장 많이 겹치는 문장에 친다. 모델이 문장을 지목해 준 것이 아니라
// 화면이 고른 것이므로 "답과 가까운 부분" 으로만 부른다.

export type EvidencePart = { text: string; kind: "text" | "mark" | "ref" };
export type EvidencePara = {
  /** 문단 머리의 절 번호(천성경·참부모경). */
  verse?: string;
  parts: EvidencePart[];
};
export type EvidenceText = {
  paras: EvidencePara[];
  /** 형광펜 문장만 모은 것(글 순서). 없으면 빈 배열. */
  marked: string[];
  /** 청크가 문장 가운데에서 시작했을 수 있다 / 끝났다 — 화면이 "…" 로 알린다. */
  isCutBefore: boolean;
  isCutAfter: boolean;
};

/** 줄바꿈이 문단이 아니라 조판 폭 때문인 글(PDF)의 한 줄 최대 길이 `[가정]`. 이보다 긴 줄이 있으면 줄마다 문단이다(docx). */
const WRAPPED_LINE_MAX = 80;
/** 쪽 머리말 — "90    천일국 뜻길" · "천일국 뜻길    91". */
const PAGE_HEAD = /^(?:\d{1,4}\s{2,}\S.{0,24}|\S.{0,24}\s{2,}\d{1,4})$/;
/** 말씀 출처 괄호 — "(296-217, 1998.11.10)" · "(371-188, 02.2.27, p. 1197)" · 뒤에 붙는 "p. 1364". */
const REF = /\(\d{1,3}-\d{1,4},[^)]{4,30}\)(?:\s*p\.\s*\d+)?/g;
const ENDS_REF = /\)(?:\s*p\.\s*\d+)?$/;
const ENDS_SENTENCE = /[.?!…][’”'")]*$/;
const SENTENCE = /[\s\S]*?[.?!…][’”'")]*(?:\s+|$)|[\s\S]+$/g;
const VERSE = /^(\d{1,3})\s+(?=\D)/;
/** 형광펜 문장 수와, 답의 설명 줄과 겹쳐야 하는 글자쌍 수·점수 하한 `[가정]` — "입니다" 같은 어미만 겹친 문장을 거른다. */
const MARK_MAX = 2;
const MARK_MIN_PAIRS = 4;
const MARK_MIN_SCORE = 1.2;

/** 줄을 문단으로 다시 잇는다. 줄 끝에 공백이 남아 있으면 낱말 사이, 없으면 낱말 가운데에서 끊긴 것이다. */
export function reflowEvidence(text: string): string[] {
  const lines = text.split("\n").filter((line) => line.trim() && !PAGE_HEAD.test(line.trim()));
  const isWrapped = lines.every((line) => line.length <= WRAPPED_LINE_MAX);
  if (!isWrapped) return lines.map((line) => line.trim());
  const width = Math.max(0, ...lines.map((line) => line.trimEnd().length));
  const paras: string[] = [];
  let current = "";
  for (const line of lines) {
    const body = line.trimEnd();
    current += body;
    const isSentenceEnd = ENDS_SENTENCE.test(body);
    // 출처 괄호로 끝난 줄, 또는 문장이 끝났는데 줄이 눈에 띄게 짧은 줄 뒤가 문단 끝이다
    if (ENDS_REF.test(body) || (isSentenceEnd && body.length < width * 0.6)) {
      paras.push(current);
      current = "";
    } else if (line !== body || isSentenceEnd || body.endsWith(",")) {
      current += " ";
    }
  }
  if (current.trim()) paras.push(current.trim());
  return paras;
}

function pairs(text: string): Set<string> {
  const chars = text.replace(/[^0-9A-Za-z가-힣一-龥]/g, "");
  const found = new Set<string>();
  for (let i = 0; i < chars.length - 1; i += 1) found.add(chars.slice(i, i + 2));
  return found;
}

function splitPara(para: string): EvidencePart[] {
  const parts: EvidencePart[] = [];
  let from = 0;
  const pushText = (chunk: string) => {
    for (const sentence of chunk.match(SENTENCE) ?? []) parts.push({ text: sentence, kind: "text" });
  };
  for (const ref of para.matchAll(REF)) {
    pushText(para.slice(from, ref.index));
    parts.push({ text: ref[0], kind: "ref" });
    from = ref.index + ref[0].length;
  }
  pushText(para.slice(from));
  return parts;
}

/**
 * 근거 글을 문단·문장으로 나누고, `hint`(답이 이 근거를 설명한 줄)와 가장 가까운 문장에 형광펜을 친다.
 * hint 가 없거나 가까운 문장이 없으면 형광펜 없이 글만 돌려준다.
 */
export function readEvidence(text: string, hint = ""): EvidenceText {
  const raw = reflowEvidence(text);
  const paras: EvidencePara[] = raw.map((para) => {
    const verse = VERSE.exec(para);
    return verse ? { verse: verse[1], parts: splitPara(para.slice(verse[0].length)) } : { parts: splitPara(para) };
  });
  const wanted = pairs(hint);
  const scored: { part: EvidencePart; score: number }[] = [];
  if (wanted.size > 0) {
    for (const para of paras) {
      for (const part of para.parts) {
        if (part.kind !== "text") continue;
        const own = pairs(part.text);
        let hit = 0;
        for (const pair of own) if (wanted.has(pair)) hit += 1;
        // 겹친 수를 문장 길이의 제곱근으로 나눈다 — 긴 문장이 길다는 이유만으로, 짧은 문장이 짧다는 이유만으로 뽑히지 않게
        const score = hit / Math.sqrt(own.size || 1);
        if (hit >= MARK_MIN_PAIRS && score >= MARK_MIN_SCORE) scored.push({ part, score });
      }
    }
  }
  scored.sort((a, b) => b.score - a.score);
  for (const { part } of scored.slice(0, MARK_MAX)) part.kind = "mark";
  const last = raw.at(-1) ?? "";
  return {
    paras,
    marked: paras.flatMap((para) => para.parts.filter((part) => part.kind === "mark").map((part) => part.text.trim())),
    isCutBefore: paras.length > 0 && !paras[0].verse,
    isCutAfter: last.length > 0 && !ENDS_SENTENCE.test(last) && !ENDS_REF.test(last),
  };
}

/** 답에서 근거 번호 `[n]` 이 붙은 줄을 번호별로 모은다(번호는 카드 순서로 바꾼 뒤의 것). */
export function citedLines(answer: string): Map<number, string> {
  const found = new Map<number, string>();
  for (const line of answer.split("\n")) {
    for (const cite of line.matchAll(/\[(\d{1,2}(?:\s*,\s*\d{1,2})*)\]/g)) {
      for (const n of cite[1].split(",").map(Number)) found.set(n, `${found.get(n) ?? ""} ${line}`);
    }
  }
  return found;
}
