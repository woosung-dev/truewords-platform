"use client";

// 원문 뷰 "AI 요약" 전체 화면 (SCR-PWA-009). 읽기 도구 "AI 요약"이나 머리 표지를 누르면 원문 위를 화면 전체로 덮는다 —
// 폰·PC 같은 모양이다. 원문은 밑에 그대로 남아 있어 닫으면 읽던 자리 그대로다.
// 지금 칸의 요약이 하나면 바로 글을, 여럿이면(장) 제목·한 줄 목록을 먼저 보이고 누르면 이 화면 안에서 연다.
// 열림은 지역 상태다(원문 뷰 주소를 바꾸지 않는다). 배경막·Esc·포커스 가둠은 <dialog> 가 맡는다.
import { ArrowLeft, ChevronRight, Sparkles } from "lucide-react";
import dynamic from "next/dynamic";
import { type SyntheticEvent, useEffect, useId, useRef, useState } from "react";
import { openDialog } from "@/components/hoondok/dialog-sheet";
import type { PreviewableEvidence } from "../../summaries/evidence-viewer";

const SummaryArticle = dynamic(
  () => import("../../summaries/summary-article").then((module) => module.SummaryArticle),
  { loading: () => <p role="status">요약을 불러오고 있어요</p> },
);

export function SummaryScreen({
  summaries,
  scope = "장",
  onClose,
  onOpenSource,
}: {
  /** 지금 칸의 공개 요약(목록 순서). 비어 있으면 부모가 이 화면을 그리지 않는다 */
  summaries: { id: string; title: string; lead?: string }[];
  /** 문구용 — 장 화면이면 "장", 절 화면이면 "절" */
  scope?: "장" | "절";
  /** 원문으로 돌아간다(읽던 자리 그대로) */
  onClose: () => void;
  /** 근거 단락을 원문에서 읽는다 — 이 화면을 닫고 그 단락으로 간다 */
  onOpenSource: (evidence: PreviewableEvidence) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const openerRef = useRef<Element | null>(null);
  const [pickedId, setPickedId] = useState<string | null>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) {
      openerRef.current = document.activeElement;
      openDialog(dialog);
    }
    return () => {
      // 연 버튼으로 초점을 돌려주되 화면은 움직이지 않는다 — "원문 보기"로 옮긴 스크롤 자리를 지킨다.
      // DOM 에서 모달이 빠진 다음 복원한다. StrictMode 의 재설정은 건너뛴다.
      queueMicrotask(() => {
        const opener = openerRef.current;
        if (!dialog?.isConnected && opener instanceof HTMLElement && opener.isConnected)
          opener.focus({ preventScroll: true });
      });
    };
  }, []);
  // 안쪽 근거 시트(dialog)의 close 도 React 트리로 올라온다 — 이 화면 자신이 닫힐 때만 받는다(Esc)
  function handleClose(event: SyntheticEvent<HTMLDialogElement>) {
    if (event.target === dialogRef.current) onClose();
  }

  const current = summaries.length === 1 ? summaries[0] : (summaries.find((item) => item.id === pickedId) ?? null);
  return (
    <dialog className="sum-screen" ref={dialogRef} aria-labelledby={titleId} onClose={handleClose}>
      <header className="sum-screen__bar">
        <button type="button" className="icon-btn icon-btn--back" aria-label="원문으로 돌아가기" onClick={onClose}>
          <ArrowLeft size={22} aria-hidden="true" />
        </button>
        <h1 className="sum-screen__title" id={titleId}>
          AI 요약
        </h1>
      </header>
      <div className="sum-screen__body">
        {current ? (
          <>
            {summaries.length > 1 && (
              <button type="button" className="btn btn-line btn--sm sum-screen__list" onClick={() => setPickedId(null)}>
                <ArrowLeft size={14} aria-hidden="true" />
                요약 목록
              </button>
            )}
            <SummaryArticle
              key={current.id}
              summaryId={current.id}
              scope={summaries.length === 1 ? scope : "장"}
              onBackToText={onClose}
              onOpenSource={onOpenSource}
            />
          </>
        ) : (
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
        )}
      </div>
    </dialog>
  );
}
