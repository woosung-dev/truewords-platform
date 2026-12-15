"use client";

// 방향 C 정성 화면 — 정성 살펴보기(/jeongseong) · 정성 맺기(/jeongseong/close) · 나의 정원의 정성 묶음.
// 진행은 "N일 중 M일째" 글자로만. 받은 책갈피 수의 합계·읽은 날 수·남은 날은 쓰지 않는다.
// 맺기에서 고른 장과 지금 마음 한 줄은 계정에 남는다(API-HD-097). 한 줄은 본인만 보고 로그·오류 수집에 싣지 않는다.
import { AlertCircle, ChevronRight, Lock } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { HoondokButton } from "@/components/hoondok";
import { onboardingHref } from "@/features/identity/gate";
import { useCurrentUser } from "@/features/identity/use-current-user";
import type { CardReceiptItem } from "../../cards/api";
import { bookName } from "../../cards/components/book";
import { useShareFlow } from "../../cards/components/share-sheet";
import { useMyCards } from "../../cards/use-cards";
import { useAbandonJeongseong } from "../../use-jeongseong";
import { useKstDate } from "../../use-kst-date";
import { CLOSINGS_PATH, closingDetailHref, gardenClosingView } from "../closed";
import { CLOSING_NOTE_MAX_LENGTH, type ClosingWay, closingCandidates, keepDeviceClosing } from "../closings";
import { formatMonthDay } from "../format";
import { dayOfText, formatMonthDayWeekday, themeLabels } from "../theme-state";
import { useJeongseongClosings, useSaveJeongseongClosing } from "../use-closings";
import { useThemeJeongseong } from "../use-theme";
import { CLOSE_HREF, OVERVIEW_HREF, START_SHEET_HREF } from "./theme-home";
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

/** 받은 책갈피 한 줄 — 말씀 문장(원문 그대로)과 출처·받은 날. */
function ReceivedItem({ item }: { item: CardReceiptItem }) {
  return (
    <li className="jt-ritem">
      <span className="jt-ritem__mark" aria-hidden="true" />
      <div>
        <p className="jt-ritem__q">{item.card.text}</p>
        <p className="jt-ritem__s">
          {item.card.source_label} · {formatMonthDay(item.received_on)}에 받음
        </p>
      </div>
    </li>
  );
}

// ---------- 정성 살펴보기 ----------

export function JeongseongOverviewScreen() {
  const router = useRouter();
  const today = useKstDate();
  const { user, isLoading } = useCurrentUser();
  const { state, isError } = useThemeJeongseong();
  const mine = useMyCards("received", user?.id ?? null);
  const abandon = useAbandonJeongseong();
  const [isConfirming, setIsConfirming] = useState(false);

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
                : "마음을 정하고 7·21·40일을 고르면 그동안 책갈피가 정한 마음에 맞춰 와요."}
            </p>
            {!isError && (
              <p className="gd-cta">
                {state.kind === "none" && state.ended ? (
                  <Link className="btn btn-line btn--sm" href={CLOSE_HREF}>
                    지난 정성 맺기
                  </Link>
                ) : (
                  <Link className="btn btn-line btn--sm" href={START_SHEET_HREF}>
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
  const received = closingCandidates(
    mine.data?.items ?? [],
    { startedOn: period.started_on, endOn: period.progress.end_on },
    today,
  );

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
        {period.resolution && <ThemeVow text={period.resolution} />}
        <p className="jt-panel__meta">
          {formatMonthDayWeekday(period.started_on)}
          {isActive ? "에 시작했어요" : "부터 시작해요"} · {period.duration_days}일 정성
          {isClosed && " · 오늘 맺었어요"}
        </p>
        {isActive && state.isLastDay && !state.isClosed && (
          <Link className="btn btn-primary jt-panel__go" href={CLOSE_HREF}>
            오늘은 맺는 날이에요 · 정성 맺기
          </Link>
        )}
      </div>

      <div className="sect">
        <div className="sect__head">
          <h2 className="sect__title">이 정성으로 받은 책갈피</h2>
          <span className="sect__meta">받은 날 순</span>
        </div>
        <div className="card jt-list">
          {mine.isPending ? (
            <p className="jt-list__empty" aria-busy="true">
              불러오는 중이에요
            </p>
          ) : mine.isError ? (
            <p className="jt-list__empty">받은 책갈피를 불러오지 못했어요.</p>
          ) : received.length === 0 ? (
            <p className="jt-list__empty">홈에서 책갈피를 꺼내면 여기에 모여요.</p>
          ) : (
            <ul className="jt-rlist">
              {received.map((item) => (
                <ReceivedItem key={`${item.card.id}:${item.received_on}`} item={item} />
              ))}
            </ul>
          )}
        </div>
      </div>

      {!isClosed && (
        <div className="sect">
          <div className="card jt-rest">
            <p className="jt-rest__t">정성 쉬기</p>
            <p className="jt-rest__s">
              쉬어도 받은 책갈피는 나의 책갈피에 그대로 남아요. 책갈피는 다시 요즘 마음에 맞춰 와요.
            </p>
            {isConfirming ? (
              <>
                <p className="jt-rest__ask" role="status">
                  이 정성을 여기서 쉴까요?
                </p>
                <div className="jt-pair">
                  <HoondokButton
                    variant="line"
                    isLoading={abandon.isPending}
                    onClick={() => abandon.mutate(undefined, { onSuccess: () => router.push("/") })}
                  >
                    쉬기
                  </HoondokButton>
                  <HoondokButton variant="line" onClick={() => setIsConfirming(false)}>
                    그대로 두기
                  </HoondokButton>
                </div>
                {abandon.isError && (
                  <p className="hint hint--alert" role="alert">
                    <AlertCircle size={14} aria-hidden="true" />
                    저장하지 못했어요. 잠시 뒤 다시 시도해 주세요
                  </p>
                )}
              </>
            ) : (
              <HoondokButton variant="ghost" className="jt-rest__btn" onClick={() => setIsConfirming(true)}>
                정성 쉬기
              </HoondokButton>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

// ---------- 정성 맺기 ----------

type ClosingSource = {
  id: string;
  topic: string;
  resolution: string | null;
  durationDays: number;
  startedOn: string;
  endOn: string;
  /** 기간이 끝나기 전에 맺는다(돌아온 날 "여기서 마무리") — 맺으면서 서버 기간을 쉰다(DELETE) */
  isEarly: boolean;
};

export function JeongseongCloseScreen() {
  const router = useRouter();
  const today = useKstDate();
  const noteId = useId();
  const pickId = useId();
  const { user, isLoading } = useCurrentUser();
  const { state } = useThemeJeongseong();
  const mine = useMyCards("received", user?.id ?? null);
  const abandon = useAbandonJeongseong();
  const save = useSaveJeongseongClosing();
  const share = useShareFlow(user?.id ?? null);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [doneWay, setDoneWay] = useState<ClosingWay | null>(null);
  const [message, setMessage] = useState("");
  const [source, setSource] = useState<ClosingSource | null>(null);

  if (isLoading) return <ScreenSkeleton />;
  if (!user) return <LoginCard returnTo={CLOSE_HREF} />;

  // 맺은 뒤에는 서버 상태가 바뀌어도(쉬기) 이 화면은 맺은 결과를 그대로 보인다
  const live: ClosingSource | null =
    state?.kind === "active" && !state.isClosed
      ? {
          id: state.period.id,
          topic: state.period.topic,
          resolution: state.period.resolution,
          durationDays: state.period.duration_days,
          startedOn: state.period.started_on,
          endOn: state.period.progress.end_on,
          isEarly: !state.isLastDay,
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
          }
        : null;
  const target = source ?? live;

  if (doneWay)
    return (
      <section className="col jt-screen">
        <div className="card">
          <div className="empty">
            <h2 className="empty__title">정성을 맺었어요</h2>
            <p className="empty__body">나의 정원에 한 줄로 남았어요.</p>
            <p className="gd-cta">
              <Link className="btn btn-line btn--sm" href="/garden">
                나의 정원으로
              </Link>
            </p>
          </div>
        </div>
        {share.view}
      </section>
    );
  if (state === null) return <ScreenSkeleton />;
  if (!target)
    return (
      <section className="col jt-screen">
        <div className="card">
          <div className="empty">
            <h2 className="empty__title">맺을 정성이 없어요</h2>
            <p className="empty__body">정성을 시작하면 마지막 날 여기서 맺어요.</p>
            <p className="gd-cta">
              <Link className="btn btn-line btn--sm" href="/">
                홈으로
              </Link>
            </p>
          </div>
        </div>
      </section>
    );

  const candidates = closingCandidates(
    mine.data?.items ?? [],
    { startedOn: target.startedOn, endOn: target.endOn },
    today,
  );
  const picked = candidates.find((item) => item.card.id === pickedId) ?? null;

  const isSaving = abandon.isPending || save.isPending;

  // 순서: (일찍 맺기면) 쉬기 → 저장. 쉬기는 404 도 성공이라 저장만 실패해 다시 눌러도 안전하다.
  // 저장 전에 대상을 붙잡아 둔다 — 쉬기 뒤 서버 상태가 바뀌어도 고른 장·적은 한 줄이 그대로 남아 다시 누를 수 있게.
  async function finish(way: ClosingWay) {
    if (!target) return;
    setMessage("");
    let isAbandoned = false;
    try {
      if (target.isEarly) {
        await abandon.mutateAsync();
        isAbandoned = true;
      }
      setSource(target);
      // [가정] 맺은 날(closed_on)은 보내지 않는다 — 서버가 오늘(훈독 날)로 채운다
      await save.mutateAsync({
        periodId: target.id,
        body: { note, card_id: picked?.card.id ?? null, way },
      });
    } catch {
      // 쉬기는 됐는데 저장만 실패 — 이 화면을 떠나도 잃지 않게 기기에 남겨 다음에 목록을 읽을 때 올린다
      if (isAbandoned)
        keepDeviceClosing({
          periodId: target.id,
          topic: target.topic,
          durationDays: target.durationDays,
          startedOn: target.startedOn,
          closedOn: today,
          cardId: picked?.card.id ?? null,
          note,
          way,
        });
      setMessage("저장하지 못했어요. 잠시 뒤 다시 시도해 주세요");
      return;
    }
    if (way === "share" && picked) {
      setDoneWay("share");
      share.open(picked.card);
    } else {
      router.push("/garden");
    }
  }

  return (
    <section className="col jt-screen">
      <h2 className="jt-lede">{target.isEarly ? "여기서 정성을 맺어요" : `${target.durationDays}일 정성을 맺어요`}</h2>
      <p className="jt-sub">받은 책갈피 중 한 장을 골라 남겨요.</p>

      <div className="sect">
        <div className="sect__head">
          <h3 className="sect__title">처음 정한 마음</h3>
        </div>
        <ThemeLabels labels={themeLabels(target.topic)} />
        {target.resolution && <ThemeVow text={target.resolution} />}
      </div>

      <div className="sect">
        <div className="sect__head">
          <h3 className="sect__title" id={pickId}>
            이 정성으로 받은 책갈피
          </h3>
          <span className="sect__meta">한 장 고르기</span>
        </div>
        {mine.isPending ? (
          <p className="jt-list__empty" aria-busy="true">
            불러오는 중이에요
          </p>
        ) : candidates.length === 0 ? (
          <p className="jt-list__empty">이 기간에 받은 책갈피가 없어요. 한 줄만 남겨도 돼요.</p>
        ) : (
          <div className="jt-slips" role="radiogroup" aria-labelledby={pickId}>
            {candidates.map((item) => (
              // biome-ignore lint/a11y/useSemanticElements: 버튼 모양 선택지에 radio 역할만 준다. input[type=radio] 로 바꾸면 선택지 컴포넌트를 새로 짜야 한다
              <button
                key={item.card.id}
                type="button"
                role="radio"
                aria-checked={item.card.id === pickedId}
                className="jt-slip"
                onClick={() => setPickedId(item.card.id)}
              >
                <span className="jt-slip__q">{item.card.text}</span>
                <span className="jt-slip__d">
                  {bookName(item.card)} · {formatMonthDay(item.received_on)}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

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

      {message && (
        <p className="hint hint--alert" role="alert">
          <AlertCircle size={14} aria-hidden="true" />
          {message}
        </p>
      )}
      <div className="jt-pair jt-pair--finish">
        <HoondokButton
          variant="line"
          disabled={!picked || isSaving}
          onClick={() => void finish("share")}
          aria-describedby={picked ? undefined : `${pickId}-need`}
        >
          한 사람에게 건네기
        </HoondokButton>
        <HoondokButton variant="line" isLoading={isSaving} onClick={() => void finish("keep")}>
          나에게 보관
        </HoondokButton>
      </div>
      <p className="jt-finish-hint" id={`${pickId}-need`}>
        {picked
          ? "어느 쪽이든 나의 정원에 한 줄로 남아요."
          : "건네려면 위에서 한 장을 골라요. 보관은 고르지 않아도 돼요."}
      </p>
    </section>
  );
}

// ---------- 나의 정원 ----------

/**
 * 나의 정원의 "정성" 묶음 (예전 정성 진행 카드 자리). 막대·남은 날·합계 없이 글자로만.
 * 지금 하는 정성 한 줄 + 끝났는데 아직 맺지 않은 정성 + 최근에 맺은 정성 한 줄. 맺은 것이 둘 이상이면 머리에 목록 링크.
 */
export function ThemeGardenSections() {
  const { user } = useCurrentUser();
  const { state } = useThemeJeongseong();
  const closings = useJeongseongClosings(user);
  if (!state) return null;

  const ended = state.kind === "none" ? state.ended : null;
  const { recent, listCount } = gardenClosingView(closings.data ?? []);
  return (
    <div className="sect">
      <div className="sect__head">
        <h2 className="sect__title">정성</h2>
        {listCount !== null && (
          <Link className="sect__meta jt-head-link" href={CLOSINGS_PATH}>
            마친 정성 {listCount}개
          </Link>
        )}
      </div>
      <div className="card jt-list">
        {state.kind === "none" ? (
          <div className="jt-row">
            <div className="jt-row__bd">
              <p className="jt-row__t">지금 하는 정성이 없어요</p>
              <p className="jt-row__s">마음을 정하고 7·21·40일 · 그동안 책갈피가 정한 마음에 맞춰 와요</p>
            </div>
            <Link className="btn btn-line btn--sm" href={START_SHEET_HREF} aria-label="정성 시작하기">
              시작
            </Link>
          </div>
        ) : state.kind === "active" && state.isClosed ? (
          <div className="jt-row">
            <div className="jt-row__bd">
              <p className="jt-row__t">오늘 정성을 맺었어요</p>
              <p className="jt-row__s">새 정성은 내일부터 시작할 수 있어요</p>
            </div>
          </div>
        ) : (
          <Link className="jt-row jt-row--link" href={OVERVIEW_HREF}>
            <span className="jt-row__bd">
              <span className="jt-row__t">{state.kind === "active" ? "지금 하는 정성" : "곧 시작할 정성"}</span>
              <span className="jt-row__s">
                {themeLabels(state.period.topic).join(" · ")} ·{" "}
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
                {ended.duration_days}일 정성 · {formatMonthDay(ended.end_on)}에 마쳤어요 · 맺기
              </span>
            </span>
            <ChevronRight size={20} aria-hidden="true" />
          </Link>
        )}
        {recent && (
          <Link className="jt-row jt-row--link" href={closingDetailHref(recent.period_id)}>
            <span className="jt-row__bd">
              <span className="jt-row__t">최근에 마친 정성</span>
              <span className="jt-row__s">
                {recent.duration_days}일 정성 · {formatMonthDay(recent.closed_on)}에 맺었어요
              </span>
              {recent.note && <span className="jt-row__s jt-row__note">“{recent.note}”</span>}
            </span>
            <ChevronRight size={20} aria-hidden="true" />
          </Link>
        )}
      </div>
    </div>
  );
}
