import type { Verse } from "./text";

// 편집자의 줄바꿈을 우선한다. 줄바꿈 없는 예전 긴 해설만 문장 사이에서 나눈다.
// 새김 원문은 밑줄의 글자 위치를 보존해야 하므로 이 함수를 거치지 않는다.
export function readingBlocks(body: string) {
  let lines = body.trim().split(/\r?\n+/);
  if (lines.length === 1 && body.length > 150) {
    const chunks: string[] = [];
    let part = "";
    for (const sentence of body.split(/(?<=[.!?])\s+/)) {
      if (part.length >= 80) {
        chunks.push(part);
        part = "";
      }
      part += (part ? " " : "") + sentence;
    }
    if (part) chunks.push(part);
    lines = chunks;
  }
  return Array.from(lines.join("\n").matchAll(/[^\r\n]+/g), (match) => {
    const text = match[0].trim();
    return { start: match.index, heading: /^##\s+/.test(text), text: text.replace(/^##\s+/, "") };
  }).filter((block) => block.text);
}

// 밑줄 위치를 찾는 부분 일치만으로는 인용하지 않는다. 편성된 항 안에 문장 전체가 있어야 한다.
export function verifiedQuote(verses: Verse[], paragraph: number, sentence: string) {
  const verse = verses.find((v) => v.n === paragraph);
  const compact = (value: string) => value.replace(/\s+/g, "");
  const key = compact(sentence);
  return verse && key && compact(verse.sentences.join(" ")).includes(key)
    ? { paragraph, sentence: sentence.trim() }
    : null;
}
