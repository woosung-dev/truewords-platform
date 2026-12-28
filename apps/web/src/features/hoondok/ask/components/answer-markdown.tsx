"use client";

// AI 답 본문 렌더러 — AI 질문 상세가 쓴다.
// 모델은 `### 소제목`·`**강조**`·`- 목록` 마크다운으로 답한다. 문자열 그대로 두면 기호가 화면에 노출된다.
// 원시 HTML 은 react-markdown 기본값대로 렌더하지 않고, 링크는 외부 이동을 막으려 글자로만 남긴다.
// 이미지는 그리지 않는다 — 공개 질문으로 게시된 답의 `![](외부 URL)` 이 보는 사람마다 외부 요청을 내지 않게 한다.
// `[n] 출처 — 설명` 으로 시작하는 목록 줄은 그 근거의 전문 시트를 여는 줄로 그린다(번호 꼬리표는 근거 카드와 같은 모양).
import { Children, type ReactNode, useMemo } from "react";
import ReactMarkdown, { type Components } from "react-markdown";

const COMPONENTS: Components = {
  h1: ({ children }) => <p className="ai-note__head">{children}</p>,
  h2: ({ children }) => <p className="ai-note__head">{children}</p>,
  h3: ({ children }) => <p className="ai-note__head">{children}</p>,
  h4: ({ children }) => <p className="ai-note__head">{children}</p>,
  p: ({ children }) => <p className="ai-note__body">{children}</p>,
  ul: ({ children }) => <ul className="ai-note__list">{children}</ul>,
  ol: ({ children }) => <ol className="ai-note__list">{children}</ol>,
  a: ({ children }) => <span>{children}</span>,
  img: () => null,
};

/** 목록 줄 머리의 `[n]` 과 출처 이름(" — " 앞)을 떼어 낸다. 근거 카드에 없는 번호면 null. */
function leadingCite(children: ReactNode, count: number) {
  const [first, ...rest] = Children.toArray(children);
  if (typeof first !== "string") return null;
  const head = /^\s*\[(\d{1,2})\]\s*/.exec(first);
  const n = head ? Number(head[1]) : 0;
  if (!head || n < 1 || n > count) return null;
  const text = first.slice(head[0].length);
  const dash = text.indexOf(" — ");
  return dash < 0
    ? { n, name: "", rest: [text, ...rest] }
    : { n, name: text.slice(0, dash), rest: [text.slice(dash), ...rest] };
}

export function AnswerMarkdown({
  answer,
  citeCount = 0,
  onCite,
}: {
  answer: string;
  /** 근거 카드 수. `[n]` 이 이 범위일 때만 근거 줄로 그린다. */
  citeCount?: number;
  /** 근거 줄을 누르면 그 근거(0부터)의 전문 시트를 연다. 없으면 보통 목록으로 둔다. */
  onCite?: (index: number) => void;
}) {
  const components = useMemo<Components>(() => {
    if (!onCite || citeCount === 0) return COMPONENTS;
    return {
      ...COMPONENTS,
      li: ({ children }) => {
        const cite = leadingCite(children, citeCount);
        if (!cite) return <li>{children}</li>;
        return (
          <li className="ask-cite">
            <button type="button" className="ask-cite__b" onClick={() => onCite(cite.n - 1)}>
              <span className="ask-num ask-num--sm" aria-hidden="true">
                {cite.n}
              </span>
              <span>
                <span className="sr-only">{`근거 ${cite.n} `}</span>
                {cite.name && <b>{cite.name}</b>}
                {cite.rest}
              </span>
            </button>
          </li>
        );
      },
    };
  }, [citeCount, onCite]);
  return <ReactMarkdown components={components}>{answer}</ReactMarkdown>;
}
