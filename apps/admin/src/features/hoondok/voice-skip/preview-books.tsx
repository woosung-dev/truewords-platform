"use client";

import type { PreviewBook, SkipSnippet } from "@truewords/api-client-ts/types";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { places, SkipText } from "./skip-text";

const FIRST = 3;

function Examples({ snippets, count }: { snippets: SkipSnippet[]; count: number }) {
  const [all, setAll] = useState(false);
  const shown = (all ? snippets : snippets.slice(0, FIRST)).map((snippet, at) => ({ snippet, id: `${at}` }));
  return (
    <>
      <ul className="space-y-2 text-sm leading-relaxed">
        {shown.map(({ snippet, id }) => (
          <li key={id}>
            <SkipText snippet={snippet} />
          </li>
        ))}
      </ul>
      {!all && snippets.length > FIRST && (
        <Button type="button" variant="ghost" size="sm" className="-ml-2.5" onClick={() => setAll(true)}>
          {count > snippets.length
            ? `${places(count)} 중 ${places(snippets.length)} 보기`
            : `${places(count)} 모두 보기`}
        </Button>
      )}
    </>
  );
}

/** 저장하면 달라지는 책과 문장. 소리가 바로 달라지는 책이 먼저 온다(서버가 정렬한다). */
export function PreviewBooks({ books, isNew }: { books: PreviewBook[]; isNew: boolean }) {
  return (
    <ul className="divide-y border-t">
      {books.map((book) => {
        const added = isNew
          ? places(book.added)
          : book.is_skipping
            ? `${places(book.added)}을 더 읽지 않음`
            : `새로 찾은 ${places(book.added)}, 지금은 읽음`;
        const removed = book.is_skipping
          ? `${places(book.removed)}을 다시 읽음`
          : `더는 찾지 않는 ${places(book.removed)}, 지금은 읽음`;
        const tone = book.is_skipping ? "font-medium" : "text-muted-foreground";
        return (
          <li key={book.volume} className="space-y-2 py-3">
            <h4 className="text-sm font-medium">{book.title}</h4>
            {book.added > 0 && (
              <div className="space-y-1">
                <p className={`text-sm ${tone}`}>{added}</p>
                <Examples snippets={book.added_examples} count={book.added} />
              </div>
            )}
            {book.removed > 0 && (
              <div className="space-y-1">
                <p className={`text-sm ${tone}`}>{removed}</p>
                <Examples snippets={book.removed_examples} count={book.removed} />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
