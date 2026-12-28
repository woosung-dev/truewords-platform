"use client";

// AI 답 한 편 — 흰 면(.ai-note) 위에 머리줄(답한 모델 · "AI 설명 · 공식 해설 아님" · 다른 모델로 듣기), 답 본문, 고지,
// 답 끝 한 줄("다른 모델의 답도 들어 보세요")을 둔다. 질문 상세(첫 답·이어서 한 답)와 공개 질문이 같이 쓴다.
// 공식 원문(근거 카드)은 명조·실선 인용·검은 번호라 색이 아닌 모양으로 갈린다 (DES §2.9).
import { ChevronRight, Repeat2, Sparkles } from "lucide-react";
import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import type { AnswerMode } from "../ask-stream";
import { splitDisclaimer } from "../format";
import { answeredByLabel, answerModeInfo } from "../modes";

// react-markdown(unified·micromark) 은 답이 있을 때만 받는다 — 대기·근거 없음 화면의 첫 로드 JS 에서 뺀다.
const AnswerMarkdown = dynamic(() => import("./answer-markdown").then((module) => module.AnswerMarkdown));

const DOCTRINE_LABEL = "해설 기준으로 답했어요 · 찾은 말씀이 없어 출처가 없어요";

/** 다른 모델로 다시 묻는 시트를 여는 길. 오늘 횟수를 다 썼으면 막고 이유 안내(reasonId)를 가리킨다. */
export type AnswerSwap = { onOpen: () => void; isDisabled: boolean; reasonId?: string };

export function AnswerNote({
  answer,
  mode,
  verb,
  swap,
  disclaimer,
  refs,
  isDoctrine = false,
  citeCount,
  onCite,
}: {
  answer: string;
  /** 답한 모델. 모르면 머리줄에 "AI 설명" 안내만 둔다. */
  mode?: AnswerMode;
  /** "답했어요"(기본) · "이어서 답했어요". */
  verb?: string;
  swap?: AnswerSwap;
  disclaimer?: string;
  refs?: ReactNode;
  isDoctrine?: boolean;
  citeCount?: number;
  onCite?: (index: number) => void;
}) {
  const info = mode ? answerModeInfo(mode) : null;
  const ModeIcon = info?.icon;
  // 보관된 답은 고지가 본문 끝에 붙어 온다 — 떼어 작은 글 한 줄로 보인다(받는 중인 답의 done 고지와 같은 자리)
  const read = splitDisclaimer(answer);
  const closing = disclaimer ?? read.disclaimer;
  const canSwap = swap && !swap.isDisabled;
  return (
    <div className={`ai-note${canSwap ? " ai-note--more" : ""}`}>
      <div className="ai-note__top">
        <div className="ai-note__who">
          {ModeIcon && (
            <span className="ai-note__ic" aria-hidden="true">
              <ModeIcon size={18} />
            </span>
          )}
          {info && mode && (
            <p className="ai-note__by">
              <b>{info.label}</b>
              {answeredByLabel(mode, verb).slice(info.label.length)}
            </p>
          )}
          <p className="ai-note__lab">
            <Sparkles size={13} aria-hidden="true" />
            AI 설명 · 공식 해설 아님
          </p>
        </div>
        {swap && (
          <button
            className="ai-note__swap"
            type="button"
            aria-haspopup="dialog"
            aria-describedby={swap.isDisabled ? swap.reasonId : undefined}
            disabled={swap.isDisabled}
            onClick={swap.onOpen}
          >
            <Repeat2 size={16} aria-hidden="true" />
            다른 모델로 듣기
          </button>
        )}
      </div>
      {isDoctrine && <p className="ask-basis">{DOCTRINE_LABEL}</p>}
      <AnswerMarkdown answer={read.body} citeCount={citeCount} onCite={onCite} />
      {refs}
      {closing && <p className="ai-note__micro">{closing}</p>}
      {/* 답을 다 읽은 자리에서 한 번 더 — 머리줄 버튼과 같은 시트를 연다. 횟수를 다 썼으면 두지 않는다 */}
      {canSwap && (
        <button className="ai-note__more" type="button" aria-haspopup="dialog" onClick={swap.onOpen}>
          <span className="ai-note__more-bd">
            <b>다른 모델의 답도 들어 보세요</b>
            <span>지금 답변은 그대로 남고, 오늘 질문 1회를 써요</span>
          </span>
          <ChevronRight size={18} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
