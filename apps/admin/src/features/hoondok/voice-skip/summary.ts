import type { PreviewBook } from "@truewords/api-client-ts/types";
import { places } from "./skip-text";

const WIDE_PERCENT = 5;
const total = (books: PreviewBook[], key: "added" | "removed") => books.reduce((sum, book) => sum + book[key], 0);

function sentence(added: number, removed: number, words: { more: [string, string]; less: string }): string {
  const parts = [
    added > 0 && `${places(added)}을 ${removed > 0 ? words.more[1] : words.more[0]}`,
    removed > 0 && `${places(removed)}을 ${words.less}`,
  ];
  return `${parts.filter(Boolean).join(" ")}.`;
}

/** 저장 버튼 옆 한 줄 — 지금 소리가 달라지는 책 먼저, 읽고 있는 책에서 새로 찾은 곳은 그다음. */
export function changeSummary(books: PreviewBook[], isNew: boolean): string {
  if (books.length === 0) return isNew ? "찾은 곳이 없습니다." : "찾는 곳이 전과 같습니다.";
  if (isNew) return `모두 ${places(total(books, "added"))}을 찾았습니다.`;
  const now = books.filter((book) => book.is_skipping);
  const later = books.filter((book) => !book.is_skipping);
  const lines = [
    now.length === 0
      ? "지금 소리가 달라지는 책은 없습니다."
      : `${now.length === 1 ? now[0].title : `책 ${now.length}권`}에서 ${sentence(total(now, "added"), total(now, "removed"), { more: ["더 읽지 않습니다", "더 읽지 않고"], less: "다시 읽습니다" })}`,
  ];
  if (later.length > 0) {
    const changed = sentence(total(later, "added"), total(later, "removed"), {
      more: ["새로 찾았습니다", "새로 찾고"],
      less: "더는 찾지 않습니다",
    });
    lines.push(`다른 책에서는 ${changed}`);
  }
  return lines.join(" ");
}

/** 새로 찾은 글자가 본문의 5%를 넘으면 식이 너무 넓은 것일 수 있다. */
export function wideWarning(books: PreviewBook[]): string {
  const widest = [...books].sort((a, b) => b.added_percent - a.added_percent)[0];
  if (!widest || widest.added_percent < WIDE_PERCENT) return "";
  return `${widest.title} 본문의 ${widest.added_percent}%가 걸립니다. 식이 너무 넓은지 확인해 주세요.`;
}
