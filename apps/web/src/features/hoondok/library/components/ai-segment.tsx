"use client";

// 원문 뷰 "AI 설명" 탭 (SCR-PWA-009). 지금 칸(장·절)에 공개된 AI 요약이 있으면 단락을 고르기 전 기본 화면에 그 요약을
// 글로 보인다. 요약이 하나면(절) 바로 글을, 여럿이면(장) 제목·핵심 한 줄 목록을 먼저 보이고 누르면 탭 안에서 연다.
// 본문에서 단락을 고르면 지금처럼 그 단락만 묻는 설명(AiExplain)을 보이고, 요약으로 돌아갈 수 있다.
// 공개 요약이 없으면 단락 질문 안내만 보인다.
import { ArrowLeft, ChevronRight, Sparkles } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import type { PreviewableEvidence } from "../../summaries/evidence-viewer";

const SummaryArticle = dynamic(
  () => import("../../summaries/summary-article").then((module) => module.SummaryArticle),
  { loading: () => <p role="status">요약을 불러오고 있어요</p> },
);

export function AiSegment({
  summaries,
  scope = "장",
  explain,
  hasSelection = false,
  onClearSelection,
  onBackToText,
  onOpenSource,
}: {
  /** 지금 칸의 공개 요약(목록 순서) */
  summaries: { id: string; title: string; lead?: string }[];
  /** 문구용 — 장 화면이면 "장", 절 화면이면 "절" */
  scope?: "장" | "절";
  /** 고른 단락 질문 UI — 요약이 없거나 단락을 골랐을 때 보인다 */
  explain: ReactNode;
  /** 본문에서 단락을 골랐는가 */
  hasSelection?: boolean;
  /** 고른 단락을 풀고 요약으로 돌아간다 */
  onClearSelection?: () => void;
  onBackToText: () => void;
  onOpenSource: (evidence: PreviewableEvidence) => void;
}) {
  const [pickedId, setPickedId] = useState<string | null>(null);
  if (!summaries.length) return <>{explain}</>;
  if (hasSelection)
    return (
      <div className="ai-seg">
        <div className="ai-seg__top">
          <button type="button" className="btn btn-line btn--sm" onClick={onClearSelection}>
            <ArrowLeft size={14} aria-hidden="true" />
            AI 요약으로 돌아가기
          </button>
        </div>
        {explain}
      </div>
    );
  const current = summaries.length === 1 ? summaries[0] : (summaries.find((item) => item.id === pickedId) ?? null);
  const hint = <p className="notice ai-seg__hint">본문에서 단락 번호를 누르면 그 단락만 따로 설명해요.</p>;
  if (!current)
    return (
      <div className="ai-seg">
        <nav className="sum-marks" aria-label={`이 ${scope}의 AI 요약 ${summaries.length}개`}>
          <p className="sum-marks__lab">
            <Sparkles size={15} aria-hidden="true" />이 {scope}의 AI 요약 {summaries.length}개
          </p>
          <ul>
            {summaries.map((item) => (
              <li key={item.id}>
                <button className="sum-mark" type="button" onClick={() => setPickedId(item.id)}>
                  <span className="sum-mark__t">
                    {item.title}
                    {item.lead && <small>{item.lead}</small>}
                  </span>
                  <ChevronRight size={16} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </nav>
        {hint}
      </div>
    );
  return (
    <div className="ai-seg">
      <div className="ai-seg__top">
        {summaries.length > 1 ? (
          <button type="button" className="btn btn-line btn--sm" onClick={() => setPickedId(null)}>
            <ArrowLeft size={14} aria-hidden="true" />
            요약 목록
          </button>
        ) : (
          <span />
        )}
        <Link href={`/summaries/${current.id}`}>전체 화면으로 보기</Link>
      </div>
      <SummaryArticle
        key={current.id}
        summaryId={current.id}
        scope={summaries.length === 1 ? scope : "장"}
        onBackToText={onBackToText}
        onOpenSource={onOpenSource}
      />
      {hint}
    </div>
  );
}
