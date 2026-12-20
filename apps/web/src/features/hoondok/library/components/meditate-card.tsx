"use client";

// 원문 읽기 끝 "잠깐 머물러 볼까요" 묵상 카드 (DEC-PWA-044 · 결정 8: 누를 때만 연다 — 끝까지 내려와도 저절로 열지 않는다).
// 지금 칸의 공개 AI 요약에서 그림 한 장·한 줄·묵상 질문을 가져와 한 장씩 넘긴다.
// 폰은 아래에서 올라온 전체 높이 시트(그림 → 질문), 1024px 이상은 가운데 대화상자(왼쪽 그림·핵심, 오른쪽 질문)다.
// 배경막·Esc·포커스 가둠은 <dialog> 가 맡는다. 열림은 지역 상태라 원문 주소를 바꾸지 않는다.
// 질문마다 답을 적을 수 있다. 로그인 사용자만 저장 버튼으로 계정에 남긴다(자동 저장 없음, 500자까지, 비우고 저장하면 지운다).
// 저장에 실패해도 적은 글은 그대로 둔다 — 적는 중인 글은 원문 화면이 들고 있어 카드를 닫았다 열어도 남는다.
import { useQuery } from "@tanstack/react-query";
import { ApiError } from "@truewords/api-client-ts";
import type { SummaryDetail, SummaryPublicImage } from "@truewords/api-client-ts/types";
import { Check, ChevronDown, ChevronLeft, ChevronRight, X } from "lucide-react";
import { type SyntheticEvent, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { openDialog } from "@/components/hoondok/dialog-sheet";
import { RecordLoginSheet } from "@/features/hoondok/components/record-login-sheet";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { MEDITATE_MAX, useMeditateNotes } from "../../note/use-meditate-notes";
import { aiSummaryKey } from "../../query-keys";
import { AI_NOTICE } from "../../summaries/ai-notice";
import { summariesAPI } from "../../summaries/api";
import { stashMeditateDrafts } from "../meditate-drafts";

/** 서버가 받는 묵상 질문은 5개까지다(API-HD-146 question_index 0..4) */
const MAX_QUESTIONS = 5;
/** 서버가 받는 질문 글 길이(API-HD-146 question ≤ 200) */
const QUESTION_MAX = 200;
const WIDE = "(min-width: 1024px)";

/** 요약 상세 — AI 요약 화면과 같은 키라 한 번 받은 글을 함께 쓴다. id 가 없으면 부르지 않는다 */
export function useMeditateSummary(summaryId: string | null) {
  return useQuery({
    queryKey: aiSummaryKey(summaryId ?? ""),
    queryFn: ({ signal }) => summariesAPI.detail(summaryId ?? "", signal),
    enabled: summaryId !== null,
    retry: false,
    staleTime: 5 * 60_000,
  });
}

export function meditateQuestions(detail: SummaryDetail | undefined): string[] {
  return (detail?.reflection_questions ?? []).filter((question) => question.trim()).slice(0, MAX_QUESTIONS);
}

/** 묵상 카드의 그림 — 장면 그림이 있으면 그것, 없으면 첫 그림 [가정] */
export function meditatePicture(detail: SummaryDetail | undefined): SummaryPublicImage | null {
  const images = detail?.images ?? [];
  return images.find((image) => image.kind === "scene") ?? images[0] ?? null;
}

function subscribeWide(onChange: () => void) {
  if (typeof window.matchMedia !== "function") return () => {};
  const query = window.matchMedia(WIDE);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}
function useWide(): boolean {
  return useSyncExternalStore(
    subscribeWide,
    () => typeof window.matchMedia === "function" && window.matchMedia(WIDE).matches,
    () => false,
  );
}

function Picture({ image }: { image: SummaryPublicImage | null }) {
  if (!image) return null;
  return (
    <figure className="wd-med__pic">
      {/* 권리 검사를 거치는 같은 origin 이미지라 이미지 프록시 캐시를 쓰지 않는다 */}
      {/* biome-ignore lint/performance/noImgElement: 위 주석의 이유(같은 origin 권리 검사 이미지) */}
      <img src={image.url} alt={image.alt} />
      <figcaption>{image.caption ? `${image.caption} · AI가 만든 그림` : "AI가 만든 그림"}</figcaption>
    </figure>
  );
}

function KeyPoints({ detail, onOpenSummary }: { detail: SummaryDetail; onOpenSummary: () => void }) {
  return (
    <>
      {detail.key_points.length > 0 && (
        <ol className="wd-med__kp">
          {detail.key_points.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ol>
      )}
      <button type="button" className="wd-med__sumlink" onClick={onOpenSummary}>
        요약 전체 보기
        <ChevronRight size={16} aria-hidden="true" />
      </button>
    </>
  );
}

/** 적는 중인 답의 열쇠 — 요약·질문 번호마다 따로 */
export function meditateDraftKey(summaryId: string, questionIndex: number): string {
  return `${summaryId}:${questionIndex}`;
}

export function MeditateCard({
  summaryId,
  volume,
  sectionPosition,
  scope,
  drafts,
  onDraft,
  onClose,
  onOpenSummary,
}: {
  /** 지금 칸의 공개 요약(목록 첫째) */
  summaryId: string;
  volume: string;
  /** 요약이 달린 목차 칸 — 답과 함께 남겨 기록에서 그 칸으로 돌아간다 */
  sectionPosition: number | null;
  /** 아직 저장하지 않은 답(원문 화면이 들고 있다) */
  drafts: Readonly<Record<string, string>>;
  onDraft: (key: string, text: string | null) => void;
  /** 문구용 — "이 장을 마치며"·"이 절을 마치며" */
  scope: "장" | "절";
  /** 원문으로 돌아간다(읽던 자리 그대로) */
  onClose: () => void;
  /** 이 카드를 닫고 AI 요약 전체 화면을 연다 */
  onOpenSummary: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const openerRef = useRef<Element | null>(null);
  const titleId = useId();
  const descId = useId();
  const isWide = useWide();
  const summary = useMeditateSummary(summaryId);
  const detail = summary.data;
  const questions = meditateQuestions(detail);
  const picture = meditatePicture(detail);
  // 폰은 그림 한 장을 먼저 보이고 질문으로 넘긴다. 넓은 화면은 그림이 왼쪽에 늘 있어 질문만 넘긴다.
  // 그림이 없는 요약은 폰에서도 첫 장 없이 질문부터 시작하고, 한 줄(lead)은 첫 질문 위에 둔다 [가정]
  const hasIntro = !isWide && picture !== null;
  const steps: ("intro" | number)[] = hasIntro
    ? ["intro", ...questions.map((_, index) => index)]
    : questions.map((_, index) => index);
  const [rawStep, setStep] = useState(0);
  const step = Math.min(rawStep, Math.max(steps.length - 1, 0));
  const current = steps[step] ?? "intro";
  const isLast = step >= steps.length - 1;
  const questionId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) {
      openerRef.current = document.activeElement;
      openDialog(dialog);
    }
    return () => {
      // 연 버튼으로 초점을 돌려주되 화면은 움직이지 않는다. DOM 에서 모달이 빠진 다음 복원한다.
      queueMicrotask(() => {
        const opener = openerRef.current;
        if (!dialog?.isConnected && opener instanceof HTMLElement && opener.isConnected)
          opener.focus({ preventScroll: true });
      });
    };
  }, []);
  // 안쪽 시트(로그인 확인)의 close 도 React 트리로 올라온다 — 이 카드 자신이 닫힐 때만 받는다(Esc)
  function handleClose(event: SyntheticEvent<HTMLDialogElement>) {
    if (event.target === dialogRef.current) onClose();
  }

  const kicker = `이 ${scope}을 마치며 · ${current === "intro" ? "그림 한 장" : `묵상 질문 ${current + 1}`}`;
  return (
    <dialog
      className="wd-med"
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={descId}
      onClose={handleClose}
    >
      <p className="sr-only" id={descId}>
        그림과 묵상 질문을 한 장씩 넘겨요.
      </p>
      <div className="wd-med__grip" aria-hidden="true" />
      {!detail ? (
        <div className="wd-med__state">
          <p role="status">{summary.isError ? "묵상 카드를 불러오지 못했어요." : "묵상 카드를 불러오고 있어요"}</p>
          <button type="button" className="btn btn-ghost btn--sm" onClick={onClose}>
            원문으로 돌아가기
          </button>
          <h2 className="sr-only" id={titleId}>
            묵상
          </h2>
        </div>
      ) : (
        <>
          <aside className="wd-med__side">
            <Picture image={picture} />
            {detail.lead && <p className="wd-med__lead">{detail.lead}</p>}
            {detail.key_points.length > 0 && <h3>핵심 다시 보기</h3>}
            <KeyPoints detail={detail} onOpenSummary={onOpenSummary} />
          </aside>
          <div className="wd-med__main">
            <header className="wd-med__top">
              <div>
                <h2 id={titleId}>{detail.title}</h2>
                <p>{kicker}</p>
              </div>
              <button type="button" className="icon-btn" aria-label="원문으로 돌아가기" onClick={onClose}>
                <X size={22} aria-hidden="true" />
              </button>
            </header>
            <p className="wd-med__ai" role="note">
              {AI_NOTICE}
            </p>
            <div className="wd-med__body">
              {current === "intro" ? (
                <>
                  <Picture image={picture} />
                  {detail.lead && <p className="wd-med__lead">{detail.lead}</p>}
                </>
              ) : (
                <>
                  {!isWide && !picture && current === 0 && detail.lead && (
                    <p className="wd-med__lead wd-med__lead--top">{detail.lead}</p>
                  )}
                  <p className="wd-med__q" id={questionId}>
                    {questions[current]}
                  </p>
                  <p className="wd-med__hint">천천히 떠올려 보세요. 적지 않고 넘어가도 괜찮아요.</p>
                  <MeditateWrite
                    key={current}
                    summaryId={summaryId}
                    volume={volume}
                    sectionPosition={sectionPosition}
                    questionIndex={current}
                    question={questions[current] ?? ""}
                    labelId={questionId}
                    drafts={drafts}
                    onDraft={onDraft}
                  />
                </>
              )}
              <details className="wd-med__keys">
                <summary>
                  핵심 다시 보기
                  <ChevronDown size={16} aria-hidden="true" />
                </summary>
                <KeyPoints detail={detail} onOpenSummary={onOpenSummary} />
              </details>
            </div>
            <footer className="wd-med__foot">
              <div className="wd-med__seg" role="img" aria-label={`${steps.length}장 중 ${step + 1}째 장`}>
                {steps.map((item, index) => (
                  <i key={item} data-at={index < step ? "done" : index === step ? "now" : undefined} />
                ))}
              </div>
              <div className="wd-med__acts">
                {step > 0 && (
                  <button type="button" className="wd-med__prev" aria-label="이전" onClick={() => setStep(step - 1)}>
                    <ChevronLeft size={20} aria-hidden="true" />
                  </button>
                )}
                {isLast ? (
                  <button type="button" className="btn btn-primary btn--sm" onClick={onClose}>
                    닫기
                  </button>
                ) : (
                  <button type="button" className="btn btn-primary btn--sm" onClick={() => setStep(step + 1)}>
                    {current === "intro" ? "묵상 질문" : "다음 질문"}
                    <ChevronRight size={16} aria-hidden="true" />
                  </button>
                )}
              </div>
            </footer>
          </div>
        </>
      )}
    </dialog>
  );
}

type SaveState = "idle" | "deleted" | "expired" | "failed";

/** 질문 하나의 답 칸. 저장 버튼 하나 — 비로그인은 "로그인하고 저장하기"가 로그인 확인 시트를 연다.
 *  AI 요약 상세의 마지막 카드(되새길 물음)도 같은 칸을 써서 묵상 노트로 남긴다 */
export function MeditateWrite({
  summaryId,
  volume,
  sectionPosition,
  questionIndex,
  question,
  labelId,
  drafts,
  onDraft,
}: {
  summaryId: string;
  volume: string;
  sectionPosition: number | null;
  questionIndex: number;
  question: string;
  labelId: string;
  drafts: Readonly<Record<string, string>>;
  onDraft: (key: string, text: string | null) => void;
}) {
  const { user, isLoading } = useCurrentUser();
  const userId = user?.id ?? null;
  const { answers, save } = useMeditateNotes(userId, summaryId);
  const countId = useId();
  const draftKey = meditateDraftKey(summaryId, questionIndex);
  const saved = answers.get(questionIndex) ?? "";
  const draft = drafts[draftKey];
  const text = draft ?? saved;
  const isDirty = draft !== undefined && draft.trim() !== saved;
  const [state, setState] = useState<SaveState>("idle");
  // 로그인 확인 시트 — 열려 있는 동안만 돌아올 곳이 있다
  const [returnTo, setReturnTo] = useState<string | null>(null);

  function change(value: string) {
    // jsdom·붙여넣기 등 maxLength 가 막지 못한 글도 500자에서 자른다
    onDraft(draftKey, value.slice(0, MEDITATE_MAX));
    if (state !== "idle") setState("idle");
  }
  function askLogin() {
    setReturnTo(window.location.pathname + window.location.search);
  }
  function submit() {
    if (!userId) return askLogin();
    save.mutate(
      {
        summary_id: summaryId,
        question_index: questionIndex,
        question: question.slice(0, QUESTION_MAX),
        volume,
        section_position: sectionPosition,
        text,
      },
      {
        onSuccess: ({ note }) => {
          onDraft(draftKey, null);
          setState(note ? "idle" : "deleted");
        },
        onError: (error) => {
          if (error instanceof ApiError && error.status === 401) {
            setState("expired");
            askLogin();
          } else setState("failed");
        },
      },
    );
  }

  const meta =
    state === "deleted" ? (
      "내 계정에서 지웠어요"
    ) : !userId ? (
      "로그인하면 내 계정에 저장돼요"
    ) : saved && !isDirty ? (
      <span className="wd-med__ok">
        <Check size={14} strokeWidth={2.6} aria-hidden="true" />내 계정에 저장했어요
      </span>
    ) : (
      "저장하면 내 계정에 저장돼요"
    );
  // 로그인 확인 시트는 답 칸 밖에 둔다 — 안에 두면 시트에 포커스가 있을 때 답 칸 테두리가 켜진다
  return (
    <>
      <div className="wd-med__write">
        <textarea
          aria-labelledby={labelId}
          aria-describedby={countId}
          value={text}
          maxLength={MEDITATE_MAX}
          placeholder="떠오른 생각을 적어 보세요"
          rows={3}
          // 저장하는 동안에는 잠근다 — 저장이 끝나면 적는 중인 글을 비우므로 그사이 적은 글이 사라진다
          readOnly={save.isPending}
          onChange={(event) => change(event.target.value)}
        />
        <div className="wd-med__wmeta">
          <span className="wd-med__where" role="status">
            {meta}
          </span>
          <span className="wd-med__count" id={countId}>
            {text.length}/{MEDITATE_MAX}
            <span className="sr-only">자</span>
          </span>
          <button
            type="button"
            className="btn btn-line btn--sm"
            disabled={isLoading || save.isPending || (Boolean(userId) && !isDirty)}
            aria-busy={save.isPending || undefined}
            onClick={submit}
          >
            {save.isPending && <span className="btn__spinner" aria-hidden="true" />}
            {userId ? "저장" : "로그인하고 저장하기"}
          </button>
        </div>
        {(state === "expired" || state === "failed") && (
          <p className="wd-med__err" role="alert">
            {state === "expired"
              ? "로그인이 끝났어요. 다시 로그인하면 저장할 수 있어요."
              : "저장하지 못했어요. 적은 글은 그대로 있어요. 다시 시도해 주세요."}
          </p>
        )}
      </div>
      {returnTo && (
        <RecordLoginSheet
          returnTo={returnTo}
          title="묵상을 저장할까요?"
          lede="로그인하면 적은 묵상이 내 계정에 저장돼요."
          recordLabel="로그인하고 저장하기"
          skipLabel="다음에 할게요"
          // 로그인하러 떠나며 적던 글을 이 탭에 맡긴다 — 돌아온 화면이 되읽는다(저장은 다시 눌러야 한다)
          onRecord={() => stashMeditateDrafts(drafts)}
          onSkip={() => {}}
          onClose={() => setReturnTo(null)}
        />
      )}
    </>
  );
}
