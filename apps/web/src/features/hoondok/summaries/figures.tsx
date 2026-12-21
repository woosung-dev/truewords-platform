"use client";

import type { SummaryPublicImage } from "@truewords/api-client-ts/types";
import { Maximize2 } from "lucide-react";
import { useState } from "react";
import { IllustrationZoom } from "../components/illustration-zoom";

const LABEL = { concept: "개념", scene: "장면" } as const;
type Kind = keyof typeof LABEL;

/** 개념·장면 그림 두 장을 토글로 보여 주고, 크게 보기로 화면 가득 펼친다. 한 장뿐이면 토글 없이 그 그림만. */
export function SummaryFigures({ images, id }: { images: SummaryPublicImage[]; id?: string }) {
  const ordered = (["concept", "scene"] as const)
    .map((kind) => images.find((image) => image.kind === kind))
    .filter((image): image is SummaryPublicImage => Boolean(image));
  const [selected, setSelected] = useState<Kind>(ordered[0]?.kind ?? "concept");
  const [zoomed, setZoomed] = useState(false);
  const current = ordered.find((image) => image.kind === selected) ?? ordered[0];
  if (!current) return null;
  return (
    <section className="sum-figures" aria-label="그림" id={id}>
      {ordered.length > 1 && (
        // biome-ignore lint/a11y/useSemanticElements: fieldset 은 기본 테두리·여백·min-width 가 생겨 배치가 바뀌므로 div 에 묶음 역할과 이름만 준다
        <div className="sum-figure-toggle" role="group" aria-label="그림 고르기">
          {ordered.map((image) => (
            <button
              key={image.kind}
              type="button"
              aria-pressed={image.kind === current.kind}
              onClick={() => setSelected(image.kind)}
            >
              {LABEL[image.kind]} 그림
            </button>
          ))}
        </div>
      )}
      <figure className="sum-figure">
        <div className="sum-figure__frame">
          {/* 권리 검사를 거치는 같은 origin 이미지에는 이미지 프록시 캐시를 쓰지 않는다. */}
          {/* biome-ignore lint/performance/noImgElement: 위 주석의 이유(같은 origin 권리 검사 이미지) */}
          <img src={current.url} alt={current.alt} />
          <button type="button" className="sum-figure__zoom" onClick={() => setZoomed(true)}>
            <Maximize2 size={16} aria-hidden="true" />
            크게 보기
          </button>
        </div>
        {current.caption && <figcaption>{current.caption}</figcaption>}
      </figure>
      {zoomed && (
        <IllustrationZoom
          label={`${LABEL[current.kind]} 그림 크게 보기`}
          src={current.url}
          alt={current.alt}
          caption={current.caption}
          onClose={() => setZoomed(false)}
        />
      )}
    </section>
  );
}
