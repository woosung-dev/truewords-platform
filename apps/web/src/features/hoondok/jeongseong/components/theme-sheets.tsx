"use client";

// 방향 C 홈 시트 셋. URL(`?sheet=mood` · `?sheet=jeongseong`)이 앞의 둘의 열림 상태라 뒤로가기로 닫히고 링크로 다시 열린다.
// 돌아온 날 시트는 URL 없이 홈이 한 번만 연다.
// - 요즘 마음: personal 의 선택지·기기 저장(localStorage) 그대로.
// - 정성 시작(시안 11): 2단계(주제 → 한 줄·언제부터·기간). 정성 전용 주제를 먼저 내고 관심 주제는 "더 보기"로 편다.
//   주제는 선택지 라벨을 이어 기존 topic 칸에, 한 줄은 기존 각오 칸에 넣는다. 시작일은 오늘 ~ 30일, 기간은 7·21·40 또는 직접 1~365일.
// - 돌아온 날: 이어 가기 / 오늘부터 다시 / 여기서 마치기 — 같은 크기 버튼, 쉰 날 수는 말하지 않는다.
import { useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@truewords/api-client-ts";
import { AlertCircle, Lock } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useId, useRef, useState } from "react";
import { HoondokButton } from "@/components/hoondok";
import { onboardingHref } from "@/features/identity/gate";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { useMyCards } from "../../cards/use-cards";
import { type JeongseongPeriodResponse, jeongseongAPI } from "../../jeongseong-api";
import { MoreButton } from "../../personal/components/more-button";
import { MAX_MOODS, MOOD_OPTIONS, toggleMood } from "../../personal/options";
import { usePersonalAnswers } from "../../personal/use-personal";
import { JEONGSEONG_KEY, SUMMARY_KEY } from "../../query-keys";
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
  addDaysIso,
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

// ---------- 요즘 마음 ----------

function MoodSheet({ onClose }: { onClose: () => void }) {
  const { user } = useCurrentUser();
  const { answers, save } = usePersonalAnswers();
  const [draft, setDraft] = useState<string[] | null>(null);
  const [isLimitShown, setIsLimitShown] = useState(false);
  const moods = draft ?? answers.moods;
  const isFull = moods.length >= MAX_MOODS;

  function handleSave() {
    // 관심 주제·읽는 때는 그대로 두고 마음만 바꾼다
    save({ ...answers, moods });
    onClose();
  }

  return (
    <ThemeSheet
      title="요즘 마음"
      lede="두 개까지 골라요. 고른 마음은 내일 책갈피부터 담아 드려요. 오늘 책갈피는 그대로예요."
      onClose={onClose}
    >
      <div className="js-form">
        <div>
          {/* biome-ignore lint/a11y/useSemanticElements: fieldset 은 기본 테두리·여백·min-width 가 생겨 배치가 바뀌므로 div 에 묶음 역할과 이름만 준다 */}
          <div className="chips" role="group" aria-label="요즘 마음">
            {MOOD_OPTIONS.map((o) => {
              const isOn = moods.includes(o.id);
              return (
                <ThemeChip
                  key={o.id}
                  label={o.label}
                  isOn={isOn}
                  isBlocked={!isOn && isFull}
                  onLimit={() => setIsLimitShown(true)}
                  onToggle={() => {
                    setDraft(toggleMood(moods, o.id));
                    setIsLimitShown(false);
                  }}
                />
              );
            })}
          </div>
          {isLimitShown && (
            <p className="hint hint--alert jt-limit" role="status">
              {LIMIT_TEXT}
            </p>
          )}
        </div>
        <p className="field__help jt-lock">
          <Lock size={14} aria-hidden="true" />
          {user ? "고른 마음은 내 계정에 남아요." : "고른 마음은 로그인하면 계정에 남아요."}{" "}
          <Link href="/garden/interests" onClick={onClose}>
            관심 주제도 바꾸기
          </Link>
        </p>
        <div className="js-cta">
          <HoondokButton onClick={handleSave}>저장하기</HoondokButton>
          <HoondokButton variant="ghost" onClick={onClose}>
            닫기
          </HoondokButton>
        </div>
      </div>
    </ThemeSheet>
  );
}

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

function StartForm({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const create = useCreateJeongseong();
  const today = useKstDate();
  const fieldId = useId();
  const [step, setStep] = useState<1 | 2>(1);
  const [themes, setThemes] = useState<string[]>([]);
  const [isLimitShown, setIsLimitShown] = useState(false);
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  const [vow, setVow] = useState("");
  const [when, setWhen] = useState<StartWhen>("today");
  const [pickedDate, setPickedDate] = useState("");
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

  // 직접 정하기를 펴면 숫자 칸으로 초점을 옮긴다(버튼이 사라져 초점이 시트 밖으로 빠지지 않게)
  useEffect(() => {
    if (isCustom) customRef.current?.focus();
  }, [isCustom]);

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
        onSuccess: onClose,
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
          <HoondokButton disabled={themes.length === 0} onClick={() => setStep(2)}>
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
    <div className="js-form">
      <StepMark step={2} />
      <div>
        <p className="jt-group__t">무엇을 위한 정성</p>
        <ThemeLabels labels={picked.map((o) => o.label)} />
      </div>
      <div className="field js-field">
        <label className="field__label" htmlFor={`${fieldId}-vow`}>
          한 줄 <span className="js-optional">(선택)</span>
        </label>
        <textarea
          id={`${fieldId}-vow`}
          className="js-vow-input"
          rows={2}
          maxLength={RESOLUTION_MAX_LENGTH}
          placeholder="예: 어머니의 건강을 위해"
          aria-describedby={`${fieldId}-vow-help ${fieldId}-vow-count`}
          value={vow}
          onChange={(event) => setVow(event.target.value)}
        />
        <div className="js-vow-foot">
          <span className="field__help js-vow-help" id={`${fieldId}-vow-help`}>
            <Lock size={14} aria-hidden="true" />내 계정에 남아요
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
              { id: "pick", title: "날짜 고르기", note: pickedDate ? formatMonthDay(pickedDate) : "30일 안" },
            ] as const
          ).map((option) => (
            <label className="js-opt" key={option.id} data-on={option.id === when ? "" : undefined}>
              <input
                type="radio"
                name={`${fieldId}-when`}
                value={option.id}
                checked={option.id === when}
                onChange={() => setWhen(option.id)}
              />
              <b>{option.title}</b>
              <span>{option.note}</span>
            </label>
          ))}
        </div>
        {when === "pick" && (
          <>
            <label className="sr-only" htmlFor={`${fieldId}-date`}>
              시작일
            </label>
            <input
              id={`${fieldId}-date`}
              type="date"
              min={range.min}
              max={range.max}
              value={pickedDate}
              aria-describedby={`${fieldId}-date-help`}
              onChange={(event) => setPickedDate(event.target.value)}
            />
            <span className="field__help" id={`${fieldId}-date-help`}>
              오늘부터 30일 안에서 고를 수 있어요
            </span>
          </>
        )}
      </div>
      <div className="field js-field">
        <span className="field__label" id={`${fieldId}-term`}>
          기간
        </span>
        <div className="js-opts" role="radiogroup" aria-labelledby={`${fieldId}-term`}>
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
        {isCustom ? (
          <div className="jt-custom">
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
            <span className="jt-custom__t" id={`${fieldId}-days-help`}>
              {days === null
                ? `일 동안 · ${JEONGSEONG_MIN_DAYS}~${JEONGSEONG_MAX_DAYS}일`
                : isStartValid
                  ? `일 동안 · ${formatMonthDay(addDaysIso(startedOn, days - 1))}까지`
                  : "일 동안"}
            </span>
          </div>
        ) : (
          <MoreButton label="직접 정하기" className="jt-more" onClick={() => setIsCustom(true)} />
        )}
        <span className="field__help">
          하루를 쉬어도 정성은 끊기지 않아요. 진행은 ‘{dayOfText(days ?? DEFAULT_DURATION, 1)}’처럼 글로만 보여요.
          오늘의 실천은 그대로예요.
        </span>
      </div>
      {message && (
        <p className="hint hint--alert" role="alert">
          <AlertCircle size={14} aria-hidden="true" />
          {message}
        </p>
      )}
      <div className="js-cta">
        <HoondokButton isLoading={create.isPending} disabled={!isStartValid || days === null} onClick={handleStart}>
          {isStartValid ? startButtonText(when, startedOn) : "시작일을 골라 주세요"}
        </HoondokButton>
        <HoondokButton variant="ghost" onClick={() => setStep(1)}>
          뒤로
        </HoondokButton>
      </div>
    </div>
  );
}

function StartSheet({ onClose }: { onClose: () => void }) {
  const { user, isLoading } = useCurrentUser();
  return (
    <ThemeSheet
      title="무엇을 위한 정성인가요?"
      lede="두 개까지 골라요. 정성 동안 이번 주 책갈피가 이 마음에 맞춰 와요."
      onClose={onClose}
    >
      {isLoading || user ? (
        <StartForm onClose={onClose} />
      ) : (
        <div className="js-cta jt-gate">
          <p className="js-gate">정성은 기간을 기억해야 해서 로그인이 필요해요.</p>
          <Link className="btn btn-primary" href={onboardingHref(`${HOME}?sheet=jeongseong`)}>
            로그인하고 시작하기
          </Link>
          <HoondokButton variant="ghost" onClick={onClose}>
            닫기
          </HoondokButton>
        </div>
      )}
    </ThemeSheet>
  );
}

function UrlSheets() {
  const router = useRouter();
  const sheet = useSearchParams().get("sheet");
  const close = useCallback(() => router.replace(HOME, { scroll: false }), [router]);
  if (sheet === "mood") return <MoodSheet onClose={close} />;
  if (sheet === "jeongseong") return <StartSheet onClose={close} />;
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
