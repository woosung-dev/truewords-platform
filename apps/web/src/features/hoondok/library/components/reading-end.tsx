"use client";

// 원문 구간 끝. 구간은 목차 칸 안에서 5단락 이하라 몇 분이면 여기 닿는다.
// 그날 첫 기록 전에는 "오늘 말씀 읽었습니다" 한 번 누르기가 맨 위다(직접 누르는 다짐을 남긴다 — 자동 기록은 하지 않는다).
// 기록한 뒤에는 다음 구간(채움)이 주 동선이고 읽음 줄은 그 아래 "마쳤어요" 가 된다.
// "오늘 말씀 읽었습니다"는 공개 AI 요약이 있는 칸에서만 보인다(요약이 없는 칸은 원문만 읽는 자리로 둔다).
// 이전 구간은 글자 링크다. 오늘 훈독으로 가는 링크는 읽음을 남긴 뒤에만 보인다.
// 요약 있는 칸의 마지막 구간에는 묵상 카드 입구("잠깐 머물러 볼까요")가 읽음 칸 아래에 있다.
// 카드는 입구를 누르거나 "오늘 말씀 읽었습니다"를 누른 그 순간에만 연다(결정 8 — 내려왔다고 저절로 열지 않는다).
import type { SummaryPublicImage } from "@truewords/api-client-ts/types";
import { ArrowRight, Check, ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { RecordLoginSheet } from "@/features/hoondok/components/record-login-sheet";
import { useMissionCompletion, useSummary } from "@/features/hoondok/use-missions";
import { onboardingHref } from "@/features/identity/gate";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { wordsPageHref } from "../api";
import { recordRead } from "../use-read-sync";
import { meditatePicture, meditateQuestions, useMeditateSummary } from "./meditate-card";

/** 구간 끝 문구에 필요한 칸 정보. 목차가 없는 권은 section 이 null 이다 */
export type ReadingEndPlace = {
  page: number;
  totalPages: number;
  /** 이 구간이 속한 칸 제목 */
  section: string | null;
  part: number;
  parts: number;
  /** 다음 구간이 다른 칸이면 그 칸 제목 */
  nextSection: string | null;
  /** 다음 구간 읽는 데 드는 분(어림). 마지막 구간이면 null */
  nextMinutes: number | null;
  /** 칸을 다 읽었을 때 편 진행 — "제1편 8칸 중 5칸 읽음" */
  chapter: { title: string; read: number; total: number } | null;
  /** 이 구간의 첫·끝 청크 번호 — 끝까지 내려오면 목차 칸 진행으로 기기에 남긴다 */
  firstChunk: number;
  lastChunk: number;
};

function useStudyCheck() {
  const { user, isLoading } = useCurrentUser();
  const summary = useSummary(Boolean(user));
  const completion = useMissionCompletion("study", user, isLoading);
  const isDone = completion.isDone || Boolean(summary.data?.today.study);
  // 오늘 기록 여부를 아직 모르면(로그인 확인·요약 조회 중) 순서를 바꾸지 않는다 — 다 불러온 뒤 자리가 튀지 않게
  const isKnown = !isLoading && (!user || summary.data !== undefined || completion.isDone);
  return { user, isLoading, completion, isDone, isFirst: isKnown && !isDone };
}
type StudyState = ReturnType<typeof useStudyCheck>;

function StudyCheck({
  study,
  onDone,
  onLogin,
}: {
  study: StudyState;
  onDone?: () => void;
  onLogin: (go: () => void) => void;
}) {
  const helpId = useId();
  const { user, isLoading, completion, isDone, isFirst } = study;
  const pathname = usePathname();
  // 로그인 뒤 돌아올 곳 — 지금 읽던 구간(?page=)까지 그대로. 시트가 열려 있는 동안만 값이 있다
  const [returnTo, setReturnTo] = useState<string | null>(null);
  return (
    <>
      <div className={isFirst ? "wd-done wd-done--first" : "wd-done"} data-done={isDone || undefined}>
        {isDone ? (
          <>
            <p className="wd-done__main" role="status">
              <span className="wd-ring" aria-hidden="true">
                <Check size={16} strokeWidth={2.6} />
              </span>
              오늘 말씀 읽기를 마쳤어요
            </p>
            <Link className="wd-done__home" href="/">
              오늘 훈독
              <ChevronRight size={16} aria-hidden="true" />
            </Link>
          </>
        ) : (
          <button
            type="button"
            className="wd-done__main"
            aria-label={isFirst ? "오늘 말씀 읽었습니다" : "오늘 말씀 읽음으로 기록"}
            aria-describedby={helpId}
            aria-busy={completion.isSaving || undefined}
            disabled={isLoading || completion.isSaving}
            onClick={() => {
              if (!user) return setReturnTo(window.location.pathname + window.location.search);
              completion.markDone();
              onDone?.();
            }}
          >
            <span className="wd-ring" aria-hidden="true">
              {completion.isSaving && <span className="btn__spinner" />}
            </span>
            <span className="wd-done__tx">
              {isFirst ? "오늘 말씀 읽었습니다" : "오늘 말씀 읽음으로 기록"}
              <small id={helpId}>
                {isFirst ? "한 번 누르면 오늘 읽은 날로 남아요" : "기록하면 오늘 읽은 날로 남아요"}
              </small>
            </span>
          </button>
        )}
      </div>
      {completion.isUnsynced && (
        <Link className="wd-end__note" href={onboardingHref(pathname)}>
          로그인하면 오늘 기록이 남아요 →
        </Link>
      )}
      {completion.hasSaveFailed && (
        <p className="wd-end__note">기록을 아직 저장하지 못했어요. 연결되면 다시 시도해요.</p>
      )}
      {returnTo && (
        <RecordLoginSheet
          returnTo={returnTo}
          onRecord={completion.markDone}
          leave={onLogin}
          // 로그인하지 않고 마치면 이 기기에 남기고 묵상 카드로 이어 간다. 로그인하러 가는 길은 화면을 떠나므로 열지 않는다
          onSkip={() => {
            completion.markDone();
            onDone?.();
          }}
          onClose={() => setReturnTo(null)}
        />
      )}
    </>
  );
}

/** 다음 구간 카드의 작은 줄·큰 줄 */
function nextLabels(place: ReadingEndPlace): { small: string; title: string } {
  const minutes = place.nextMinutes === null ? "" : ` · 약 ${place.nextMinutes}분`;
  if (place.section && place.part < place.parts) {
    const last = place.part + 1 === place.parts ? " · 이 목차 마지막" : "";
    return { small: `이어서${minutes}${last}`, title: `${place.section} ${place.part + 1}/${place.parts}` };
  }
  if (place.nextSection) return { small: `다음 목차${minutes}`, title: place.nextSection };
  return { small: `다음 구간${minutes}`, title: `${place.page + 1}구간 읽기` };
}

function endTitle(place: ReadingEndPlace): string {
  return place.section && place.part === place.parts ? "이 목차를 다 읽었어요" : "이 구간을 끝까지 읽었어요";
}

function endSubtitle(workTitle: string, place: ReadingEndPlace): string {
  if (!place.section) return `${workTitle} ${place.totalPages}구간 중 ${place.page}구간`;
  if (place.part < place.parts)
    return `${workTitle} · ${place.section} · 이 목차 끝까지 ${place.parts - place.part}구간 남음`;
  const chapter = place.chapter
    ? ` · ${place.chapter.title} ${place.chapter.total}칸 중 ${place.chapter.read}칸 읽음`
    : "";
  return `${workTitle} · ${place.section}${chapter}`;
}

function MeditateEntry({
  questions,
  picture,
  onOpen,
}: {
  questions: number;
  picture: SummaryPublicImage | null;
  onOpen: () => void;
}) {
  return (
    <button type="button" className="wd-med-entry" aria-haspopup="dialog" onClick={onOpen}>
      {/* biome-ignore lint/performance/noImgElement: 같은 origin 권리 검사 이미지라 이미지 프록시를 쓰지 않는다 */}
      {picture && <img src={picture.url} alt="" />}
      <span className="wd-med-entry__t">
        <b>잠깐 머물러 볼까요</b>
        <span>
          {picture ? "그림 한 장 · " : ""}묵상 질문 {questions}개
        </span>
      </span>
      <span className="wd-med-entry__go">
        묵상
        <ChevronRight size={16} aria-hidden="true" />
      </span>
    </button>
  );
}

export function ReadingEnd({
  volume,
  workTitle,
  place,
  userId,
  canRecordStudy,
  meditate = null,
  onLogin,
}: {
  volume: string;
  workTitle: string;
  place: ReadingEndPlace;
  /** 로그인 사용자 — 있으면 계정에, 없으면 이 기기에 남긴다 */
  userId: string | null;
  /** "오늘 말씀 읽었습니다"를 보이는가 — 공개 AI 요약이 있다고 확인된 칸만 */
  canRecordStudy: boolean;
  /** 묵상 카드 — 요약 있는 칸의 마지막 구간에서만 준다 */
  meditate?: { summaryId: string; onOpen: () => void } | null;
  /** 오늘 기록을 남기려고 로그인하러 떠날 때 — 적던 묵상을 맡기고 go 를 부른다 */
  onLogin: (go: () => void) => void;
}) {
  const study = useStudyCheck();
  const ref = useRef<HTMLElement>(null);
  const { page, totalPages, firstChunk, lastChunk } = place;
  // 구간 끝이 화면에 들어온 순간 한 번 기록한다. 읽은 시간으로 막지 않는다(감시하지 않는다).
  useEffect(() => {
    const node = ref.current;
    // jsdom 등 IntersectionObserver 가 없으면 기록하지 않는다(목차 표시만 빠진다)
    if (!node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        recordRead(userId, volume, firstChunk, lastChunk);
      },
      { threshold: 0.35 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [volume, firstChunk, lastChunk, userId]);
  const isSectionDone = Boolean(place.section) && place.part === place.parts;
  const next = page < totalPages ? nextLabels(place) : null;
  const nextCard = next && (
    <Link className="wd-next" href={wordsPageHref(volume, page + 1)}>
      <span>
        <small>{next.small}</small>
        <b>{next.title}</b>
      </span>
      <span className="wd-next__go" aria-hidden="true">
        <ArrowRight size={20} />
      </span>
    </Link>
  );
  // 질문이 없는 요약(또는 아직 못 받은 요약)이면 입구를 두지 않고 읽음 뒤에도 열지 않는다
  const meditateSummary = useMeditateSummary(meditate?.summaryId ?? null);
  const questions = meditate ? meditateQuestions(meditateSummary.data).length : 0;
  const openMeditate = questions > 0 ? meditate?.onOpen : undefined;
  const entry = openMeditate && (
    <MeditateEntry questions={questions} picture={meditatePicture(meditateSummary.data)} onOpen={openMeditate} />
  );
  const studyCheck = <StudyCheck study={study} onDone={openMeditate} onLogin={onLogin} />;
  return (
    <section className="wd-end" aria-labelledby="wd-end-title" ref={ref}>
      <h2 className="wd-end__t" id="wd-end-title">
        {isSectionDone && (
          <span className="wd-fin" aria-hidden="true">
            <Check size={14} strokeWidth={3} />
          </span>
        )}
        {endTitle(place)}
      </h2>
      <p className="wd-end__s">{endSubtitle(workTitle, place)}</p>
      {/* 그날 첫 기록 전에는 기록 칸이 먼저, 기록한 뒤에는 다음 구간이 먼저다. 묵상 입구는 읽음 칸 바로 아래 */}
      {!canRecordStudy ? (
        <>
          {nextCard}
          {entry}
        </>
      ) : study.isFirst ? (
        <>
          {studyCheck}
          {entry}
          {nextCard}
        </>
      ) : (
        <>
          {nextCard}
          {studyCheck}
          {entry}
        </>
      )}
      {page > 1 && (
        <div className="wd-end__links">
          <Link href={wordsPageHref(volume, page - 1)}>
            <ChevronLeft size={16} aria-hidden="true" />
            이전 구간
          </Link>
        </div>
      )}
    </section>
  );
}
