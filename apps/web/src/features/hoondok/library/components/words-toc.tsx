"use client";

// 목차 (SCR-PWA-009). ≥1224px 은 좌측 레일로 상시 노출되고 그 아래 폭은 리더 바 "목차" 가 여는 시트다
// (DES-PWA-003 §4.3). 장 데이터(API-HD-024)가 0건인 권은 단락 묶음("단락 1~20")으로 폴백한다.
// 목차 칸(가장 깊은 목차 — 절·소제목, 없으면 장, 장이 없는 편)마다 이 기기에서 끝까지 읽었는지(읽음·읽는 중)와
// 어림 분량을 붙인다. 목차는 3단계(편 › 장 › 절)까지다.
import type { SectionItem } from "@truewords/api-client-ts/types";
import { Check } from "lucide-react";
import Link from "next/link";
import { wordsAtHref, wordsSectionHref } from "../api";
import { isLeafSection, type ReadRange, type ReadStatus, sectionStatus } from "../read-ranges";
import { chunksMinutes } from "../reading-time";

/** 목차가 없는 권의 폴백 묶음 크기 — 구간(5단락)마다 줄을 두면 목록이 너무 길다 */
const FALLBACK_GROUP = 20;
const STATUS_LABEL: Record<ReadStatus, string> = { read: "읽음", part: "읽는 중", none: "" };

export type WordsTocProps = {
  volume: string;
  workTitle: string;
  sections: readonly SectionItem[];
  /** 현재 페이지가 속한 장(`WordsResponse.section.position`). 없으면 강조하지 않는다 */
  currentPosition: number | null;
  /** 공개된 AI 요약이 있는 장 위치. 해당 장 줄에 "AI 요약" 표지를 붙인다 */
  summaryPositions?: ReadonlySet<number>;
  /** 이 기기에서 끝까지 읽은 청크 범위(read-ranges) */
  readRanges?: readonly ReadRange[];
  /** 지금 구간의 첫 청크 — 폴백 묶음 강조에 쓴다 */
  firstChunkIndex: number;
  totalChunks: number;
  onNavigate?: () => void;
};

export function WordsToc({
  volume,
  workTitle,
  sections,
  currentPosition,
  summaryPositions,
  readRanges = [],
  firstChunkIndex,
  totalChunks,
  onNavigate,
}: WordsTocProps) {
  const hasSections = sections.length > 0;
  const groups = Math.ceil(totalChunks / FALLBACK_GROUP);
  return (
    <>
      <p className="toc__title toc__work">{workTitle}</p>
      {hasSections
        ? sections.map((section) => {
            const isLeaf = isLeafSection(sections, section);
            const status = isLeaf ? sectionStatus(readRanges, section) : null;
            return (
              <Link
                key={section.position}
                // 편·부는 제목 줄이지만 눌러서 갈 수 있어야 한다 — 프로토타입의 .toc__title 모양에 링크만 더한다
                className={section.level === 1 && !isLeaf ? "toc__title toc__title--link" : "toc__item"}
                href={wordsSectionHref(volume, section.position)}
                aria-current={section.position === currentPosition ? "page" : undefined}
                data-level={section.level}
                onClick={onNavigate}
              >
                {/* 이름은 제목으로 시작한다 — 상태 동그라미는 그림이고 읽음 여부는 뒤에 글로 붙인다 */}
                {status && (
                  <span className="toc__st" data-st={status} aria-hidden="true">
                    {status === "read" && <Check strokeWidth={3} />}
                  </span>
                )}
                <span className="toc__tt">
                  {section.title}
                  {summaryPositions?.has(section.position) && <span className="toc__ai">AI 요약</span>}
                </span>
                {isLeaf && (
                  <span className="toc__min">
                    약 {chunksMinutes(section.end_chunk_index - section.start_chunk_index + 1)}분
                    {status && status !== "none" && <span className="wd-sr"> · {STATUS_LABEL[status]}</span>}
                  </span>
                )}
              </Link>
            );
          })
        : Array.from({ length: groups }, (_, index) => index * FALLBACK_GROUP).map((start) => {
            const end = Math.min(start + FALLBACK_GROUP, totalChunks);
            return (
              <Link
                key={start}
                className="toc__item"
                href={wordsAtHref(volume, start)}
                aria-current={firstChunkIndex >= start && firstChunkIndex < end ? "page" : undefined}
                onClick={onNavigate}
              >
                <span className="toc__tt">
                  단락 {start + 1}~{end}
                </span>
              </Link>
            );
          })}
    </>
  );
}

/** 목차가 장을 갖고 있는지 — 레일 제목(aria-label)과 폴백 안내 문구가 같은 판단을 쓴다. */
export function tocLabel(sections: readonly SectionItem[]): string {
  return sections.length > 0 ? "목차" : "원문 구간";
}
