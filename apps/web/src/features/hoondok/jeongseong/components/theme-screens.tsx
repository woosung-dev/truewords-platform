"use client";

// 정성 화면 — 정성 살펴보기(/jeongseong) · 정성 마치기(/jeongseong/close) · 나의 정원의 정성 묶음.
// 진행은 "N일 중 M일째" 글자로만. 받은 책갈피 수의 합계·읽은 날 수·남은 날은 쓰지 않는다.
// 기간에 모은 말씀은 마치기의 선택기와 같은 기준으로 보여 준다.
// 마치며 적은 한 줄은 계정에 남는다(API-HD-097). 한 줄은 본인만 보고 로그·오류 수집에 싣지 않는다.
// 마친 직후에는 감사 인사(DEC-PWA-042)와 함께 이번 주 말씀 카드를 보내는 카드를 둔다.
// 마지막 날 마치기는 오늘 훈독을 마친 뒤에만 연다 — 화면에서만 막는 규칙이고 API 는 막지 않는다(시안 13).
import { FlameIcon } from "@phosphor-icons/react/dist/ssr/Flame";
import { AlertCircle, Bookmark, Check, ChevronRight, Heart, Lock, Pencil } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { HoondokButton, useLeaveGuard } from "@/components/hoondok";
import { ShareToast } from "@/features/hoondok/cards/components/share-sheet";
import { useGreetingShare } from "@/features/hoondok/cards/greeting-share";
import { defaultBackground, photoSrc } from "@/features/hoondok/cards/look";
import { homeHoondokState } from "@/features/hoondok/meditate/components/home-hoondok";
import { useAiDailyToday } from "@/features/hoondok/meditate/use-ai-daily";
import { progressOf, useMeditateRecordQuery } from "@/features/hoondok/meditate/use-meditate-record";
import { onboardingHref } from "@/features/identity/gate";
import type { HoondokUser } from "@/features/identity/types";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { PeriodPicker, usePeriodChoices } from "../../cards/components/period-picker";
import { useAbandonJeongseong } from "../../use-jeongseong";
import { useKstDate } from "../../use-kst-date";
import { CLOSINGS_PATH, gardenClosingView } from "../closed";
import { CLOSING_NOTE_MAX_LENGTH, keepDeviceClosing } from "../closings";
import { dayOfText, formatMonthDay, formatMonthDayWeekday, themeLabels } from "../theme-state";
import { useJeongseongClosings, useSaveJeongseongClosing } from "../use-closings";
import { useThemeHomeCard, useThemeJeongseong } from "../use-theme";
import { ClosingRow } from "./closed-screens";
import { CLOSE_HREF, OFFICIAL_CLOSE_HREF, OVERVIEW_HREF, START_SHEET_FROM_SCREEN_HREF } from "./theme-home";
import { ThemeLabels, ThemeVow } from "./theme-parts";

function ScreenSkeleton() {
  return (
    <section className="col jt-screen" aria-busy="true">
      <div className="card jt-skel" />
    </section>
  );
}

function LoginCard({ returnTo }: { returnTo: string }) {
  return (
    <section className="col jt-screen">
      <div className="card">
        <div className="empty">
          <h2 className="empty__title">로그인하면 정성을 볼 수 있어요</h2>
          <p className="empty__body">정성은 기간을 기억해야 해서 계정에 남아요.</p>
          <p className="gd-cta">
            <Link className="btn btn-primary" href={onboardingHref(returnTo)}>
              시작하기
            </Link>
          </p>
        </div>
      </div>
    </section>
  );
}

// ---------- 정성 살펴보기 ----------

function PeriodWords({ start, end, userId }: { start: string; end: string; userId: string }) {
  const today = useKstDate();
  const [expanded, setExpanded] = useState(false);
  const source = usePeriodChoices({ start, end: today && today < end ? today : end }, userId, true);
  const cards = expanded ? source.cards : source.cards.slice(0, 2);
  return (
    <section className="sect">
      <div className="jt-panel__head">
        <h2 className="jt-panel__t">정성 동안 모은 말씀</h2>
        <span className="jt-words-meta">최근 순</span>
      </div>
      <div className="card jt-words">
        {source.error ? (
          <p role="status">
            말씀을 불러오지 못했어요.{" "}
            <button type="button" className="btn btn-line btn--sm" onClick={source.retry}>
              다시 시도
            </button>
          </p>
        ) : source.pending ? (
          <p role="status">말씀을 불러오고 있어요.</p>
        ) : cards.length === 0 ? (
          <p>주간 말씀과 훈독에서 새긴 한 줄이 여기에 모여요.</p>
        ) : (
          <>
            {cards.map((card) => (
              <article key={card.id}>
                <Bookmark size={16} fill="currentColor" aria-hidden="true" />
                <div>
                  {card.text}
                  <div className="jt-words-meta">
                    {formatMonthDay(card.date)} · {card.kind === "week" ? "주간 말씀" : "훈독에서 새긴 줄"} ·{" "}
                    {card.source_label || card.work_title}
                  </div>
                </div>
              </article>
            ))}
            {source.cards.length > 2 && (
              <button
                className="btn btn-ghost"
                type="button"
                aria-expanded={expanded}
                onClick={() => setExpanded(!expanded)}
              >
                {expanded ? "접기" : "말씀 더 보기"}
              </button>
            )}
          </>
        )}
      </div>
    </section>
  );
}

export function JeongseongOverviewScreen() {
  const router = useRouter();
  const { user, isLoading } = useCurrentUser();
  const { state, isError } = useThemeJeongseong();
  const abandon = useAbandonJeongseong();
  const [isConfirming, setIsConfirming] = useState(false);
  const confirmRef = useRef<HTMLDivElement>(null);

  // 화면 맨 아래에서 열리는 확인 카드가 아래 탭에 가리지 않게 올린다
  useEffect(() => {
    if (isConfirming) confirmRef.current?.scrollIntoView({ block: "center" });
  }, [isConfirming]);

  if (isLoading) return <ScreenSkeleton />;
  if (!user) return <LoginCard returnTo={OVERVIEW_HREF} />;
  if (state === null) return <ScreenSkeleton />;
  if (isError || state.kind === "none")
    return (
      <section className="col jt-screen">
        <div className="card">
          <div className="empty">
            <h2 className="empty__title">{isError ? "정성을 불러오지 못했어요" : "지금 하는 정성이 없어요"}</h2>
            <p className="empty__body">
              {isError
                ? "잠시 뒤 다시 시도해 주세요."
                : "마음을 정하고 기간을 고르면 정성 동안 이번 주 말씀 카드가 이 마음에 맞춰 와요."}
            </p>
            {!isError && (
              <p className="gd-cta">
                {state.kind === "none" && state.ended ? (
                  <Link className="btn btn-line btn--sm" href={CLOSE_HREF}>
                    지난 정성 마치기
                  </Link>
                ) : (
                  <Link className="btn btn-line btn--sm" href={START_SHEET_FROM_SCREEN_HREF}>
                    정성 시작하기
                  </Link>
                )}
              </p>
            )}
          </div>
        </div>
      </section>
    );

  const period = state.period;
  const isActive = state.kind === "active";
  const isClosed = state.kind === "active" && state.isClosed;

  return (
    <section className="col jt-screen">
      <div className="card jt-panel">
        <div className="jt-panel__head">
          <h2 className="jt-panel__t">무엇을 위한 정성</h2>
          <span className="badge badge--accent">
            {isActive ? dayOfText(period.duration_days, state.day) : "시작 전"}
          </span>
        </div>
        <ThemeLabels labels={themeLabels(period.topic)} />
        {period.resolution && <ThemeVow text={period.resolution} overview />}
        <p className="jt-panel__meta">
          {formatMonthDayWeekday(period.started_on)}
          {isActive ? "에 시작했어요" : "부터 시작해요"} · {period.duration_days}일 정성
          {isClosed && " · 오늘 마쳤어요"}
        </p>
        {isActive && state.isLastDay && !state.isClosed && (
          <Link className="btn btn-primary jt-panel__go" href={CLOSE_HREF}>
            오늘은 마치는 날이에요 · 정성 마치기
          </Link>
        )}
      </div>

      {isActive && (
        <PeriodWords key={period.id} start={period.started_on} end={period.progress.end_on} userId={user.id} />
      )}
      {!isClosed && (
        <div className="jt-rest">
          {isConfirming ? (
            <div className="card jt-rest__confirm" ref={confirmRef}>
              <p className="jt-rest__ask" role="status">
                이 정성을 여기서 그만할까요?
              </p>
              <p className="jt-rest__s">그만하면 말씀 카드는 다시 요즘 마음에 맞춰 와요.</p>
              <div className="jt-pair">
                <HoondokButton
                  variant="line"
                  isLoading={abandon.isPending}
                  onClick={() => abandon.mutate(undefined, { onSuccess: () => router.push("/") })}
                >
                  그만하기
                </HoondokButton>
                <HoondokButton variant="line" disabled={abandon.isPending} onClick={() => setIsConfirming(false)}>
                  그대로 두기
                </HoondokButton>
              </div>
              {abandon.isError && (
                <p className="hint hint--alert" role="alert">
                  <AlertCircle size={14} aria-hidden="true" />
                  저장하지 못했어요. 잠시 뒤 다시 시도해 주세요
                </p>
              )}
            </div>
          ) : (
            <button
              type="button"
              className="jt-rest__btn"
              onClick={() => {
                abandon.reset();
                setIsConfirming(true);
              }}
            >
              정성 그만하기
            </button>
          )}
        </div>
      )}
    </section>
  );
}

// ---------- 정성 마치기 ----------

type ClosingSource = {
  id: string;
  topic: string;
  resolution: string | null;
  durationDays: number;
  startedOn: string;
  joinedOn?: string;
  endOn: string;
  /** 기간이 끝나기 전에 마친다(돌아온 날 "여기서 마치기") — 마치면서 서버 기간을 그만한다(DELETE) */
  isEarly: boolean;
  /** 오늘이 마지막 날 — 이때만 오늘 훈독을 먼저 마쳐야 마칠 수 있다 */
  isLastDay: boolean;
  /** 공식 정성 참여 행 — topic 은 공식 정성 이름, 처음 정한 마음·한 줄 칸이 없다(시안 13) */
  isOfficial: boolean;
};

const MEDITATE_HREF = "/meditate";

/** 카드 제목 — 공식 정성은 이름, 내 정성은 주제를 " · " 로 잇는다 */
function closingTitle(target: ClosingSource): string {
  return target.isOfficial ? target.topic : themeLabels(target.topic).join(" · ") || "정성";
}

/**
 * 오늘 훈독을 마쳤는지(홈 훈독 카드와 같은 기준). 화면에서만 쓰는 문이라 모르면 막지 않는다 —
 * 오늘 편성이 없거나 오늘 편성·기록을 읽지 못하면 "open". 읽는 동안은 "loading".
 */
function useTodayHoondok(user: HoondokUser | null): "done" | "todo" | "open" | "error" | "loading" {
  const today = useAiDailyToday();
  const record = useMeditateRecordQuery(user);
  if (today.isError) return "error";
  if (today.isPending) return "loading";
  if (!today.data) return "open";
  if (record.isError) return "error";
  if (record.isPending) return "loading";
  return homeHoondokState(progressOf(record.data.record, today.data.id)) === "done" ? "done" : "todo";
}

/** 마친 직후(시안 13 ②). 다 채웠으면 "N일 정성을 다 채웠어요", 일찍 마쳤으면 "정성을 여기서 마쳤어요" */
function ClosedNow({ target, today, userId }: { target: ClosingSource; today: string; userId: string }) {
  // 보낼 장은 홈·/bookmark 와 같은 이번 주 말씀 카드. 모르거나 없으면 감사 카드만 뺀다
  const { card } = useThemeHomeCard(null);
  const greeting = useGreetingShare(userId);
  return (
    <section className="col jt-screen jt-finished">
      <div className="jt-done">
        <h2 className="jt-done__t">
          {target.isEarly ? "정성을 여기서 마쳤어요" : `${target.durationDays}일 정성을 다 채웠어요`}
        </h2>
        <p className="jt-done__s">
          {closingTitle(target)}
          <br />
          {formatMonthDay(target.startedOn)} ~ {formatMonthDay(target.isEarly ? today : target.endOn)}
        </p>
        <Link className="jt-kept" href={CLOSINGS_PATH}>
          <Check size={14} aria-hidden="true" />
          나의 정원 › 정성에 남겨 두었어요
        </Link>
      </div>
      <article className="card jt-thanks">
        <p className="jt-thanks__k">함께 기도해 준 분이 떠오르나요?</p>
        <p className="jt-thanks__s">정성 동안 모은 말씀 한 장에 감사 인사를 담아 보내세요.</p>
        {card && (
          <div className="jt-thanks__row">
            <i
              className="jt-thanks__img"
              aria-hidden="true"
              style={{ backgroundImage: `url(${photoSrc(defaultBackground(card.id))})` }}
            />
            <span>
              <small>이번 주 말씀 카드</small>
              <b>{card.text}</b>
            </span>
          </div>
        )}
        <PeriodPicker
          period={{ start: target.joinedOn ?? target.startedOn, end: target.isEarly ? today : target.endOn }}
          userId={userId}
          send={greeting.send}
        />
      </article>
      {greeting.sheet}
      <ShareToast message={greeting.toast} />
      <Link className="btn btn-ghost jt-close__go" href="/">
        홈으로
      </Link>
    </section>
  );
}

/** official 이면 마지막 날의 공식 정성만 마친다 — 내 정성으로 돌아가지 않고, 그만하기(DELETE)도 부르지 않는다 */
export function JeongseongCloseScreen({ official = false }: { official?: boolean }) {
  const today = useKstDate();
  const noteId = useId();
  const { user, isLoading } = useCurrentUser();
  const { state, officialToClose } = useThemeJeongseong();
  const abandon = useAbandonJeongseong();
  const save = useSaveJeongseongClosing();
  const [note, setNote] = useState("");
  const [isDone, setIsDone] = useState(false);
  const [message, setMessage] = useState("");
  const [source, setSource] = useState<ClosingSource | null>(null);
  const hoondok = useTodayHoondok(user);
  const guard = useLeaveGuard({
    isDirty: !isDone && note.trim() !== "",
    title: "쓰던 한 줄을 지우고 나갈까요?",
    body: "아직 저장하지 않은 한 줄이 사라져요. 되돌릴 수 없어요.",
  });

  if (isLoading)
    return (
      <>
        <ScreenSkeleton />
        {guard.confirm}
      </>
    );
  if (!user)
    return (
      <>
        <LoginCard returnTo={official ? OFFICIAL_CLOSE_HREF : CLOSE_HREF} />
        {guard.confirm}
      </>
    );

  // 마친 뒤에는 서버 상태가 바뀌어도(그만하기) 이 화면은 마친 결과를 그대로 보인다
  const live: ClosingSource | null = official
    ? officialToClose
      ? {
          id: officialToClose.id,
          topic: officialToClose.name,
          resolution: null,
          durationDays: officialToClose.duration_days,
          startedOn: officialToClose.started_on,
          joinedOn: officialToClose.joined_on,
          endOn: officialToClose.progress.end_on,
          isEarly: false,
          isLastDay: true,
          isOfficial: true,
        }
      : null
    : state?.kind === "active" && !state.isClosed
      ? {
          id: state.period.id,
          topic: state.period.topic,
          resolution: state.period.resolution,
          durationDays: state.period.duration_days,
          startedOn: state.period.started_on,
          endOn: state.period.progress.end_on,
          isEarly: !state.isLastDay,
          isLastDay: state.isLastDay,
          isOfficial: false,
        }
      : state?.kind === "none" && state.ended
        ? {
            id: state.ended.id,
            topic: state.ended.topic,
            resolution: state.ended.resolution,
            durationDays: state.ended.duration_days,
            startedOn: state.ended.started_on,
            endOn: state.ended.end_on,
            isEarly: false,
            isLastDay: false,
            isOfficial: false,
          }
        : null;
  const target = source ?? live;

  if (isDone && source) return <ClosedNow target={source} today={today} userId={user.id} />;
  if (state === null)
    return (
      <>
        <ScreenSkeleton />
        {guard.confirm}
      </>
    );
  if (!target)
    return (
      <section className="col jt-screen">
        <div className="card">
          <div className="empty">
            <h2 className="empty__title">마칠 정성이 없어요</h2>
            <p className="empty__body">정성을 시작하면 마지막 날 여기서 마쳐요.</p>
            <p className="gd-cta">
              <Link className="btn btn-line btn--sm" href="/">
                홈으로
              </Link>
            </p>
          </div>
        </div>
        {guard.confirm}
      </section>
    );

  const isSaving = abandon.isPending || save.isPending;
  // 마지막 날에만 오늘 훈독을 먼저 마치게 한다. 일찍 마치기·이미 끝난 정성은 막지 않는다 [가정]
  const gate = target.isLastDay ? hoondok : "open";

  // 순서: (일찍 마치기면) 그만하기 → 저장. 그만하기는 404 도 성공이라 저장만 실패해 다시 눌러도 안전하다.
  // 저장 전에 대상을 붙잡아 둔다 — 그만한 뒤 서버 상태가 바뀌어도 적은 한 줄이 그대로 남아 다시 누를 수 있게.
  // 새 화면은 책갈피를 고르지 않는다(D13) — card_id 는 보내지 않고 way 는 keep 이다.
  async function finish() {
    if (!target) return;
    setMessage("");
    let isAbandoned = false;
    try {
      if (target.isEarly) {
        await abandon.mutateAsync();
        isAbandoned = true;
      }
      setSource(target);
      // [가정] 마친 날(closed_on)은 보내지 않는다 — 서버가 오늘(훈독 날)로 채운다
      await save.mutateAsync({ periodId: target.id, body: { note, way: "keep" } });
    } catch {
      // 그만하기는 됐는데 저장만 실패 — 이 화면을 떠나도 잃지 않게 기기에 남겨 다음에 목록을 읽을 때 올린다
      if (isAbandoned)
        keepDeviceClosing({
          periodId: target.id,
          topic: target.topic,
          durationDays: target.durationDays,
          startedOn: target.startedOn,
          closedOn: today,
          cardId: null,
          note,
          way: "keep",
        });
      setMessage("저장하지 못했어요. 잠시 뒤 다시 시도해 주세요");
      return;
    }
    setIsDone(true);
  }

  return (
    <section className="col jt-screen">
      <article className="card jt-close">
        <div className="jt-shot" style={{ backgroundImage: `url(${photoSrc("lake")})` }}>
          <h2 className="jt-shot__k">
            {target.isEarly ? "여기서 정성을 마쳐요" : target.isLastDay ? "오늘이 마지막 날" : "지난 정성을 마쳐요"}
          </h2>
        </div>
        <div className="jt-close__in">
          <p className="jt-kind">
            <FlameIcon size={18} weight="fill" aria-hidden="true" />
            {target.isOfficial ? "협회 정성" : "내 정성"} · {target.durationDays}일
          </p>
          <h3 className="jt-close__t">{closingTitle(target)}</h3>
          <p className="jt-close__meta">
            {formatMonthDay(target.startedOn)} ~ {formatMonthDay(target.endOn)}
          </p>
          {!target.isOfficial && target.resolution && (
            <figure className="jt-mine">
              <figcaption>
                <Pencil size={14} aria-hidden="true" />
                나의 한 줄
              </figcaption>
              <blockquote className="jt-mine__q">{target.resolution}</blockquote>
            </figure>
          )}
          {hoondok === "done" && (
            <p className="jt-today">
              <Check size={16} aria-hidden="true" />
              오늘 훈독까지 함께했어요
            </p>
          )}
        </div>
      </article>

      {!target.isOfficial && (
        <div className="sect field js-field">
          <label className="field__label" htmlFor={noteId}>
            지금 마음 한 줄 <span className="js-optional">(선택)</span>
          </label>
          <textarea
            id={noteId}
            className="js-vow-input"
            rows={2}
            maxLength={CLOSING_NOTE_MAX_LENGTH}
            placeholder="예: 조급하던 마음이 조금 풀렸어요"
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
          <div className="js-vow-foot">
            <span className="field__help js-vow-help">
              <Lock size={14} aria-hidden="true" />내 계정에 남아요
            </span>
            <span className="js-vow-count">
              {note.length}/{CLOSING_NOTE_MAX_LENGTH}
            </span>
          </div>
        </div>
      )}

      {message && (
        <p className="hint hint--alert" role="alert">
          <AlertCircle size={14} aria-hidden="true" />
          {message}
        </p>
      )}
      {gate === "error" ? (
        <p className="hint hint--alert" role="alert">
          오늘 훈독 상태를 확인하지 못했어요. 잠시 뒤 다시 시도해 주세요.
        </p>
      ) : gate === "todo" ? (
        <div className="jt-close__cta">
          <p className="jt-close__sub">오늘 훈독을 마치면 정성을 마칠 수 있어요</p>
          <Link className="btn btn-primary jt-close__go" href={MEDITATE_HREF}>
            오늘 훈독 하기
          </Link>
        </div>
      ) : gate === "loading" ? null : (
        <div className="jt-close__cta">
          <HoondokButton variant="primary" className="jt-close__go" isLoading={isSaving} onClick={() => void finish()}>
            정성 마치기
          </HoondokButton>
          <p className="jt-close__sub">마치면 나의 정원에 이 정성이 남아요</p>
        </div>
      )}
      {guard.confirm}
    </section>
  );
}

// ---------- 나의 정원 ----------

/**
 * 나의 정원의 "정성" 묶음 (예전 정성 진행 카드 자리). 막대·남은 날·합계 없이 글자로만.
 * 지금 하는 정성 한 줄 + 끝났는데 아직 마치지 않은 정성. 그 아래 "마친 정성" 묶음에 마친 정성을 모두 한 줄씩(시안 s10).
 * 마친 것이 둘 이상이면 "마친 정성" 머리에 해마다 묶은 목록 링크를 그대로 둔다.
 */
export function ThemeGardenSections() {
  const { user } = useCurrentUser();
  const { state } = useThemeJeongseong();
  const closings = useJeongseongClosings(user);
  if (!state) return null;

  const ended = state.kind === "none" ? state.ended : null;
  const items = closings.data ?? [];
  const { listCount } = gardenClosingView(items);
  return (
    <>
      <div className="sect">
        <div className="sect__head">
          <h2 className="sect__title">정성</h2>
        </div>
        <div className="card jt-list">
          {state.kind === "none" ? (
            <div className="jt-row">
              <div className="jt-row__bd">
                <p className="jt-row__t">지금 하는 정성이 없어요</p>
                <p className="jt-row__s">정성 동안 이번 주 말씀 카드가 이 마음에 맞춰 와요</p>
              </div>
              <Link className="btn btn-line btn--sm" href={START_SHEET_FROM_SCREEN_HREF} aria-label="정성 시작하기">
                시작
              </Link>
            </div>
          ) : state.kind === "active" && state.isClosed ? (
            <div className="jt-row">
              <div className="jt-row__bd">
                <p className="jt-row__t">오늘 정성을 마쳤어요</p>
                <p className="jt-row__s">새 정성은 내일부터 시작할 수 있어요</p>
              </div>
            </div>
          ) : (
            <Link className="jt-row jt-row--link" href={OVERVIEW_HREF}>
              <Heart className="gd-heart" size={21} strokeWidth={1.5} aria-hidden="true" />
              <span className="jt-row__bd">
                <span className="jt-row__t">
                  <span className="sr-only">{state.kind === "active" ? "지금 하는 정성" : "곧 시작할 정성"} · </span>
                  {themeLabels(state.period.topic).join(" · ")}
                  <span className="sr-only"> · </span>
                </span>
                <span className="jt-row__s">
                  {state.kind === "active"
                    ? `${dayOfText(state.period.duration_days, state.day)} · ${formatMonthDayWeekday(state.period.started_on)}에 시작`
                    : `${formatMonthDayWeekday(state.period.started_on)}부터 시작해요`}
                </span>
              </span>
              <ChevronRight size={20} aria-hidden="true" />
            </Link>
          )}
          {ended && (
            <Link className="jt-row jt-row--link" href={CLOSE_HREF}>
              <span className="jt-row__bd">
                <span className="jt-row__t">{themeLabels(ended.topic).join(" · ")}</span>
                <span className="jt-row__s">
                  {ended.duration_days}일 정성 · {formatMonthDay(ended.end_on)}에 끝났어요 · 마치기
                </span>
              </span>
              <ChevronRight size={20} aria-hidden="true" />
            </Link>
          )}
        </div>
      </div>
      {items.length > 0 && (
        <div className="sect">
          <div className="sect__head">
            <h2 className="sect__title">마친 정성</h2>
            {listCount !== null && (
              <Link className="sect__meta jt-head-link" href={CLOSINGS_PATH}>
                해마다 보기
              </Link>
            )}
          </div>
          <ul className="card jt-list jt-closed">
            {items.map((item) => (
              <ClosingRow key={item.period_id} item={item} />
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
