"use client";

import { useState } from "react";

/** 표지가 없거나 불러오지 못하면 종이색 바탕에 제목을 놓는다. 글자 표지의 제목은 카드 본문이나 링크 이름으로도 제공한다. */
export function WorkCover({ title, coverUrl }: { title: string; coverUrl?: string | null }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (coverUrl && failedUrl !== coverUrl) {
    return (
      <span className="cover cover--image">
        {/* biome-ignore lint/performance/noImgElement: API 프록시 파일 — next/image 최적화 대상이 아니다 */}
        <img className="cover__img" src={coverUrl} alt={title} loading="lazy" onError={() => setFailedUrl(coverUrl)} />
      </span>
    );
  }
  return (
    <span className="cover" aria-hidden="true">
      <span className="cover__frame">
        <span className="cover__t">{title}</span>
      </span>
    </span>
  );
}
