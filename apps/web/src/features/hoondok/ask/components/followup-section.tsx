"use client";

// 질문·답변 상세의 아래쪽 — 관련 질문 → 고지 → 하단 고정 "이어서 질문하기".
// 쓰는 중인 글은 이 컴포넌트만 갖는다. 상세(AskDetail)에 두면 글자마다 위의 답(마크다운)을 전부 다시 그린다.
import { ArrowUp, ChevronRight, PenLine } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { useLeaveGuard } from "@/components/hoondok";
import { ASK_QUESTION_MAX, askLength } from "../ask-stream";
import { AskQuotaNote, type useAskQuota } from "./ask-gate";

export function FollowupSection({
  related,
  showRelated,
  canFollowUp,
  isBusy,
  quota,
  onSend,
}: {
  related: readonly string[];
  showRelated: boolean;
  canFollowUp: boolean;
  isBusy: boolean;
  quota: ReturnType<typeof useAskQuota>;
  /** 실제로 보냈으면 true — 그때만 칸을 비운다. */
  onSend: (text: string) => boolean;
}) {
  const [followup, setFollowup] = useState("");
  const followupRef = useRef<HTMLInputElement>(null);
  const followText = followup.trim();
  const followLength = askLength(followup);
  const isFollowTooLong = followLength > ASK_QUESTION_MAX;
  const guard = useLeaveGuard({
    // 관련 질문을 눌러 담은 문장은 다시 누르면 된다
    isDirty: followText !== "" && !related.includes(followText),
    body: "아직 보내지 않은 질문이 사라져요. 되돌릴 수 없어요.",
  });

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!followText || !canFollowUp || isBusy || isFollowTooLong || quota.isExhausted) return;
    if (onSend(followText)) setFollowup("");
  }

  return (
    <>
      {showRelated && (
        <div className="sect">
          <div className="sect__head">
            <h3 className="sect__title">관련 질문</h3>
            <span className="sect__meta">누르면 아래 칸에 담아요</span>
          </div>
          <div className="ask-chips">
            {related.map((text) => (
              <button
                className="ask-chip"
                key={text}
                type="button"
                onClick={() => {
                  setFollowup(text);
                  followupRef.current?.focus();
                }}
              >
                <span>{text}</span>
                <ChevronRight size={18} aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>
      )}

      <p className="notice">AI 설명은 참고용이며 교회장의 지도를 대체하지 않습니다</p>

      {canFollowUp && (
        <form className="ask-follow" onSubmit={handleSubmit}>
          <AskQuotaNote remaining={quota.remaining} className="ask-follow__quota" />
          {/* 넘친 글자를 몰래 자르지 않는다 — 새 질문 화면과 같은 안내로 알리고 보내기를 잠근다 */}
          {isFollowTooLong && (
            <p id="ask-follow-count" className="ask-count ask-count--over">
              {`${ASK_QUESTION_MAX}자까지 보낼 수 있어요 (${followLength}/${ASK_QUESTION_MAX})`}
            </p>
          )}
          <div className="ask-follow__in">
            <input
              ref={followupRef}
              className="ask-follow__field"
              type="text"
              aria-label="이어서 질문하기"
              aria-describedby={isFollowTooLong ? "ask-follow-count" : undefined}
              aria-invalid={isFollowTooLong || undefined}
              placeholder="이어서 질문하기"
              enterKeyHint="send"
              value={followup}
              disabled={isBusy || quota.isExhausted}
              onChange={(event) => setFollowup(event.target.value)}
            />
            <button
              className="ask-follow__send"
              type="submit"
              aria-label="이어서 질문 보내기"
              disabled={isBusy || !followText || isFollowTooLong || quota.isExhausted}
            >
              <ArrowUp size={20} aria-hidden="true" />
            </button>
            <Link className="icon-btn ask-follow__new" href="/ask/new" aria-label="새 질문">
              <PenLine size={20} aria-hidden="true" />
            </Link>
          </div>
        </form>
      )}
      {guard.confirm}
    </>
  );
}
