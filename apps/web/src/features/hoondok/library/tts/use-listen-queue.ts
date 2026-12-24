"use client";

// 듣기 목록. 듣기를 시작한 구간 뒤에 다음 구간을 이어 붙여, 구간이 바뀌어도 같은 재생이 끊기지 않게 한다.
// 단락 번호는 목록 전체에서 센다. 재생 콜백은 화면이 꺼진 동안에도 돌아서 렌더를 기다리지 않고 ref 를 읽고,
// 같은 값을 상태로도 두어 화면이 "몇 번째 단락"을 그린다. 본문은 권리 때문에 쿼리 캐시에 넣지 않는다.
import { useCallback, useRef, useState } from "react";
import type { SpeechParagraph } from "./use-speech-reader";

/** 듣기 단위 하나 — 원문 뷰의 한 구간 */
export type ListenSection = { page: number; paragraphs: SpeechParagraph[]; hasNext: boolean };

/** 재생기가 읽을 단락을 묻는 곳. 함수 참조는 바뀌지 않는다. */
export type ListenSource = {
  at: (index: number) => SpeechParagraph | undefined;
  /** 다음 구간을 받아 잇는다. 더 없으면 null, 받지 못했으면 false 로 끝난다. */
  extend: () => Promise<boolean> | null;
  /** 고른 시간이 다 됐는가. 문장 하나가 끝날 때마다 묻는다. */
  shouldRest: () => boolean;
};

/** 이어질 구간도 듣는 시간도 없는 짧은 글 하나 */
export function singleSource(paragraphs: SpeechParagraph[]): ListenSource {
  return { at: (index) => paragraphs[index], extend: () => null, shouldRest: () => false };
}

type Queue = { key: string | number; sections: ListenSection[] };

export function useListenQueue(
  shown: ListenSection | null,
  /** 바뀌면 목록을 비운다 */
  resetKey: string | number,
  loadSection: (page: number) => Promise<ListenSection>,
) {
  const [queue, setQueue] = useState<Queue>({ key: resetKey, sections: [] });
  const latest = useRef(queue);
  const loading = useRef<{ from: Queue; request: Promise<boolean> } | null>(null);
  const sections = queue.key === resetKey ? queue.sections : [];

  const replace = useCallback((next: Queue) => {
    latest.current = next;
    setQueue(next);
  }, []);
  /** 지금 보이는 구간부터 새 목록을 만든다. */
  const begin = useCallback(
    () => replace({ key: resetKey, sections: shown ? [shown] : [] }),
    [replace, resetKey, shown],
  );

  const at = useCallback((index: number): SpeechParagraph | undefined => {
    let rest = index;
    for (const { paragraphs } of latest.current.sections) {
      if (rest < paragraphs.length) return paragraphs[rest];
      rest -= paragraphs.length;
    }
    return undefined;
  }, []);

  const extend = useCallback((): Promise<boolean> | null => {
    const from = latest.current;
    const last = from.sections.at(-1);
    if (!last?.hasNext) return null;
    if (loading.current?.from === from) return loading.current.request;
    const append = (next: ListenSection) => {
      if (latest.current !== from) return false; // 기다리는 사이 다른 자리에서 새로 듣기 시작했다
      replace({ key: from.key, sections: [...from.sections, next] });
      return true;
    };
    const giveUp = () => {
      loading.current = null; // 다음에 다시 받아 본다
      return false;
    };
    const request = loadSection(last.page + 1).then(append, giveUp);
    loading.current = { from, request };
    return request;
  }, [loadSection, replace]);

  /** 목록 번호 → 그 단락이 있는 구간과 구간 안 번호. 목록이 비었으면 지금 보이는 구간이다. */
  function locate(index: number): { section: ListenSection | null; index: number } {
    let rest = index;
    for (const section of sections) {
      if (rest < section.paragraphs.length) return { section, index: rest };
      rest -= section.paragraphs.length;
    }
    return { section: sections.at(-1) ?? shown, index: 0 };
  }

  return { isEmpty: sections.length === 0, begin, at, extend, locate };
}
