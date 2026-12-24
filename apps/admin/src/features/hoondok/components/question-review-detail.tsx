"use client";

import { Pin, PinOff, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { StatusBadge, type StatusTone } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { shortQuestion } from "@/features/hoondok/components/pinned-questions-card";
import { kstTodayIso } from "@/features/hoondok/dates";
import {
  ANSWER_MODE_LABEL,
  type PublicQuestionAdminItem,
  QUESTION_STATUS_LABEL,
  type QuestionPatch,
  type QuestionStatus,
} from "@/features/hoondok/questions-api";

const tone: Record<QuestionStatus, StatusTone> = { pending: "warning", published: "success", hidden: "neutral" };

export function QuestionStatusBadge({ status }: { status: QuestionStatus }) {
  return <StatusBadge tone={tone[status]}>{QUESTION_STATUS_LABEL[status]}</StatusBadge>;
}

export function requestDate(iso: string) {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : kstTodayIso(date);
}

export function QuestionReviewDetail({
  item,
  busy,
  pinLimitReached,
  onPatch,
  mobile,
  onClose,
}: RowActionsProps & { mobile: boolean; onClose: () => void }) {
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!mobile) closeButton.current?.focus({ preventScroll: true });
  }, [mobile]);

  const content = (
    <>
      <header className="flex items-center justify-between gap-3 border-b px-4 py-2.5 sm:px-5">
        {mobile ? <SheetTitle>질문 상세</SheetTitle> : <h2 className="font-semibold">질문 상세</h2>}
        <Button ref={closeButton} variant="ghost" size="icon" onClick={onClose} aria-label="상세 닫기">
          <X aria-hidden />
        </Button>
      </header>
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain p-4 sm:p-5">
        <div className="space-y-2">
          <QuestionStatusBadge status={item.status} />
          <h3 className="break-words text-lg font-semibold leading-snug">{item.question}</h3>
          <p className="text-xs text-muted-foreground">
            {ANSWER_MODE_LABEL[item.answer_mode]} · {requestDate(item.created_at)} 신청
          </p>
        </div>
        <section aria-label="답 미리보기" className="space-y-3 border-t pt-4">
          <h3 className="text-sm font-semibold">답변</h3>
          <AnswerPreview text={item.answer_md} />
          {item.sources.length > 0 && (
            <div className="space-y-2 border-t pt-4">
              <h4 className="text-sm font-semibold">근거 {item.sources.length}건</h4>
              <ul className="space-y-3">
                {item.sources.map((source, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: 순서가 고정된 읽기 전용 근거다.
                  <li key={i} className="space-y-1 border-l-2 border-border pl-3 text-sm">
                    <p className="font-medium">
                      <span>[{source.citation_number ?? i + 1}]</span> {source.volume || source.source}
                    </p>
                    <p className="whitespace-pre-wrap break-words leading-relaxed text-muted-foreground">
                      {source.text}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
        <dl className="flex flex-wrap gap-x-5 gap-y-2 border-t pt-4 text-xs text-muted-foreground">
          {(
            [
              ["조회", item.view_count],
              ["나도 물어보기", item.ask_count],
              ["점수", item.score],
            ] as const
          ).map(([label, count]) => (
            <div key={label} className="flex gap-1">
              <dt>{label}</dt>
              <dd className="font-medium tabular-nums text-foreground">{count.toLocaleString("ko-KR")}</dd>
            </div>
          ))}
        </dl>
      </div>
      <footer className="flex shrink-0 flex-wrap items-center gap-2 border-t px-4 py-3 sm:px-5">
        <RowActions item={item} busy={busy} pinLimitReached={pinLimitReached} onPatch={onPatch} />
        {pinLimitReached && item.status === "published" && item.pin_order === null && (
          <p id="detail-pin-limit" className="w-full text-sm text-muted-foreground">
            상단 고정은 10개까지예요. 하나를 해제해야 새로 고정할 수 있어요.
          </p>
        )}
      </footer>
    </>
  );
  if (mobile)
    return (
      <Sheet
        open
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
      >
        <SheetContent
          id="question-detail"
          showCloseButton={false}
          initialFocus={closeButton}
          finalFocus={false}
          aria-describedby={undefined}
          className="gap-0 pb-[env(safe-area-inset-bottom)] data-[side=right]:w-full data-[side=right]:sm:max-w-none"
        >
          {content}
        </SheetContent>
      </Sheet>
    );
  return (
    <aside
      id="question-detail"
      aria-label="질문 상세"
      className="flex max-h-[min(72dvh,48rem)] min-h-0 flex-col overflow-hidden rounded-lg border bg-card"
    >
      {content}
    </aside>
  );
}

/**
 * 답 미리보기 — 관리자 앱에는 마크다운 렌더러가 없어(새 의존성 없이) 제목 줄과 **굵게**만 가볍게 처리한다.
 * 나머지 기호는 원문 그대로 둔다. HTML 로 해석하지 않고 React 텍스트로만 넣는다.
 */
function renderInline(text: string) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.length > 4 && part.startsWith("**") && part.endsWith("**") ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: 한 줄 안에서 순서가 고정된 조각
      <strong key={i} className="font-semibold">
        {part.slice(2, -2)}
      </strong>
    ) : (
      part
    ),
  );
}

function AnswerPreview({ text }: { text: string }) {
  return (
    <div className="space-y-1 text-sm leading-relaxed">
      {text.split("\n").map((line, i) => {
        const heading = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/.exec(line);
        if (heading) {
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: 읽기 전용 원문의 줄 순서
            <p key={i} className="font-semibold pt-2 first:pt-0">
              {renderInline(heading[1])}
            </p>
          );
        }
        // 빈 줄은 단락 사이 여백으로 둔다
        // biome-ignore lint/suspicious/noArrayIndexKey: 읽기 전용 원문의 줄 순서
        if (line.trim() === "") return <div key={i} className="h-2" aria-hidden />;
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: 읽기 전용 원문의 줄 순서
          <p key={i} className="whitespace-pre-wrap">
            {renderInline(line)}
          </p>
        );
      })}
    </div>
  );
}

interface RowActionsProps {
  item: PublicQuestionAdminItem;
  busy: boolean;
  pinLimitReached: boolean;
  onPatch: (patch: QuestionPatch) => void;
}

function RowActions({ item, busy, pinLimitReached, onPatch }: RowActionsProps) {
  const pinned = item.pin_order !== null;
  const name = shortQuestion(item.question);
  const hideLabel = item.status === "published" ? "추천에서 빼기" : "추천 안 함";
  return (
    <>
      {item.status !== "published" && (
        <Button
          size="sm"
          variant="default"
          disabled={busy}
          aria-label={`'${name}' 추천하기`}
          onClick={() => onPatch({ status: "published" })}
        >
          추천하기
        </Button>
      )}
      {item.status !== "hidden" && (
        <Button
          size="sm"
          variant="ghost"
          className={item.status === "published" ? "text-destructive hover:text-destructive" : undefined}
          disabled={busy}
          aria-label={`'${name}' ${hideLabel}`}
          onClick={() => onPatch({ status: "hidden" })}
        >
          {hideLabel}
        </Button>
      )}
      {item.status === "published" &&
        (pinned ? (
          <Button
            size="sm"
            variant="outline"
            className="min-w-[5.5rem]"
            disabled={busy}
            aria-label={`'${name}' 고정 해제`}
            onClick={() => onPatch({ pinned: false })}
          >
            <PinOff aria-hidden /> 고정 해제
          </Button>
        ) : (
          <Button
            size="sm"
            variant="outline"
            className="min-w-[5.5rem]"
            disabled={busy || pinLimitReached}
            aria-describedby={pinLimitReached ? "detail-pin-limit" : undefined}
            aria-label={`'${name}' 상단 고정`}
            onClick={() => onPatch({ pinned: true })}
          >
            <Pin aria-hidden /> 고정
          </Button>
        ))}
    </>
  );
}
