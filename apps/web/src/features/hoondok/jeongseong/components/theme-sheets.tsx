"use client";

// 방향 C 홈 시트 둘. URL(`?sheet=jeongseong`)이 정성 시작 시트의 열림 상태라 뒤로가기로 닫히고 링크로 다시 열린다.
// 다른 화면에서 열었으면(`&back=1`) 닫을 때 그 화면으로 돌아가고, 정성을 시작하면 홈에 남는다.
// 돌아온 날 시트는 URL 없이 홈이 한 번만 연다.
// - 정성 시작(시안 11): 2단계(주제 → 한 줄·언제부터·기간). 정성 전용 주제를 먼저 내고 관심 주제는 "더 보기"로 편다.
//   주제는 선택지 라벨을 이어 기존 topic 칸에, 한 줄은 기존 각오 칸에 넣는다. 시작일은 오늘 ~ 30일, 기간은 7·21·40 또는 직접 1~365일.
// - 돌아온 날: 이어 가기 / 오늘부터 다시 / 여기서 마치기 — 같은 크기 버튼, 쉰 날 수는 말하지 않는다.
// 요즘 마음은 홈에서 고르지 않고 설정에만 둔다(DEC-PWA-035 D11).
import { useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@truewords/api-client-ts";
import { AlertCircle, CalendarDays, ChevronDown, Pencil } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { HoondokButton, useLeaveGuard } from "@/components/hoondok";
import { onboardingHref } from "@/features/identity/gate";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { useMyCards } from "../../cards/use-cards";
import { type JeongseongPeriodResponse, jeongseongAPI } from "../../jeongseong-api";
import { goBackInApp } from "../../nav-history";
import { MoreButton } from "../../personal/components/more-button";
import { JEONGSEONG_KEY, SUMMARY_KEY } from "../../query-keys";
import { addDaysIso } from "../../today";
import { createErrorMessage, UNAUTHORIZED, useCreateJeongseong } from "../../use-jeongseong";
import { useKstDate } from "../../use-kst-date";
import { readLastSeen, shouldOfferReturnDay, writeLastSeen } from "../return-day";
import {
  MAX_THEMES,
  THEME_FOR_WHOM_OPTIONS,
  THEME_INTEREST_OPTIONS,
  THEME_VIRTUE_OPTIONS,
  type ThemeOption,
  themeOption,
  themeTopic,
  toggleTheme,
} from "../theme";
import {
  DEFAULT_DURATION,
  DURATION_OPTIONS,
  dayOfText,
  formatMonthDay,
  formatMonthDayWeekday,
  JEONGSEONG_MAX_DAYS,
  JEONGSEONG_MIN_DAYS,
  nextSundayIso,
  RESOLUTION_MAX_LENGTH,
  startRange,
} from "../theme-state";
import { useThemeJeongseong } from "../use-theme";
import { CLOSE_HREF } from "./theme-home";
import { ThemeChip, ThemeLabels, ThemeSheet, ThemeVow } from "./theme-parts";

const HOME = "/";
const LIMIT_TEXT = "두 개까지 고를 수 있어요. 하나를 먼저 풀어 주세요.";

// 바뀌지 않는 브라우저 기능 — 구독할 변화가 없다
const subscribeNever = () => () => {};
const hasShowPicker = () => "showPicker" in HTMLInputElement.prototype;

// ---------- 정성 시작 (2단계) ----------

type StartWhen = "today" | "sunday" | "pick";

/** 직접 정한 기간 글자 → 1~365 정수, 아니면 null */
function customDays(text: string): number | null {
  if (!/^\d{1,3}$/.test(text.trim())) return null;
  const days = Number(text.trim());
  return days >= JEONGSEONG_MIN_DAYS && days <= JEONGSEONG_MAX_DAYS ? days : null;
}

/** 버튼 문구가 시작일을 따른다: "오늘부터 시작" · "12월 20일 주일부터 시작" · "12월 24일부터 시작" */
function startButtonText(when: StartWhen, startedOn: string): string {
  if (when === "today") return "오늘부터 시작";
  if (when === "sunday") return `${formatMonthDay(startedOn)} 주일부터 시작`;
  return `${formatMonthDay(startedOn)}부터 시작`;
}

function StepMark({ step }: { step: 1 | 2 }) {
  return (
    <ol className="jt-steps" aria-label="단계">
      <li aria-current={step === 1 ? "step" : undefined}>1 주제</li>
      <li aria-current={step === 2 ? "step" : undefined}>2 한 줄과 기간</li>
    </ol>
  );
}

function ThemeGroup({
  title,
  options,
  selected,
  onChange,
  onLimit,
}: {
  title: string;
  options: readonly ThemeOption[];
  selected: string[];
  onChange: (next: string[]) => void;
  onLimit: () => void;
}) {
  const id = useId();
  return (
    <div>
      <p className="jt-group__t" id={id}>
        {title}
      </p>
      {/* biome-ignore lint/a11y/useSemanticElements: fieldset 은 기본 테두리·여백·min-width 가 생겨 배치가 바뀌므로 div 에 묶음 역할과 이름만 준다 */}
      <div className="chips" role="group" aria-labelledby={id}>
        {options.map((o) => {
          const isOn = selected.includes(o.id);
          return (
            <ThemeChip
              key={o.id}
              label={o.label}
              isOn={isOn}
              isBlocked={!isOn && selected.length >= MAX_THEMES}
              onLimit={onLimit}
              onToggle={() => onChange(toggleTheme(selected, o.id))}
            />
          );
        })}
      </div>
    </div>
  );
}

function StartForm({
  create,
  onClose,
  onStarted,
  step,
  onStep,
  vow,
  onVow,
}: {
  create: ReturnType<typeof useCreateJeongseong>;
  onClose: () => void;
  onStarted: () => void;
  step: 1 | 2;
  onStep: (step: 1 | 2) => void;
  vow: string;
  onVow: (vow: string) => void;
}) {
  const router = useRouter();
  const today = useKstDate();
  const fieldId = useId();
  const [themes, setThemes] = useState<string[]>([]);
  const [isLimitShown, setIsLimitShown] = useState(false);
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  const [when, setWhen] = useState<StartWhen>("today");
  const [pickedDate, setPickedDate] = useState("");
  const dateRef = useRef<HTMLInputElement>(null);
  // 달력을 바로 여는 showPicker 가 있으면 날짜 칸을 숨겨 두고 "날짜 고르기"를 누를 때 연다. 없으면 예전처럼 날짜 칸을 보인다
  // 서버·첫 렌더는 false — 브라우저에서 달력 열기(showPicker)를 지원할 때만 날짜 칸을 숨기고 버튼으로 연다
  const hasPicker = useSyncExternalStore(subscribeNever, hasShowPicker, () => false);
  const [isPickBlocked, setIsPickBlocked] = useState(false);
  const canPick = hasPicker && !isPickBlocked;
  const [duration, setDuration] = useState(DEFAULT_DURATION);
  const [isCustom, setIsCustom] = useState(false);
  const [customText, setCustomText] = useState("");
  const customRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState("");
  const range = startRange(today);
  const sunday = nextSundayIso(today);
  const startedOn = when === "today" ? today : when === "sunday" ? sunday : pickedDate;
  // 날짜 고르기도 오늘 ~ 30일 안만 받는다(API-HD-009). 범위 밖이면 시작 버튼을 막는다
  const isStartValid = startedOn !== "" && startedOn >= range.min && startedOn <= range.max;
  const days = isCustom ? customDays(customText) : duration;

  // 편 뒤에는 새로 나온 첫 주제로 초점을 옮긴다(버튼이 사라져 초점이 시트 밖으로 빠지지 않게)
  useEffect(() => {
    if (isMoreOpen) moreRef.current?.querySelector("button")?.focus();
  }, [isMoreOpen]);

  // 직접 정하기를 펴면 숫자 칸으로 초점을 옮긴다
  useEffect(() => {
    if (isCustom) customRef.current?.focus();
  }, [isCustom]);

  // "날짜 고르기"를 누르면(이미 골라져 있어도) 달력을 바로 연다. 브라우저가 막으면 날짜 칸을 보여 준다
  function openPicker() {
    if (!canPick) return;
    try {
      dateRef.current?.showPicker();
    } catch {
      setIsPickBlocked(true);
    }
  }

  function handleThemes(next: string[]) {
    setThemes(next);
    setIsLimitShown(false);
  }

  function handleStart() {
    setMessage("");
    if (!isStartValid || days === null) return;
    const resolution = vow.trim();
    create.mutate(
      {
        topic: themeTopic(themes),
        duration_days: days,
        started_on: startedOn,
        ...(resolution ? { resolution } : {}),
      },
      {
        onSuccess: onStarted,
        onError: (error) => {
          const text = createErrorMessage(error);
          if (text === UNAUTHORIZED) router.push(onboardingHref(`${HOME}?sheet=jeongseong`));
          else setMessage(text);
        },
      },
    );
  }

  if (step === 1)
    return (
      <div className="js-form">
        <StepMark step={1} />
        <ThemeGroup
          title="누구를 위해"
          options={THEME_FOR_WHOM_OPTIONS}
          selected={themes}
          onChange={handleThemes}
          onLimit={() => setIsLimitShown(true)}
        />
        <ThemeGroup
          title="기르고 싶은 마음"
          options={THEME_VIRTUE_OPTIONS}
          selected={themes}
          onChange={handleThemes}
          onLimit={() => setIsLimitShown(true)}
        />
        {isMoreOpen ? (
          <div ref={moreRef}>
            <ThemeGroup
              title="관심 주제"
              options={THEME_INTEREST_OPTIONS}
              selected={themes}
              onChange={handleThemes}
              onLimit={() => setIsLimitShown(true)}
            />
          </div>
        ) : (
          <MoreButton label="관심 주제에서 고르기" className="jt-more" onClick={() => setIsMoreOpen(true)} />
        )}
        {isLimitShown && (
          <p className="hint hint--alert jt-limit" role="status">
            {LIMIT_TEXT}
          </p>
        )}
        <div className="js-cta jt-sticky">
          <HoondokButton disabled={themes.length === 0} onClick={() => onStep(2)}>
            {themes.length === 0 ? "주제를 골라 주세요" : "다음"}
          </HoondokButton>
          <HoondokButton variant="ghost" onClick={onClose}>
            닫기
          </HoondokButton>
        </div>
      </div>
    );

  const picked = themes.map(themeOption).filter((o): o is ThemeOption => Boolean(o));
  return (
    <div className="js-form jt-start2">
      <StepMark step={2} />
      <div className="jt-picked">
        <ThemeLabels labels={picked.map((o) => o.label)} />
      </div>
      <div className="field js-field">
        <label className="field__label" htmlFor={`${fieldId}-vow`}>
          한 줄 <span className="js-optional">(선택)</span>
        </label>
        <input
          id={`${fieldId}-vow`}
          type="text"
          maxLength={RESOLUTION_MAX_LENGTH}
          placeholder="예: 어머니의 건강을 위해"
          aria-describedby={`${fieldId}-vow-help ${fieldId}-vow-count`}
          value={vow}
          onChange={(event) => onVow(event.target.value)}
        />
        <div className="js-vow-foot">
          <span className="field__help js-vow-help" id={`${fieldId}-vow-help`}>
            <Pencil size={14} aria-hidden="true" />내 계정에 남아요
          </span>
          <span className="js-vow-count" id={`${fieldId}-vow-count`}>
            {vow.length}/{RESOLUTION_MAX_LENGTH}
          </span>
        </div>
      </div>
      <div className="field js-field">
        <span className="field__label" id={`${fieldId}-when`}>
          언제부터
        </span>
        <div className="js-opts jt-when" role="radiogroup" aria-labelledby={`${fieldId}-when`}>
          {(
            [
              { id: "today", title: "오늘부터", note: formatMonthDayWeekday(today) },
              { id: "sunday", title: "다음 주일부터", note: formatMonthDay(sunday) },
              { id: "pick", title: "날짜 고르기", note: pickedDate ? formatMonthDay(pickedDate) : "" },
            ] as const
          ).map((option) => (
            <label
              className={option.id === "pick" ? "js-opt jt-pick" : "js-opt"}
              key={option.id}
              data-on={option.id === when ? "" : undefined}
            >
              <input
                type="radio"
                name={`${fieldId}-when`}
                value={option.id}
                checked={option.id === when}
                onChange={() => setWhen(option.id)}
                onClick={option.id === "pick" ? openPicker : undefined}
              />
              {option.id === "pick" && !option.note && <CalendarDays size={18} aria-hidden="true" />}
              <b>{option.title}</b>
              {option.note && <span>{option.note}</span>}
            </label>
          ))}
        </div>
        {(canPick || when === "pick") && (
          <>
            <label className="sr-only" htmlFor={`${fieldId}-date`}>
              시작일
            </label>
            <input
              ref={dateRef}
              id={`${fieldId}-date`}
              className={canPick ? "jt-date--hidden" : undefined}
              tabIndex={canPick ? -1 : undefined}
              type="date"
              min={range.min}
              max={range.max}
              value={pickedDate}
              onChange={(event) => setPickedDate(event.target.value)}
            />
          </>
        )}
      </div>
      <div className="field js-field">
        <span className="field__label" id={`${fieldId}-term`}>
          기간
        </span>
        <div className="js-opts jt-term" role="radiogroup" aria-labelledby={`${fieldId}-term`}>
          {DURATION_OPTIONS.map((option) => {
            const isOn = !isCustom && option.days === duration;
            return (
              <label className="js-opt" key={option.days} data-on={isOn ? "" : undefined}>
                <input
                  type="radio"
                  name={`${fieldId}-duration`}
                  value={option.days}
                  checked={isOn}
                  onChange={() => {
                    setDuration(option.days);
                    setIsCustom(false);
                  }}
                />
                <b>{option.days}</b>
                <span>{option.note}</span>
              </label>
            );
          })}
        </div>
        {/* 다시 누르면 접히고 고른 기간(프리셋)으로 돌아간다. 공용 MoreButton 은 접지 않으므로 이 시트 전용 토글을 쓴다 */}
        <button
          type="button"
          className="jt-custom-toggle"
          aria-expanded={isCustom}
          aria-controls={`${fieldId}-custom`}
          onClick={() => setIsCustom((open) => !open)}
        >
          직접 정하기
          <ChevronDown size={16} aria-hidden="true" />
        </button>
        {isCustom && (
          <div className="jt-custom" id={`${fieldId}-custom`}>
            <label className="sr-only" htmlFor={`${fieldId}-days`}>
              직접 정하기 ({JEONGSEONG_MIN_DAYS}~{JEONGSEONG_MAX_DAYS}일)
            </label>
            <input
              ref={customRef}
              id={`${fieldId}-days`}
              className="jt-custom__input"
              type="number"
              inputMode="numeric"
              min={JEONGSEONG_MIN_DAYS}
              max={JEONGSEONG_MAX_DAYS}
              value={customText}
              aria-describedby={`${fieldId}-days-help`}
              onChange={(event) => setCustomText(event.target.value)}
            />
            <span className="jt-custom__u">일 동안</span>
            <span className="jt-custom__end" id={`${fieldId}-days-help`}>
              {days === null
                ? `${JEONGSEONG_MIN_DAYS}~${JEONGSEONG_MAX_DAYS}일`
                : isStartValid
                  ? `${formatMonthDay(addDaysIso(startedOn, days - 1))}까지`
                  : ""}
            </span>
          </div>
        )}
      </div>
      {message && (
        <p className="hint hint--alert" role="alert">
          <AlertCircle size={14} aria-hidden="true" />
          {message}
        </p>
      )}
      <div className="js-cta jt-sticky">
        <HoondokButton isLoading={create.isPending} disabled={!isStartValid || days === null} onClick={handleStart}>
          {isStartValid ? startButtonText(when, startedOn) : "시작일을 골라 주세요"}
        </HoondokButton>
        <HoondokButton variant="ghost" isSmall className="jt-back" onClick={() => onStep(1)}>
          뒤로
        </HoondokButton>
      </div>
    </div>
  );
}

function StartSheet({ onClose, onStarted }: { onClose: () => void; onStarted: () => void }) {
  const { user, isLoading } = useCurrentUser();
  // 단계는 시트가 가진다 — 설명(lede)은 1단계에만 둔다(2단계는 한 화면에 들어가게)
  const [step, setStep] = useState<1 | 2>(1);
  const [vow, setVow] = useState("");
  const create = useCreateJeongseong();
  const guard = useLeaveGuard({
    isDirty: vow.trim() !== "",
    // 시작한 뒤에도 홈으로 옮겨 갈 때까지 묻지 않는다
    isBusy: create.isPending || create.isSuccess,
    title: "쓰던 한 줄을 지우고 나갈까요?",
    body: "아직 저장하지 않은 한 줄이 사라져요. 되돌릴 수 없어요.",
    onBack: onClose,
  });
  const close = () => guard.requestLeave(onClose);
  return (
    <>
      <ThemeSheet
        title="무엇을 위한 정성인가요?"
        lede={step === 1 ? "두 개까지 골라요. 정성 동안 이번 주 말씀 카드가 이 마음에 맞춰 와요." : undefined}
        onClose={close}
        hasCloseButton
      >
        {isLoading || user ? (
          <StartForm
            create={create}
            onClose={close}
            onStarted={() => guard.leave(onStarted)}
            step={step}
            onStep={setStep}
            vow={vow}
            onVow={setVow}
          />
        ) : (
          <div className="js-cta jt-gate">
            <p className="js-gate">정성은 기간을 기억해야 해서 로그인이 필요해요.</p>
            <Link className="btn btn-primary" href={onboardingHref(`${HOME}?sheet=jeongseong`)}>
              로그인하고 시작하기
            </Link>
            <HoondokButton variant="ghost" onClick={close}>
              닫기
            </HoondokButton>
          </div>
        )}
      </ThemeSheet>
      {guard.confirm}
    </>
  );
}

function UrlSheets() {
  const router = useRouter();
  const params = useSearchParams();
  const isFromScreen = params.get("back") !== null;
  // 닫기 버튼과 dialog 의 close 이벤트가 잇따라 와도 한 칸만 돌아간다
  const isLeaving = useRef(false);
  const goHome = useCallback(() => router.replace(HOME, { scroll: false }), [router]);
  const close = useCallback(() => {
    if (isLeaving.current) return;
    if (isFromScreen && goBackInApp(true)) isLeaving.current = true;
    else goHome();
  }, [isFromScreen, goHome]);
  const isOpen = params.get("sheet") === "jeongseong";
  useEffect(() => {
    if (!isOpen) isLeaving.current = false;
  }, [isOpen]);
  if (isOpen) return <StartSheet onClose={close} onStarted={goHome} />;
  return null;
}

// ---------- 돌아온 날 ----------

/** 정성을 오늘부터 다시 — 지금 기간을 그만하고(DELETE) 같은 주제·한 줄·기간으로 오늘 다시 연다. */
function useRestart() {
  const queryClient = useQueryClient();
  const [isPending, setIsPending] = useState(false);
  const [message, setMessage] = useState("");
  async function restart(period: JeongseongPeriodResponse, today: string): Promise<boolean> {
    setIsPending(true);
    setMessage("");
    try {
      try {
        await jeongseongAPI.abandon();
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 404)) throw error;
      }
      await jeongseongAPI.create({
        topic: period.topic,
        duration_days: period.duration_days,
        started_on: today,
        ...(period.resolution ? { resolution: period.resolution } : {}),
      });
      return true;
    } catch (error) {
      setMessage(createErrorMessage(error) === UNAUTHORIZED ? "다시 로그인해 주세요" : createErrorMessage(error));
      return false;
    } finally {
      setIsPending(false);
      void queryClient.invalidateQueries({ queryKey: JEONGSEONG_KEY });
      void queryClient.invalidateQueries({ queryKey: SUMMARY_KEY });
    }
  }
  return { restart, isPending, message };
}

function ReturnSheet({ period, day, onClose }: { period: JeongseongPeriodResponse; day: number; onClose: () => void }) {
  const router = useRouter();
  const today = useKstDate();
  const { restart, isPending, message } = useRestart();
  return (
    <ThemeSheet
      title="다시 만나 반가워요"
      lede="하던 정성이 그대로 있어요. 오늘 한 장부터 어떻게 할까요?"
      onClose={onClose}
    >
      {period.resolution && <ThemeVow text={period.resolution} />}
      <div className="jt-equal">
        <button className="btn btn-line" type="button" onClick={onClose}>
          이어 가기
          <small>오늘이 {dayOfText(period.duration_days, day)}예요</small>
        </button>
        <button
          className="btn btn-line"
          type="button"
          disabled={isPending}
          onClick={async () => {
            if (await restart(period, today)) onClose();
          }}
        >
          오늘부터 다시 {period.duration_days}일
        </button>
        <button className="btn btn-line" type="button" onClick={() => router.push(`${CLOSE_HREF}?early=1`)}>
          여기서 마치기
        </button>
      </div>
      {message && (
        <p className="hint hint--alert" role="alert">
          <AlertCircle size={14} aria-hidden="true" />
          {message}
        </p>
      )}
    </ThemeSheet>
  );
}

/**
 * 정성 중 홈을 열 때마다 "다녀간 날"을 오늘로 적고, 그 전에 이틀 넘게 쉬었으면 그날 한 번 돌아온 날 시트를 연다.
 * 받은 책갈피 목록(서버)을 읽은 뒤에 한 번만 판단한다.
 */
function ReturnGate() {
  const { state } = useThemeJeongseong();
  const today = useKstDate();
  const { user } = useCurrentUser();
  const mine = useMyCards("received", user?.id ?? null);
  const [decided, setDecided] = useState<string | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const active = state?.kind === "active" && !state.isClosed ? state : null;
  const periodId = active?.period.id ?? null;
  const startedOn = active?.period.started_on ?? null;
  const isListReady = !mine.isPending || mine.isError;
  const receivedOn = mine.data?.items;

  useEffect(() => {
    if (!periodId || !startedOn || !isListReady) return;
    const key = `${periodId}:${today}`;
    if (decided === key) return;
    const offer = shouldOfferReturnDay({
      today,
      startedOn,
      lastSeen: readLastSeen(periodId),
      receivedOn: receivedOn?.map((item) => item.received_on) ?? [],
    });
    writeLastSeen(periodId, today);
    // biome-ignore lint/nursery/useReactCompiler: localStorage 를 읽고 쓴 결과를 반영하는 외부 상태 동기화(decided 가드로 한 번만 돈다)
    setDecided(key);
    setIsOpen(offer);
  }, [periodId, startedOn, isListReady, receivedOn, today, decided]);

  if (!active || !isOpen) return null;
  return <ReturnSheet period={active.period} day={active.day} onClose={() => setIsOpen(false)} />;
}

export function ThemeHomeSheets() {
  return (
    <>
      <Suspense fallback={null}>
        <UrlSheets />
      </Suspense>
      <ReturnGate />
    </>
  );
}
