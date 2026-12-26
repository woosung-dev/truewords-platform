import type { SkipSnippet } from "@truewords/api-client-ts/types";
import { cn } from "@/lib/utils";

/** 찾은 글자를 회색으로 칠한 문장. `dimmed` 는 사용자 책 화면처럼 글자도 흐리게 한다. */
export function SkipText({ snippet, dimmed }: { snippet: SkipSnippet; dimmed?: boolean }) {
  return (
    <span className="whitespace-pre-line [overflow-wrap:anywhere]">
      {snippet.before}
      <mark
        className={cn("rounded-sm px-0.5", dimmed ? "bg-muted text-muted-foreground" : "bg-border text-foreground")}
      >
        {snippet.skipped}
      </mark>
      {snippet.after}
    </span>
  );
}

/** 찾은 글자가 있는 줄만 — 앞뒤 문단까지 보일 자리가 없는 한 줄 안내에 쓴다. */
export const oneLine = ({ before, skipped, after }: SkipSnippet): SkipSnippet => ({
  before: before.slice(before.lastIndexOf("\n") + 1),
  skipped,
  after: after.split("\n")[0],
});

export const places = (count: number) => `${count.toLocaleString("ko-KR")}곳`;
