"use client";

// /meditate — 네 단계 훈독. 표지(처음·이어하기) → 새김 → 발견 → 적용 → 기도 → 마침. 단계는 이 화면의 상태이고 주소에 싣지 않는다.
// 로그인하면 진행·밑줄·고른 답·적은 글을 계정 기록에 저장한다(use-meditate-record.ts) — 서버가 원본이고 기기에는 남기지 않는다. 마친 진행을 저장하면 서버가 오늘 마침도 함께 남긴다.
// 비로그인이면 화면 상태가 원본이고 탭 임시본(sessionStorage)에만 둔다(guest-draft.ts). 처음 마칠 때 한 번만 간직하기(로그인)를 묻고, 마침 화면에는 늘 간직하기 줄을 둔다.
// 간직하기 버튼(마침 시트·마친 화면)으로 시작한 로그인이면 같은 날 그 진행을 계정으로 넘긴다(handoff.ts). 다른 길로 로그인하면 넘기지 않는다.
// 저장이 막혀도 화면은 이어진다. 훈독 나눔은 마침 화면에서 본인이 고른 항목만 따로 보낸다.
// 화면이 바뀌면 맨 위로 올리고 새 제목(h2)으로 포커스를 옮긴다. 앱 셸이 h1 을 그리므로 제목은 h2 다.
// 모양은 확정 시안(네 단계 훈독 최종안)을 따른다. 훈독 노트·이미지 저장·소리 내어 듣기는 이 화면에 두지 않는다.
import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react/dist/ssr/ArrowCounterClockwise";
import { BellIcon } from "@phosphor-icons/react/dist/ssr/Bell";
import { BookOpenIcon } from "@phosphor-icons/react/dist/ssr/BookOpen";
import { CaretRightIcon } from "@phosphor-icons/react/dist/ssr/CaretRight";
import { CheckIcon } from "@phosphor-icons/react/dist/ssr/Check";
import { HandsPrayingIcon } from "@phosphor-icons/react/dist/ssr/HandsPraying";
import { HouseIcon } from "@phosphor-icons/react/dist/ssr/House";
import { LockIcon } from "@phosphor-icons/react/dist/ssr/Lock";
import { NotebookIcon } from "@phosphor-icons/react/dist/ssr/Notebook";
import { ShareIcon } from "@phosphor-icons/react/dist/ssr/Share";
import { StarIcon } from "@phosphor-icons/react/dist/ssr/Star";
import { WarningCircleIcon } from "@phosphor-icons/react/dist/ssr/WarningCircle";
import { XIcon } from "@phosphor-icons/react/dist/ssr/X";
import { ChevronRight, Quote } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type KeyboardEvent, type ReactNode, type RefObject, useEffect, useId, useMemo, useRef, useState } from "react";
import { HoondokButton, HoondokMascot, type MascotPose, SceneEnd, SkyStars } from "@/components/hoondok";
import { isHoondokCardsEnabled } from "@/features/hoondok/flag";
import type { SkySlot } from "@/features/hoondok/sky";
import { onboardingHref } from "@/features/identity/gate";
import type { HoondokUser } from "@/features/identity/types";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { CollectionSheet } from "../../cards/components/collection-sheet";
import { LineShare } from "../../cards/components/line-share";
import { HoondokMark } from "../../cards/components/photo-card";
import { defaultBackground, photoSrc } from "../../cards/look";
import type { PickCard } from "../../cards/picker";
import { SKY_OWL, useSkySlot } from "../../components/home-sky";
import { PageSky } from "../../components/page-sky";
import { RecordLoginSheet } from "../../components/record-login-sheet";
import { TodayNote } from "../../note/components/today-note";
import { useKstDate } from "../../use-kst-date";
import { useWeeklyBookmark } from "../../weekly/use-weekly";
import type { AiDailyToday } from "../api";
import { BgmButton, BgmRow, BgmSheet } from "../bgm/bgm-sheet";
import { useBgm } from "../bgm/use-bgm";
import { meditationShareText } from "../card-keep";
import { hasAskedKeep, markKeepAsked } from "../first-time";
import { markKeepIntent, writeGuestDraft } from "../guest-draft";
import { type HandoffNotice, useMeditateStart } from "../handoff";
import { markedTexts } from "../marks";
import { pastDayHref } from "../past";
import {
  closeAt,
  completeStep,
  freshProgress,
  hasProgress,
  isHoondokDone,
  jumpTo,
  nextFrom,
  OWN_CHOICE,
  type Progress,
  prayOnly,
  prevFrom,
  STEP_NUMBERS,
  type Step,
  setMarks,
  skipStep,
  start,
} from "../progress";
import { MeditateShare, usePrayerShare } from "../share/meditate-share";
import {
  imagesFor,
  openDateLabel,
  parseVerses,
  rangeLabel,
  STEP_DESC,
  STEP_MINUTES,
  STEP_NAMES,
  STEP_TITLES,
  stampLabel,
  type Verse,
  wordHeadLabel,
  wordLocLabel,
} from "../text";
import { useAiDailyToday } from "../use-ai-daily";
import { useCardKeep } from "../use-card-keep";
import { type SaveMode, type SaveStatus, useMeditateRecord } from "../use-meditate-record";
import { MeditateWordSheet, ReWordButton, Verses } from "./meditate-word";

type Screen = "cover" | Step | "done";
const LINE_MAX = 500;
const SAVE_FAILED = "저장하지 못했어요. 다시 연결되면 저장할게요";
/** 비로그인 마침 시트·기도 단계의 안내. 시트와 같은 말을 쓴다 */
const GUEST_FINISH_TEXT =
  "‘간직하기’를 눌러 로그인하면 적은 글까지 계정에 남아요. 그냥 마치면 이 창을 닫을 때 사라져요.";
/** 비로그인 마침 화면의 간직하기 줄 */
const GUEST_KEEP_TEXT = "‘간직하기’를 눌러 로그인하면 오늘 훈독과 적은 글이 계정에 남아요.";

/** 적은 글 아래 한 줄 — 로그인이면 저장 상태(status), 비로그인(null)이면 계정에 남기는 방법 */
function noteFor(status: SaveStatus | null, hasLine: boolean): ReactNode {
  if (status === null) return hasLine ? "마친 뒤 ‘간직하기’를 눌러 로그인하면 적은 글이 계정에 남아요" : null;
  if (status === "failed") return SAVE_FAILED;
  if (!hasLine || status !== "saved") return null;
  return (
    <>
      <CheckIcon size={16} weight="bold" aria-hidden="true" />
      저장했어요
    </>
  );
}

function Loading() {
  return (
    <Frame>
      <div className="md-skel md-pad" aria-busy="true">
        <span className="wd-skel wd-skel--head" aria-hidden="true" />
        <span className="wd-skel md-skel__choice" aria-hidden="true" />
        <span className="wd-skel md-skel__choice" aria-hidden="true" />
      </div>
    </Frame>
  );
}

function LoadError({ text, onRetry }: { text: string; onRetry: () => void }) {
  return (
    <Frame>
      <CloseBar />
      <div className="md-pad">
        <div className="md-alert" role="alert">
          <WarningCircleIcon size={20} aria-hidden="true" />
          <span className="md-alert__tx">{text}</span>
          <HoondokButton variant="line" isSmall className="md-alert__retry" onClick={onRetry}>
            다시 시도
          </HoondokButton>
        </div>
      </div>
    </Frame>
  );
}

/** isShort: 주소의 ?short=1 — 아직 시작하지 않은 날에만 짧게 하기로 바로 들어간다 */
export function MeditateFlow({ serverSlot, isShort = false }: { serverSlot: SkySlot; isShort?: boolean }) {
  const today = useAiDailyToday();
  if (today.isPending) return <Loading />;
  // 서버 null 만 쉬는 날이다. 네트워크·서버 오류는 다시 시도를 둔다([가정])
  if (today.isError) return <LoadError text="오늘 훈독을 불러오지 못했어요." onRetry={() => void today.refetch()} />;
  if (!today.data) {
    return (
      <Frame>
        <CloseBar />
        <div className="empty md-empty">
          <HoondokMascot pose="rest" size={96} />
          <h2 className="empty__title">오늘은 쉬는 날이에요</h2>
          <p className="empty__body">네 단계 훈독은 새 말씀이 열리는 날 다시 찾아와요.</p>
          <Link className="btn btn-primary" href="/">
            홈으로
          </Link>
        </div>
      </Frame>
    );
  }
  return (
    <Start
      key={`${today.data.open_date}:${today.data.id}`}
      content={today.data}
      serverSlot={serverSlot}
      isShort={isShort}
    />
  );
}

/** 첫 진행을 정한다 — 로그인이면 서버 기록(또는 넘긴 임시본), 비로그인이면 탭 임시본. 정하는 동안은 불러오는 중으로 그린다 */
function Start({ content, serverSlot, isShort }: { content: AiDailyToday; serverSlot: SkySlot; isShort: boolean }) {
  const { user, isLoading } = useCurrentUser();
  const start = useMeditateStart(content, user, isLoading);
  if (start.kind === "loading") return <Loading />;
  if (start.kind === "error") return <LoadError text="오늘 훈독 기록을 불러오지 못했어요." onRetry={start.retry} />;
  return (
    <Flow
      key={`${user?.id ?? "guest"}:${start.key}`}
      content={content}
      serverSlot={serverSlot}
      user={user}
      initial={start.progress}
      isShort={isShort}
      notice={start.notice}
      onRetryHandoff={start.retry}
      onRecover={start.recover}
    />
  );
}

const NOTICE_TEXT = {
  kept: "오늘 이미 남긴 훈독이 있어 그 기록을 보여 드려요",
  stale: "날짜가 바뀌어 지난 훈독은 옮기지 못했어요",
  failed: "아직 저장하지 못했어요",
} as const;

/** 로그인하고 돌아왔을 때 넘기기 결과 한 줄. 실패면 다시 저장을 둔다 */
function Notice({ notice, onRetry }: { notice: Exclude<HandoffNotice, null>; onRetry?: () => void }) {
  return (
    <div className="md-pad">
      <div className="md-alert" role={notice === "failed" ? "alert" : "status"}>
        <WarningCircleIcon size={20} aria-hidden="true" />
        <span className="md-alert__tx">{NOTICE_TEXT[notice]}</span>
        {notice === "failed" && onRetry && (
          <HoondokButton variant="line" isSmall className="md-alert__retry" onClick={onRetry}>
            다시 저장
          </HoondokButton>
        )}
      </div>
    </div>
  );
}

/** 화면 하나의 틀. 표지·마침은 위에 하늘 머리(sky), 맨 끝에 눈 풍경(hasEnd)을 둔다 */
function Frame({ sky, hasEnd = false, children }: { sky?: ReactNode; hasEnd?: boolean; children: ReactNode }) {
  return (
    <div className="md-screen">
      {sky}
      <section className="col col--read md">{children}</section>
      {hasEnd && <SceneEnd />}
    </div>
  );
}

/** 표지·마침의 하늘 머리: 제목(h2)·한 줄·부엉이, 왼쪽 위에 닫기, 오른쪽 위에 배경음 */
function SkyHead({
  serverSlot,
  titleRef,
  title,
  sub,
  pose,
  action,
  hasStar = false,
}: {
  serverSlot: SkySlot;
  titleRef: RefObject<HTMLHeadingElement | null>;
  title: ReactNode;
  sub: ReactNode;
  pose: MascotPose;
  /** 오른쪽 위 버튼(배경음) */
  action?: ReactNode;
  /** 오른쪽 위 하늘에 켜지는 오늘의 금별(로그인해서 마친 화면). 장식이라 읽지 않는다 */
  hasStar?: boolean;
}) {
  return (
    <PageSky
      className={pose === "reading" ? "pagesky--md pagesky--word" : "pagesky--md"}
      serverSlot={serverSlot}
      titleRef={titleRef}
      title={title}
      sub={sub}
      pose={pose}
    >
      <Link className="md-ibtn md-skyx" href="/" aria-label="닫기">
        <XIcon size={24} aria-hidden="true" />
      </Link>
      {action && <div className="md-skyact">{action}</div>}
      {hasStar && (
        <span className="md-todaystar" aria-hidden="true">
          <StarIcon weight="fill" className="md-todaystar__ic" />
        </span>
      )}
    </PageSky>
  );
}

/** 표지·마침의 머리: 닫기(X)만 둔다 */
function CloseBar() {
  return (
    <header className="md-appbar">
      <Link className="md-ibtn" href="/" aria-label="닫기">
        <XIcon size={24} aria-hidden="true" />
      </Link>
    </header>
  );
}

function Title({
  titleRef,
  className,
  children,
}: {
  titleRef: RefObject<HTMLHeadingElement | null>;
  className: string;
  children: ReactNode;
}) {
  return (
    <h2 className={className} tabIndex={-1} ref={titleRef}>
      {children}
    </h2>
  );
}

function Flow({
  content,
  serverSlot,
  user,
  initial,
  isShort,
  notice,
  onRetryHandoff,
  onRecover,
}: {
  content: AiDailyToday;
  serverSlot: SkySlot;
  user: HoondokUser | null;
  initial: Progress;
  isShort: boolean;
  notice: HandoffNotice;
  onRetryHandoff?: () => void;
  onRecover?: () => void;
}) {
  const slot = useSkySlot(serverSlot);
  // ?short=1 은 아직 아무것도 하지 않은 날에만 짧게 하기 새김으로 바로 연다. 진행 중이거나 마친 기록은 덮지 않는다.
  // 들어오기만 해서는 저장하지 않는다 — 첫 동작(밑줄·다음)에서 짧게 하기 진행이 저장된다.
  const isShortEntry = isShort && !onRecover && !hasProgress(initial);
  const [progress, setProgress] = useState<Progress>(() => (isShortEntry ? start(initial, true) : initial));
  const [screen, setScreen] = useState<Screen>(() => (initial.finished ? "done" : isShortEntry ? 1 : "cover"));
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const [isBgmOpen, setIsBgmOpen] = useState(false);
  // 비로그인으로 마치려는 순간의 진행 — 기록 시트가 열려 있는 동안만 값이 있다
  const [askingFinish, setAskingFinish] = useState<Progress | null>(null);
  const record = useMeditateRecord(content.id, user);
  // 넘기기 실패 안내는 그 뒤 저장에 한 번 성공하면 거둔다(서버가 원본이 됐다)
  const notes = notice && !(notice === "failed" && record.hasSaved) && (
    <Notice notice={notice} onRetry={onRetryHandoff} />
  );
  // 배경음은 사용자가 튼 뒤로 표지·단계·설정 시트를 오가도 이어진다. 단계에서 마침·표지(나중에 이어하기)로 나가면 잦아든다.
  const bgm = useBgm();
  const bgmSheet = isBgmOpen && <BgmSheet bgm={bgm} onClose={() => setIsBgmOpen(false)} />;
  const titleRef = useRef<HTMLHeadingElement>(null);
  const finishHintId = useId();
  const hasMoved = useRef(false);
  const verses = useMemo(
    () => parseVerses(content.source_paragraphs, content.content.key_paragraph, content.content.key_sentence),
    [content],
  );

  const prayerShare = usePrayerShare(
    user?.id ?? null,
    content.id,
    {
      marked: markedTexts(verses, progress.marks),
      find: progress.completed.includes(2) ? choiceText(progress, content, "find") : null,
      act: progress.completed.includes(3) ? choiceText(progress, content, "act") : null,
    },
    screen === 4,
    screen === "done" && progress.finished && record.status === "saved",
    record.status === "failed",
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: screen 이 바뀔 때 맨 위로 스크롤하고 제목에 포커스를 옮기는 트리거
  useEffect(() => {
    if (!hasMoved.current) return;
    window.scrollTo(0, 0);
    titleRef.current?.focus();
  }, [screen]);

  // 로그인이면 계정에 저장(글 입력은 멈추면), 비로그인이면 탭 임시본에 둔다(새로고침 대비)
  function save(next: Progress, mode: SaveMode = "now") {
    setProgress(next);
    if (user) record.save(next, mode);
    else writeGuestDraft(content, next);
  }

  function go(next: Progress, target: Screen) {
    if (next !== progress) save(next);
    hasMoved.current = true;
    if (typeof screen === "number" && typeof target !== "number") bgm.end();
    setScreen(target);
  }

  const toStep = (next: Progress): Screen => (next.finished ? "done" : next.at === 0 ? "cover" : next.at);
  // 다음 화면으로 — 로그인이면 마친 진행을 저장하면 서버가 오늘 마침도 남긴다.
  // 비로그인은 이번 이동으로 네 단계를 처음 마치면(마치기·마지막 건너뛰기) 기기에서 한 번만 간직하기를 묻고, 시트에서 고른 뒤에 마침 화면으로 간다.
  function advance(next: Progress) {
    if (next.finished && !progress.finished && !user && !hasAskedKeep()) {
      markKeepAsked();
      setAskingFinish(next);
      return;
    }
    go(next, toStep(next));
  }
  const onMarks = (marks: string[]) => save(setMarks(progress, marks));
  const openSheet = () => setIsSheetOpen(true);
  const sheet = isSheetOpen && (
    <MeditateWordSheet
      content={content}
      verses={verses}
      marks={progress.marks}
      onChange={onMarks}
      onClose={() => setIsSheetOpen(false)}
    />
  );

  if (screen === "cover") {
    return (
      <Frame
        hasEnd
        sky={
          <SkyHead
            serverSlot={serverSlot}
            titleRef={titleRef}
            title={content.content.title}
            sub={
              // 항목마다 한 덩이로 묶고 가운뎃점은 뒤 항목 앞에 붙인다 — 줄이 꺾여도 점이 줄 끝에 매달리지 않는다
              <>
                <span>{openDateLabel(content.open_date)}</span> <span>· {rangeLabel(content)}</span>{" "}
                <span>· {progress.short ? "짧게 약 3분" : "네 단계 약 7분"}</span>
              </>
            }
            pose="reading"
            action={<BgmButton bgm={bgm} onOpen={() => setIsBgmOpen(true)} />}
          />
        }
      >
        {notes}
        {onRecover && !hasProgress(progress) && (
          <div className="md-keep">
            <p className="md-keep__line">
              이 탭에서 로그인 전에 마친 훈독이 있어요. 내 기록이라면 계정에 저장하고 나눔을 열 수 있어요.
            </p>
            <div className="md-keep__acts">
              <button type="button" className="md-keep__btn" onClick={onRecover}>
                마친 훈독 간직하기
              </button>
            </div>
          </div>
        )}
        <Cover
          content={content}
          verses={verses}
          progress={progress}
          onStart={(short) => {
            bgm.kick();
            go(start(progress, short), 1);
          }}
          onResume={() => {
            bgm.kick();
            go(progress, toStep(progress));
          }}
          onPrayOnly={() => {
            bgm.kick();
            go(prayOnly(progress), 4);
          }}
          onRestart={() => {
            prayerShare.reset();
            go(freshProgress(), "cover");
          }}
          bgmRow={<BgmRow bgm={bgm} onOpen={() => setIsBgmOpen(true)} />}
        />
        {bgmSheet}
      </Frame>
    );
  }

  if (screen === "done") {
    return (
      <Frame
        hasEnd
        sky={
          <SkyHead
            serverSlot={serverSlot}
            titleRef={titleRef}
            title="오늘 훈독을 마쳤어요"
            sub="오늘 말씀을 마음에 담았어요."
            pose={SKY_OWL[slot]}
            action={<BgmButton bgm={bgm} onOpen={() => setIsBgmOpen(true)} />}
            hasStar={Boolean(user)}
          />
        }
      >
        {notes}
        {prayerShare.notice && (
          <p className="md-private" role="status">
            {prayerShare.notice}
          </p>
        )}
        <Done
          shareBusy={prayerShare.busy}
          content={content}
          verses={verses}
          progress={progress}
          isRecorded={Boolean(user) && progress.finished && record.status === "saved"}
          userId={user?.id ?? null}
          onOpenWord={openSheet}
          onRestart={() => {
            prayerShare.reset();
            go(freshProgress(), "cover");
          }}
        />
        {user && record.status === "failed" && (
          <p className="md-unsynced" role="status">
            {SAVE_FAILED}
          </p>
        )}
        {sheet}
        {bgmSheet}
      </Frame>
    );
  }

  const step = screen;
  const saveNote = (hasLine: boolean) => noteFor(user ? record.status : null, hasLine);
  const next = nextFrom(progress, step);
  const prev = prevFrom(progress, step);
  // 훈독은 새김과 기도를 해야 마친다 — 기도 단계에서 빠진 것을 알리고 마치기를 막는다
  const finishHint =
    step === 4 && !isHoondokDone({ ...progress, completed: [...progress.completed, 4] })
      ? progress.prayed
        ? "새김을 하면 훈독을 마칠 수 있어요. 위에서 새김을 눌러 주세요."
        : "‘기도했어요’를 누르면 훈독을 마칠 수 있어요."
      : prayerShare.invalid
        ? "나눌 내용을 고르거나 나눔 선택을 해제해 주세요."
        : null;

  return (
    <Frame
      sky={
        <div className="md-stage-top">
          <div className="sky md-topsky" data-sky={slot}>
            <div className="sky__bg" aria-hidden="true">
              <span className="sky__layer sky__layer--night" />
              <span className="sky__layer sky__layer--dawn" />
              <span className="sky__layer sky__layer--day" />
              <span className="sky__layer sky__layer--dusk" />
              <SkyStars />
              <svg aria-hidden="true" className="md-topsky__hill" viewBox="0 0 1280 20" preserveAspectRatio="none">
                <path className="sky__near" d="M0 14 C 260 2 520 6 760 13 S 1120 18 1280 8 L1280 20 L0 20Z" />
              </svg>
            </div>
            <div className="md-top__in">
              <div className="md-stage-top__row">
                <button
                  type="button"
                  className="md-ibtn"
                  aria-label="닫고 나중에 이어하기"
                  onClick={() => go(closeAt(progress, step), "cover")}
                >
                  <XIcon size={24} aria-hidden="true" />
                </button>
                <span className="md-stage-top__n">
                  {STEP_NAMES[step]} · <span className="md-num">{step}/4</span>
                </span>
                <BgmButton bgm={bgm} onOpen={() => setIsBgmOpen(true)} />
                {step < 4 ? (
                  <button
                    type="button"
                    className="md-text-btn"
                    onClick={() => {
                      advance(skipStep(progress, step));
                    }}
                  >
                    건너뛰기
                  </button>
                ) : (
                  <span className="md-spacer" aria-hidden="true" />
                )}
              </div>
            </div>
          </div>
          <div className="md-top__in">
            <Trail progress={progress} step={step} onJump={(to) => go(jumpTo(progress, step, to), to)} />
          </div>
        </div>
      }
    >
      <div className="md-stage">
        <Title titleRef={titleRef} className="md-stage__h">
          {STEP_TITLES[step]}
        </Title>
        {step === 1 && <StepWord content={content} verses={verses} marks={progress.marks} onChange={onMarks} />}
        {step === 2 && (
          <StepChoose
            kind="find"
            content={content}
            progress={progress}
            saveNote={saveNote}
            onChange={save}
            onOpenWord={openSheet}
          />
        )}
        {step === 3 && (
          <>
            <StepChoose
              kind="act"
              content={content}
              progress={progress}
              saveNote={saveNote}
              onChange={save}
              onOpenWord={openSheet}
            />
            {/* 오늘의 한 줄 — 예전 /read 화면의 메모를 저장소 그대로 적용 단계에 둔다 */}
            <TodayNote readingDate={content.open_date} />
          </>
        )}
        {step === 4 && (
          <StepPray
            content={content}
            progress={progress}
            isSignedIn={Boolean(user)}
            onChange={save}
            onOpenWord={openSheet}
          />
        )}
        {prayerShare.panel}
        {finishHint && (
          <p className="md-finish-hint" id={finishHintId} role="status">
            {finishHint}
          </p>
        )}
      </div>
      <div className="md-bar">
        <HoondokButton
          variant="line"
          onClick={() => (prev ? go({ ...progress, at: prev }, prev) : go(progress, "cover"))}
        >
          이전
        </HoondokButton>
        <HoondokButton
          disabled={Boolean(finishHint)}
          aria-describedby={finishHint ? finishHintId : undefined}
          onClick={() => {
            if (step === 4) prayerShare.finish();
            advance(completeStep(progress, step));
          }}
        >
          {next && step < 4 ? `다음 · ${STEP_NAMES[next]}` : prayerShare.enabled ? "훈독 마치고 나누기" : "훈독 마치기"}
        </HoondokButton>
      </div>
      {sheet}
      {bgmSheet}
      {askingFinish && (
        <RecordLoginSheet
          returnTo="/meditate"
          title="적은 글을 간직하려면"
          lede={GUEST_FINISH_TEXT}
          recordLabel="간직하기"
          onRecord={() => {
            // 로그인으로 떠나기 전에 마친 진행을 탭 임시본에 두고 간직 표시를 남긴다 — 돌아오면 계정으로 넘기고 마침 화면에서 시작한다
            go(askingFinish, "done");
            markKeepIntent();
          }}
          onSkip={() => {
            // 다시 묻지 않는 다음 마침과 같게 마친 진행을 탭 임시본에 둔다 — 홈이 오늘 마친 것을 안다. 마침 화면의 간직하기를 누르지 않으면 간직 표시가 없어 나중에 로그인해도 계정으로 넘기지 않는다
            go(askingFinish, "done");
          }}
          onClose={() => setAskingFinish(null)}
        />
      )}
    </Frame>
  );
}

const nodeState = (progress: Progress, s: Step, step: Step) =>
  s === step ? "now" : progress.skipped.includes(s) ? "skip" : progress.completed.includes(s) ? "done" : "todo";

const NODE_SUFFIX = { now: ", 지금", skip: ", 건너뜀", done: ", 마침", todo: "" } as const;

/** 단계 머리의 가로 오솔길. 점을 누르면 그 단계로 옮기고, 부엉이가 지금 단계로 걸어간다(전역 reduced-motion 규칙이 끈다) */
function Trail({ progress, step, onJump }: { progress: Progress; step: Step; onJump: (to: Step) => void }) {
  const owlLeft = `${12.5 + 25 * (step - 1)}%`;
  return (
    <div className="md-trail">
      <span className="md-trail__line" aria-hidden="true" />
      <span className="md-trail__fill" style={{ width: `${25 * (step - 1)}%` }} aria-hidden="true" />
      <div className="md-trail__nodes">
        {STEP_NUMBERS.map((s) => {
          const state = nodeState(progress, s, step);
          return (
            <button
              key={s}
              type="button"
              className="md-tnode"
              data-s={state}
              aria-label={`${s}단계 ${STEP_NAMES[s]}${NODE_SUFFIX[state]}`}
              aria-current={state === "now" ? "step" : undefined}
              onClick={() => s !== step && onJump(s)}
            >
              <span className="md-tnode__dot">
                {state === "done" && <CheckIcon size={16} weight="bold" aria-hidden="true" />}
              </span>
              <span className="md-tnode__lab">{STEP_NAMES[s]}</span>
            </button>
          );
        })}
      </div>
      <span className="md-trail__owl" style={{ left: owlLeft }}>
        <HoondokMascot pose="focus" size={38} motion="none" />
      </span>
    </div>
  );
}

function choiceText(progress: Progress, content: AiDailyToday, kind: "find" | "act"): string | null {
  const choice = progress.choice[kind];
  if (choice === null) return null;
  if (choice === OWN_CHOICE) return progress.lines[kind].trim() || null;
  const options = kind === "find" ? content.content.discover_options : content.content.apply_missions;
  return options[choice] ?? null;
}

function Cover({
  content,
  verses,
  progress,
  onStart,
  onResume,
  onPrayOnly,
  onRestart,
  bgmRow,
}: {
  content: AiDailyToday;
  verses: Verse[];
  progress: Progress;
  onStart: (short: boolean) => void;
  onResume: () => void;
  onPrayOnly: () => void;
  onRestart: () => void;
  bgmRow?: ReactNode;
}) {
  const isResume = hasProgress(progress) && !progress.finished && progress.at !== 0;
  const at = progress.at === 0 ? 1 : progress.at;
  const { content: draft } = content;

  function state(s: Step): "skip" | "done" | "now" | "todo" {
    if (!isResume) return "todo";
    if (s === at) return "now";
    if (progress.skipped.includes(s)) return "skip";
    if (progress.completed.includes(s)) return "done";
    return "todo";
  }

  function tag(s: Step, st: ReturnType<typeof state>): string {
    if (st === "skip") return progress.short && (s === 2 || s === 3) ? "짧게 하기에서 빠짐" : "건너뜀";
    if (st === "now") return "여기서 멈춤";
    if (st === "done") return "마침";
    return STEP_MINUTES[s];
  }

  function trace(s: Step, st: ReturnType<typeof state>): ReactNode {
    if (!isResume || (st !== "done" && st !== "now")) return null;
    if (s === 1) {
      const sentences = markedTexts(verses, progress.marks);
      if (sentences.length === 0) return null;
      return (
        <div className="md-trace">
          <small>남긴 밑줄 {sentences.length}개</small>
          <mark>{sentences[0]}</mark>
          {sentences.length > 1 && ` 외 ${sentences.length - 1}개`}
        </div>
      );
    }
    if (s === 2 || s === 3) {
      const kind = s === 2 ? "find" : "act";
      if (progress.choice[kind] === null) return null;
      const own = s === 2 ? "내 말로 적기로 했어요" : "내 실천을 적기로 했어요";
      return (
        <div className="md-trace">
          <small>{s === 2 ? "고른 답" : "고른 실천"}</small>
          {choiceText(progress, content, kind) ?? own}
        </div>
      );
    }
    return null;
  }

  return (
    <div className="md-cover">
      {(isResume || draft.opening) && (
        <div className="md-owl-say">
          <p className="md-bubble">
            {isResume ? (
              <>
                <b>{STEP_NAMES[at]}</b>에서 멈췄어요. 그은 밑줄과 고른 답은 그대로 있어요. 그 자리부터 이어 걸어요.
              </>
            ) : (
              draft.opening
            )}
          </p>
        </div>
      )}
      <ol className="md-path" aria-label="훈독 네 단계">
        {STEP_NUMBERS.map((s) => {
          const st = state(s);
          return (
            <li key={s} className="md-path__st" data-s={st}>
              <span className="md-path__dot" aria-hidden="true">
                {st === "done" ? <CheckIcon size={20} weight="bold" /> : s}
              </span>
              <div className="md-path__bd">
                <div className="md-path__name">
                  {STEP_NAMES[s]}
                  <span>{tag(s, st)}</span>
                </div>
                <p className="md-path__desc">{STEP_DESC[s]}</p>
                {trace(s, st)}
              </div>
            </li>
          );
        })}
      </ol>
      <div className="md-cover__go">
        {isResume ? (
          <>
            <HoondokButton onClick={onResume}>{STEP_NAMES[at]}부터 이어하기</HoondokButton>
            {at < 4 && (
              <button type="button" className="md-alt" onClick={onPrayOnly}>
                <b>기도만 하고 마치기</b> · 약 1분
              </button>
            )}
          </>
        ) : (
          <>
            <HoondokButton onClick={() => onStart(false)}>네 단계로 시작 · 약 7분</HoondokButton>
            <button type="button" className="md-alt" onClick={() => onStart(true)}>
              <b>짧게 하기</b> · 새김과 기도만, 약 3분
            </button>
          </>
        )}
        {bgmRow}
        <div className="md-tools">
          {isResume ? (
            <button type="button" onClick={onRestart}>
              <ArrowCounterClockwiseIcon size={24} aria-hidden="true" />
              처음부터
            </button>
          ) : (
            // 알림 시각은 알림 화면이 갖는다. 표지에는 시각을 싣지 않는다([가정])
            <Link href="/notifications">
              <BellIcon size={24} aria-hidden="true" />
              알림
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}

function StepWord({
  content,
  verses,
  marks,
  onChange,
}: {
  content: AiDailyToday;
  verses: Verse[];
  marks: string[];
  onChange: (marks: string[]) => void;
}) {
  const count = markedTexts(verses, marks).length;
  return (
    <>
      <div className="md-guide" role="status" aria-live="polite">
        <HoondokMascot pose="focus" size={44} />
        <p>
          {count > 0 ? (
            <>
              밑줄 <b>{count}개</b>를 그었어요.
            </>
          ) : (
            <>
              마음에 닿는 글자를 <b>길게 눌러 끌면</b> 원하는 만큼 밑줄을 그을 수 있어요.
            </>
          )}
        </p>
      </div>
      <article className="md-word" aria-label="오늘의 말씀 원문">
        <div className="md-word__head">
          <span className="md-word__src">{wordHeadLabel(content)}</span>
          <span className="badge">원문</span>
        </div>
        <p className="md-word__loc">{wordLocLabel(content)}</p>
        <Verses verses={verses} marks={marks} onChange={onChange} />
      </article>
    </>
  );
}

function Explain({
  label,
  note,
  pose,
  images,
  body,
  grounds,
}: {
  label: string;
  note?: string;
  pose: "search";
  images?: AiDailyToday["images"];
  body: string;
  grounds?: number[];
}) {
  return (
    <div className="md-ai">
      <div className="md-ai__lab">
        <HoondokMascot pose={pose} size={32} />
        <span>
          {label}
          {note && <small>{note}</small>}
        </span>
      </div>
      {images?.map((image) => (
        <figure key={image.id} className="md-fig">
          {/* 관리자가 올린 그림을 원본 크기 그대로 보인다(next/image 최적화 경로를 거치지 않는다) */}
          {/* biome-ignore lint/performance/noImgElement: 위 주석의 이유(원본 크기 그대로) */}
          <img
            src={image.url}
            width={image.width}
            height={image.height}
            alt={image.caption ?? ""}
            loading="lazy"
            decoding="async"
          />
          {image.caption && <figcaption>{image.caption}</figcaption>}
        </figure>
      ))}
      <p className="md-ai__body">{body}</p>
      {grounds && grounds.length > 0 && (
        <div className="md-ai__src">
          <BookOpenIcon size={20} aria-hidden="true" />
          <span>근거 {grounds.join("·")}단락</span>
        </div>
      )}
    </div>
  );
}

const CHOOSE_TEXT = {
  find: {
    label: "해설",
    own: "내 말로 적을래요",
    lineLabel: "한 줄 더 적어 볼까요",
    placeholder: "그래서 나는…",
  },
  act: {
    label: "적용 도움말",
    own: "내 실천을 적을래요",
    lineLabel: "누구에게, 언제?",
    placeholder: "예: 점심에 어머니께 전화",
  },
} as const;

/** 보기 하나만 고르는 라디오 묶음. 화살표로 옮기면 바로 고른다(WAI 라디오 패턴) */
function Options({
  labelledBy,
  label,
  options,
  ownIndex,
  value,
  onChange,
}: {
  labelledBy?: string;
  label?: string;
  options: readonly string[];
  ownIndex?: number;
  value: number | null;
  onChange: (index: number) => void;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const focusIndex = value ?? 0;

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const delta = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    if (!delta) return;
    event.preventDefault();
    const nextIndex = (index + delta + options.length) % options.length;
    onChange(nextIndex);
    refs.current[nextIndex]?.focus();
  }

  return (
    <div className="md-opts" role="radiogroup" aria-labelledby={labelledBy} aria-label={label}>
      {options.map((option, index) => (
        // biome-ignore lint/a11y/useSemanticElements: 버튼 모양 선택지에 radio 역할만 준다. input[type=radio] 로 바꾸면 선택지 컴포넌트를 새로 짜야 한다
        <button
          // biome-ignore lint/suspicious/noArrayIndexKey: 고정 선택지 목록이라 순서가 바뀌지 않는다
          key={`${index}-${option}`}
          ref={(node) => {
            refs.current[index] = node;
          }}
          type="button"
          role="radio"
          aria-checked={value === index}
          tabIndex={index === focusIndex ? 0 : -1}
          className={index === ownIndex ? "md-opt md-opt--own" : "md-opt"}
          onClick={() => onChange(index)}
          onKeyDown={(event) => onKeyDown(event, index)}
        >
          <span className="md-opt__r" aria-hidden="true" />
          {option}
        </button>
      ))}
    </div>
  );
}

function StepChoose({
  kind,
  content,
  progress,
  saveNote,
  onChange,
  onOpenWord,
}: {
  kind: "find" | "act";
  content: AiDailyToday;
  progress: Progress;
  /** 적은 글 아래 한 줄(저장 상태·안내). 글이 있는지를 받는다 */
  saveNote: (hasLine: boolean) => ReactNode;
  onChange: (next: Progress, mode?: SaveMode) => void;
  onOpenWord: () => void;
}) {
  const questionId = useId();
  const lineId = useId();
  const text = CHOOSE_TEXT[kind];
  const draft = content.content;
  const isFind = kind === "find";
  const options = [...(isFind ? draft.discover_options : draft.apply_missions), text.own];
  const choice = progress.choice[kind];
  const line = progress.lines[kind];

  return (
    <>
      <ReWordButton onClick={onOpenWord} />
      <Explain
        label={text.label}
        pose="search"
        images={imagesFor(content.images, isFind ? "s2" : "s3")}
        body={isFind ? draft.discover_explanation : draft.apply_explanation}
        grounds={isFind ? draft.grounds : undefined}
      />
      <div className="md-q">
        <h3 className="md-q__h" id={questionId}>
          {isFind ? draft.discover_question : "오늘 해 볼 작은 실천을 하나 골라요"}
        </h3>
        {isFind && <p className="md-q__by">하나만 고르면 돼요</p>}
        <Options
          labelledBy={questionId}
          options={options}
          ownIndex={OWN_CHOICE}
          value={choice}
          onChange={(index) => onChange({ ...progress, choice: { ...progress.choice, [kind]: index } })}
        />
        {(choice !== null || line !== "") && (
          <div className="md-line">
            <label className="md-line__lab" htmlFor={lineId}>
              {text.lineLabel} <span>안 적어도 돼요</span>
            </label>
            <textarea
              id={lineId}
              maxLength={LINE_MAX}
              placeholder={text.placeholder}
              value={line}
              onChange={(event) =>
                onChange({ ...progress, lines: { ...progress.lines, [kind]: event.target.value } }, "typing")
              }
            />
            <p className="md-saved" role="status">
              {saveNote(line.trim() !== "")}
            </p>
          </div>
        )}
      </div>
    </>
  );
}

function StepPray({
  content,
  progress,
  isSignedIn,
  onChange,
  onOpenWord,
}: {
  content: AiDailyToday;
  progress: Progress;
  isSignedIn: boolean;
  onChange: (next: Progress) => void;
  onOpenWord: () => void;
}) {
  return (
    <>
      <ReWordButton onClick={onOpenWord} />
      <Explain label="기도문" note="내 말로 바꿔 드려도 좋아요" pose="search" body={content.content.prayer} />
      <button
        type="button"
        className="md-prayed"
        aria-pressed={progress.prayed}
        onClick={() => onChange({ ...progress, prayed: !progress.prayed })}
      >
        <HandsPrayingIcon size={24} aria-hidden="true" />
        {progress.prayed ? "기도했어요 · 남겼어요" : "기도했어요"}
      </button>
      <p className="md-private">
        <LockIcon size={20} aria-hidden="true" />
        {isSignedIn ? "고른 답과 적은 글은 내 계정에 저장돼요." : GUEST_FINISH_TEXT}
      </p>
    </>
  );
}

function WeekLink({ userId, sentence, openDate }: { userId: string; sentence: string; openDate: string }) {
  const today = useKstDate();
  const { data, isFetching, isError } = useWeeklyBookmark(userId, today);
  const week = data?.this_week;
  const line = week?.lines.find((entry) => entry.open_date === openDate);
  if (today !== openDate) return null;
  const confirmed = !isFetching && !isError && line?.text === sentence;
  return (
    <Link href="/bookmark?from=meditate" className="md-week">
      <span
        className="md-week__cover"
        aria-hidden="true"
        style={week?.card ? { backgroundImage: `url(${photoSrc(defaultBackground(week.card.id))})` } : undefined}
      />
      <span>
        이번 주 말씀 카드 보기
        <small>
          {confirmed
            ? week?.lines.length === 1
              ? "이번 주 첫 한 줄을 담았어요"
              : "오늘 고른 한 줄도 함께 모였어요"
            : "이번 주에 모은 문장을 확인해 보세요"}
        </small>
      </span>
      <ChevronRight size={20} aria-hidden="true" />
    </Link>
  );
}

function Done({
  shareBusy,
  content,
  verses,
  progress,
  isRecorded,
  userId,
  onOpenWord,
  onRestart,
}: {
  content: AiDailyToday;
  verses: Verse[];
  progress: Progress;
  shareBusy: boolean;
  isRecorded: boolean;
  userId: string | null;
  onOpenWord: () => void;
  onRestart: () => void;
}) {
  const router = useRouter();
  const [photo, setPhoto] = useState<Extract<PickCard, { kind: "line" }> | null>(null);
  const [isCollectOpen, setIsCollectOpen] = useState(false);
  // 로그인해서 마치면 고른 문장·다짐을 내 카드에 남긴다(API-HD-107). 이미 남긴 카드가 있으면 그 값으로 시작한다
  const keep = useCardKeep({ userId, contentId: content.id, openDate: content.open_date, isSaved: isRecorded });
  const [touchedPick, setPick] = useState<number | null>(null);
  const [touchedVow, setIsVowOn] = useState<boolean | null>(null);
  const vowId = useId();
  const pickHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (window.location.hash !== "#pick-sentence") return;
    const frame = requestAnimationFrame(() => {
      pickHeading.current?.focus({ preventScroll: true });
      pickHeading.current?.scrollIntoView({ block: "center" });
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  const marked = markedTexts(verses, progress.marks);
  const sentences = marked.length > 0 ? marked : [content.content.key_sentence];
  const pick = touchedPick ?? (keep.card ? Math.max(0, sentences.indexOf(keep.card.sentence)) : 0);
  const isVowOn = touchedVow ?? keep.card?.include_vow ?? false;
  const sentence = sentences[Math.min(pick, sentences.length - 1)];
  const act = progress.completed.includes(3) ? choiceText(progress, content, "act") : null;
  const vow = isVowOn && act ? act : null;

  // 문장·다짐이 정해질 때마다 맞춘다(없으면 저절로 남기고, 다르면 같은 카드를 고친다). 판정은 훅 안에서 한다
  useEffect(() => {
    keep.sync(sentence, Boolean(vow));
  });

  function openPhoto() {
    setPhoto({
      kind: "line",
      id: `line-${content.open_date}`,
      date: content.open_date,
      text: vow ? `${sentence}\n\n오늘의 다짐 · ${vow}` : sentence,
      work_title: content.work_title?.trim() || content.location_label,
      source_label: content.location_label,
      volume: "",
    });
  }

  return (
    <div className="md-done">
      <ol className="md-mini" aria-label="오늘 걸은 단계">
        {STEP_NUMBERS.map((s) => {
          const isDone = progress.completed.includes(s);
          return (
            <li key={s} data-s={isDone ? "done" : "skip"}>
              {isDone ? STEP_NAMES[s] : `${STEP_NAMES[s]} · 건너뜀`}
            </li>
          );
        })}
      </ol>

      <figure className="md-bm" aria-label="책갈피 카드 미리보기">
        <span className="md-bm__tassel" aria-hidden="true" />
        <div className="pc-frame">
          <div className="pc pc--feed pc--wide">
            {/* biome-ignore lint/performance/noImgElement: 크기를 맞춘 public 정적 자산(홈 사진 카드와 같은 사진) */}
            <img className="pc__img" src="/hoondok/photos/home-morning-field.webp" alt="" />
            <span className="pc__shade" aria-hidden="true" />
            <div className="pc__in">
              <Quote className="pc__quote" aria-hidden="true" fill="currentColor" strokeWidth={0} />
              <div className="pc__body">
                <span className="md-bm__date">{stampLabel(content.open_date)} · 오늘 훈독</span>
                <blockquote className="pc__text">{sentence}</blockquote>
                {vow && <p className="md-bm__vow">오늘의 다짐 · {vow}</p>}
                <div className="pc__foot">
                  <figcaption className="pc__src">{content.location_label}</figcaption>
                  <HoondokMark />
                </div>
              </div>
            </div>
          </div>
        </div>
      </figure>

      {isHoondokCardsEnabled() && userId && isRecorded && keep.status === "kept" && (
        <WeekLink userId={userId} sentence={sentence} openDate={content.open_date} />
      )}
      <div className="md-pick">
        <h3 id="pick-sentence" ref={pickHeading} tabIndex={-1} className="md-pick__h">
          카드에 넣을 문장{" "}
          <span>{marked.length > 0 ? "· 내가 그은 밑줄" : "· 밑줄이 없어 오늘 말씀의 핵심 문장을 넣었어요"}</span>
        </h3>
        <Options
          label="카드에 넣을 문장"
          options={sentences}
          value={Math.min(pick, sentences.length - 1)}
          onChange={setPick}
        />
        <div className="md-vow">
          <span id={vowId}>
            오늘의 다짐도 넣기
            <small>
              {act ?? (progress.completed.includes(3) ? "고른 실천이 없어요" : "적용을 건너뛰어 넣을 다짐이 없어요")}
            </small>
          </span>
          <button
            type="button"
            className="md-switch"
            role="switch"
            aria-checked={Boolean(vow)}
            aria-labelledby={vowId}
            disabled={!act}
            onClick={() => setIsVowOn(!isVowOn)}
          />
        </div>
      </div>

      <div className="md-share">
        <HoondokButton variant="primary" onClick={openPhoto}>
          <ShareIcon size={24} aria-hidden="true" />
          보내기
        </HoondokButton>
        {photo && (
          <LineShare
            card={photo}
            copyText={meditationShareText(sentence, content.location_label, vow)}
            onCopied={keep.markShared}
            onClose={() => setPhoto(null)}
            onShared={() => {
              keep.markShared();
              setPhoto(null);
            }}
          />
        )}
      </div>

      {!userId && (
        <div className="md-keep">
          <p className="md-keep__line">{GUEST_KEEP_TEXT}</p>
          <div className="md-keep__acts">
            <button
              type="button"
              className="md-keep__btn"
              onClick={() => {
                // 마친 진행은 이미 탭 임시본에 있다 — 간직 표시를 남기고 로그인하러 간다. 돌아오면 계정으로 넘긴다(handoff.ts)
                markKeepIntent();
                router.push(onboardingHref("/meditate"));
              }}
            >
              간직하기
            </button>
          </div>
        </div>
      )}
      {userId && isRecorded && (keep.status === "kept" || keep.status === "off" || keep.status === "failed") && (
        <div className="md-keep">
          <p className="md-keep__line" role="status">
            {keep.status === "kept" && <CheckIcon size={18} aria-hidden="true" />}
            {keep.status === "kept"
              ? "내 카드에 남겼어요"
              : keep.status === "off"
                ? "내 카드에서 뺐어요. 밑줄과 훈독 기록은 남아요."
                : "카드를 남기지 못했어요. 다시 눌러 주세요"}
          </p>
          <div className="md-keep__acts">
            {keep.status === "kept" ? (
              <>
                <button type="button" className="md-keep__btn" disabled={keep.isBusy} onClick={keep.remove}>
                  내 카드에서 빼기
                </button>
                <button
                  type="button"
                  className="md-keep__btn"
                  disabled={keep.isBusy}
                  onClick={() => setIsCollectOpen(true)}
                >
                  모음에 담기
                </button>
              </>
            ) : (
              <button
                type="button"
                className="md-keep__btn"
                disabled={keep.isBusy}
                onClick={() => keep.keepAgain(sentence, Boolean(vow))}
              >
                다시 남기기
              </button>
            )}
          </div>
          {keep.isRemoveFailed && (
            <p className="hint hint--alert" role="alert">
              빼지 못했어요. 다시 눌러 주세요.
            </p>
          )}
        </div>
      )}
      {isCollectOpen && userId && keep.card && (
        <CollectionSheet
          target={{ kind: "meditation", id: keep.card.record_id }}
          userId={userId}
          currentIds={keep.collectionIds}
          onClose={() => setIsCollectOpen(false)}
        />
      )}

      <MeditateShare
        busy={shareBusy}
        contentId={content.id}
        source={{
          marked,
          find: progress.completed.includes(2) ? choiceText(progress, content, "find") : null,
          act,
        }}
        isRecorded={isRecorded}
      />

      <nav className="md-links" aria-label="더 보기">
        {userId && (
          <Link href={pastDayHref(content.open_date)}>
            <NotebookIcon size={24} aria-hidden="true" />
            오늘 기록 보기
            <CaretRightIcon size={20} aria-hidden="true" />
          </Link>
        )}
        <button type="button" onClick={onOpenWord}>
          <BookOpenIcon size={24} aria-hidden="true" />
          오늘 말씀 다시 보기
          <CaretRightIcon size={20} aria-hidden="true" />
        </button>
        <button type="button" onClick={onRestart}>
          <ArrowCounterClockwiseIcon size={24} aria-hidden="true" />
          처음부터 다시
          <CaretRightIcon size={20} aria-hidden="true" />
        </button>
        <Link href="/">
          <HouseIcon size={24} aria-hidden="true" />
          홈으로
          <CaretRightIcon size={20} aria-hidden="true" />
        </Link>
      </nav>
    </div>
  );
}
