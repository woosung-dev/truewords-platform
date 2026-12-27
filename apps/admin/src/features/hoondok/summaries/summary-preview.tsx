"use client";

import { renderToReactElement } from "@tiptap/static-renderer/pm/react";
import type { JSONContent } from "@tiptap/react";
import type { SummaryMediaResponse } from "@truewords/api-client-ts/types";
import { summaryExtensions } from "./editor";

/** 미리보기 창의 상세 해설. tiptap 을 쓰는 부분만 떼어 창을 열 때 불러온다. */
export function SummaryPreviewBody({ body, assets }: { body: JSONContent; assets: SummaryMediaResponse[] }) {
  return renderToReactElement({
    extensions: summaryExtensions((assetId) => assets.find((a) => a.id === assetId)?.url),
    content: body,
  });
}
