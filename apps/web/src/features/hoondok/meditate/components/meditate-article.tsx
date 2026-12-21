"use client";

import { BookOpen, Maximize2 } from "lucide-react";
import { Fragment, type ReactNode, useState } from "react";
import { IllustrationZoom } from "../../components/illustration-zoom";
import type { AiDailyImage, AiDailyToday } from "../api";
import { readingBlocks, type verifiedQuote } from "../reading";
import { imagesFor, rangeLabel, wordHeadLabel } from "../text";
import type { MeditatePrefs } from "./meditate-settings";

function Illustration({ image }: { image: AiDailyImage }) {
  const [isOpen, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  if (failed || !image.url.trim()) return null;
  const alt = image.caption || (image.kind === "scene" ? "일상 장면" : "개념 그림");
  // 직접 올린 사진도 있어 편집자가 AI 삽화로 표시한 그림에만 배지를 붙인다.
  const isAi = image.caption?.startsWith("AI 삽화 · ");
  return (
    <figure className="md-fig">
      <button
        className="md-fig__button"
        type="button"
        aria-haspopup="dialog"
        aria-label={`그림 크게 보기 · ${alt}`}
        onClick={() => setOpen(true)}
      >
        {/* biome-ignore lint/performance/noImgElement: 원본에 대한 권리 검사를 거치므로 최적화 캐시를 쓰지 않는다 */}
        <img
          src={image.url}
          width={image.width}
          height={image.height}
          alt={alt}
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
        />
        {isAi && <span className="md-fig__badge">AI 삽화</span>}
        <Maximize2 className="md-fig__zoom" size={16} aria-hidden="true" />
      </button>
      {image.caption && !isAi && <figcaption>{image.caption}</figcaption>}
      {isOpen && (
        <IllustrationZoom
          label="그림 크게 보기"
          src={image.url}
          alt={alt}
          caption={image.caption}
          onClose={() => setOpen(false)}
        />
      )}
    </figure>
  );
}

export function Illustrations({ images }: { images: AiDailyImage[] }) {
  return images.map((image) => <Illustration key={image.id} image={image} />);
}

// 해설에서만 소제목과 굵은 글씨를 허용한다. HTML이나 외부 이미지·링크는 실행하지 않는다.
function Emphasis({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let offset = 0;
  for (const match of text.matchAll(/\*\*([^*]+)\*\*/g)) {
    parts.push(text.slice(offset, match.index), <strong key={match.index}>{match[1]}</strong>);
    offset = match.index + match[0].length;
  }
  return (
    <>
      {parts}
      {text.slice(offset)}
    </>
  );
}

type Quote = NonNullable<ReturnType<typeof verifiedQuote>>;

function QuoteBlock({ quote, book, onOpen }: { quote: Quote; book: string; onOpen: () => void }) {
  return (
    <figure className="md-pullquote">
      <blockquote>{quote.sentence}</blockquote>
      <figcaption>
        <button type="button" onClick={onOpen} aria-haspopup="dialog">
          <BookOpen size={16} aria-hidden="true" />
          {book} · {quote.paragraph}항 <span className="md-pullquote__link">원문 보기</span>
        </button>
      </figcaption>
    </figure>
  );
}

function groundLabel(content: AiDailyToday) {
  const { grounds } = content.content;
  if (!grounds?.length) return rangeLabel(content);
  const continuous = grounds.length > 1 && grounds.every((n, i) => n === grounds[0] + i);
  const label = continuous ? `${grounds[0]}–${grounds.at(-1)}` : grounds.join("·");
  const chapter = /제(\d+)편.*?제(\d+)장.*?(\d+)절/.exec(content.location_label);
  return chapter ? `${chapter[1]}편 ${chapter[2]}장 ${chapter[3]}절 · ${label}항` : `${label}항`;
}

export function MeditateArticle({
  content,
  step,
  prefs,
  quote,
  onOpenQuote,
}: {
  content: AiDailyToday;
  step: 2 | 3 | 4;
  prefs: MeditatePrefs;
  quote: Quote | null;
  onOpenQuote: () => void;
}) {
  const { rich, illustrations } = prefs;
  const draft = content.content;
  const title = step === 2 ? "말씀 해설" : step === 3 ? "적용 도움말" : "기도문";
  const body = step === 2 ? draft.discover_explanation : step === 3 ? draft.apply_explanation : draft.prayer;
  const blocks = readingBlocks(body);
  const book = wordHeadLabel(content);
  const citation = step === 2 && rich && quote && <QuoteBlock quote={quote} book={book} onOpen={onOpenQuote} />;
  const last = blocks.length - 1;
  return (
    <article className="md-article" aria-label={title}>
      {step === 2 && rich && <p className="md-lead">{draft.discover_question}</p>}
      {illustrations && step !== 4 && <Illustrations images={imagesFor(content.images, step === 2 ? "s2" : "s3")} />}
      <h3 className="md-article__label">
        {title}
        {step === 2 && (
          <small>
            {content.work_title} {groundLabel(content)}
          </small>
        )}
        {step === 4 && <small>내 말로 바꿔 드려도 좋아요</small>}
      </h3>
      <div className="md-copy">
        {rich ? (
          blocks.map(({ text, heading, start }, i) => (
            <Fragment key={start}>
              {i === last && i > 0 && citation}
              {heading ? (
                <h4>{text}</h4>
              ) : (
                <p className={step === 4 && i === 0 && text === "하늘부모님," ? "md-invocation" : undefined}>
                  <Emphasis text={text} />
                </p>
              )}
            </Fragment>
          ))
        ) : (
          <p>{blocks.map(({ text }) => text.replace(/\*\*([^*]+)\*\*/g, "$1")).join(" ")}</p>
        )}
        {last === 0 && citation}
      </div>
    </article>
  );
}
