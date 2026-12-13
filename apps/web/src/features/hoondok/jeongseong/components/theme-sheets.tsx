"use client";

// 방향 C 홈 시트 셋. URL(`?sheet=mood` · `?sheet=jeongseong`)이 앞의 둘의 열림 상태라 뒤로가기로 닫히고 링크로 다시 열린다.
// 돌아온 날 시트는 URL 없이 홈이 한 번만 연다.
// - 요즘 마음: personal 의 선택지·계정 저장(API-HD-093) 그대로. 비로그인은 고르기 대신 로그인 안내를 보이고 로그인 뒤 이 시트로 돌아온다.
// - 정성 시작: 2단계(주제 → 한 줄과 기간). 주제는 선택지 라벨을 이어 기존 topic 칸에, 한 줄은 기존 각오 칸에 넣는다.
// - 돌아온 날: 이어 가기 / 오늘부터 다시 / 여기서 마무리 — 같은 크기 버튼, 쉰 날 수는 말하지 않는다.
import { useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@truewords/api-client-ts";
import { AlertCircle, Lock } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useId, useState } from "react";
import { HoondokButton } from "@/components/hoondok";
import { onboardingHref } from "@/features/identity/gate";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { useMyCards } from "../../cards/use-cards";
import { type JeongseongDuration, type JeongseongPeriodResponse, jeongseongAPI } from "../../jeongseong-api";
import { MAX_MOODS, MOOD_OPTIONS, toggleMood } from "../../personal/options";
import { usePersonalAnswers } from "../../personal/use-personal";
import { JEONGSEONG_KEY, JEONGSEONG_TODAY_KEY, SUMMARY_KEY } from "../../query-keys";
import { createErrorMessage, UNAUTHORIZED, useCreateJeongseong } from "../../use-jeongseong";
import { useKstDate } from "../../use-kst-date";
import { DURATION_OPTIONS, RESOLUTION_MAX_LENGTH } from "../format";
import { readLastSeen, shouldOfferReturnDay, writeLastSeen } from "../return-day";
import {
  MAX_THEMES,
  THEME_INTEREST_OPTIONS,
  THEME_MOOD_OPTIONS,
  type ThemeOption,
  themeOption,
  themeTopic,
  toggleTheme,
} from "../theme";
import { dayOfText } from "../theme-state";
import { useThemeJeongseong } from "../use-theme";
import { CLOSE_HREF } from "./theme-home";
import { ThemeChip, ThemeLabels, ThemeSheet, ThemeVow } from "./theme-parts";

const HOME = "/";
const LIMIT_TEXT = "두 개까지 고를 수 있어요. 하나를 먼저 풀어 주세요.";

// ---------- 요즘 마음 ----------

const MOOD_SHEET = `${HOME}?sheet=mood`;
const SAVE_ERROR = "저장하지 못했어요. 연결을 확인하고 다시 눌러 주세요.";

function MoodForm({ onClose }: { onClose: () => void }) {
  const { answers, save, isSaving, isError } = usePersonalAnswers();
  const [draft, setDraft] = useState<string[] | null>(null);
  const [isLimitShown, setIsLimitShown] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const moods = draft ?? answers.moods;
  const isFull = moods.length >= MAX_MOODS;

  async function handleSave() {
    setSaveError(false);
    try {
      // 관심 주제는 그대로 두고 마음만 바꾼다(전체 교체 PUT 이라 지금 관심 주제를 함께 보낸다)
      await save({ interests: answers.interests, moods });
      onClose();
    } catch {
      setSaveError(true);
    }
  }

  return (
    <div className="js-form">
      <div>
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
        {(saveError || isError) && (
          <p className="hint hint--alert jt-limit" role="alert">
            <AlertCircle size={16} aria-hidden="true" />
            {saveError ? SAVE_ERROR : "고른 마음을 불러오지 못했어요. 연결을 확인해 주세요."}
          </p>
        )}
      </div>
      <p className="field__help jt-lock">
        <Lock size={14} aria-hidden="true" />
        고른 마음은 계정에 저장돼요.{" "}
        <Link href="/garden/interests" onClick={onClose}>
          관심 주제도 바꾸기
        </Link>
      </p>
      <div className="js-cta">
        <HoondokButton onClick={() => void handleSave()} disabled={isSaving || isError}>
          이 마음으로 받기
        </HoondokButton>
        <HoondokButton variant="ghost" onClick={onClose}>
          닫기
        </HoondokButton>
      </div>
    </div>
  );
}

function MoodSheet({ onClose }: { onClose: () => void }) {
  const { isLoggedIn, isLoading } = usePersonalAnswers();
  return (
    <ThemeSheet
      title="요즘 마음"
      lede={
        isLoggedIn || isLoading
          ? "두 개까지 골라요. 고른 마음에 맞춰 오늘 책갈피를 다시 꽂아 드려요."
          : "요즘 마음은 계정에 저장돼요. 로그인하면 고른 마음에 맞춰 책갈피를 꽂아 드려요."
      }
      onClose={onClose}
    >
      {/* 계정과 고른 마음을 확인하기 전에는 고르기도 로그인 안내도 그리지 않는다 */}
      {isLoading ? (
        <div className="js-form" role="status" aria-busy="true" aria-label="요즘 마음을 불러오는 중">
          <span className="skeleton" style={{ width: "100%", height: 96 }} />
        </div>
      ) : isLoggedIn ? (
        <MoodForm onClose={onClose} />
      ) : (
        <div className="js-cta jt-gate">
          <Link className="btn btn-primary" href={onboardingHref(MOOD_SHEET)}>
            로그인하고 고르기
          </Link>
          <HoondokButton variant="ghost" onClick={onClose}>
            닫기
          </HoondokButton>
        </div>
      )}
    </ThemeSheet>
  );
}

// ---------- 정성 시작 (2단계) ----------

const DEFAULT_THEME_DURATION: JeongseongDuration = 7;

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
  const [vow, setVow] = useState("");
  const [duration, setDuration] = useState<JeongseongDuration>(DEFAULT_THEME_DURATION);
  const [message, setMessage] = useState("");

  function handleThemes(next: string[]) {
    setThemes(next);
    setIsLimitShown(false);
  }

  function handleStart() {
    setMessage("");
    const resolution = vow.trim();
    create.mutate(
      {
        topic: themeTopic(themes),
        duration_days: duration,
        started_on: today,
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
          title="관심 주제"
          options={THEME_INTEREST_OPTIONS}
          selected={themes}
          onChange={handleThemes}
          onLimit={() => setIsLimitShown(true)}
        />
        <ThemeGroup
          title="요즘 마음"
          options={THEME_MOOD_OPTIONS}
          selected={themes}
          onChange={handleThemes}
          onLimit={() => setIsLimitShown(true)}
        />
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
            <Lock size={14} aria-hidden="true" />
            나만 봐요
          </span>
          <span className="js-vow-count" id={`${fieldId}-vow-count`}>
            {vow.length}/{RESOLUTION_MAX_LENGTH}
          </span>
        </div>
      </div>
      <div className="field js-field">
        <span className="field__label" id={`${fieldId}-term`}>
          기간
        </span>
        <div className="js-opts" role="radiogroup" aria-labelledby={`${fieldId}-term`}>
          {DURATION_OPTIONS.map((option) => (
            <label className="js-opt" key={option.days} data-on={option.days === duration ? "" : undefined}>
              <input
                type="radio"
                name={`${fieldId}-duration`}
                value={option.days}
                checked={option.days === duration}
                onChange={() => setDuration(option.days)}
              />
              <b>{option.days}</b>
              <span>{option.note}</span>
            </label>
          ))}
        </div>
        <span className="field__help">
          하루를 쉬어도 정성은 끊기지 않아요. 진행은 ‘{dayOfText(duration, 3)}’처럼 글로만 보여요. 오늘의 실천은
          그대로예요.
        </span>
      </div>
      {message && (
        <p className="hint hint--alert" role="alert">
          <AlertCircle size={14} aria-hidden="true" />
          {message}
        </p>
      )}
      <div className="js-cta">
        <HoondokButton isLoading={create.isPending} onClick={handleStart}>
          오늘부터 시작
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
      lede="두 개까지 골라요. 정성 동안 책갈피가 이 마음에 맞춰 와요."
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

/** 정성을 오늘부터 다시 — 지금 기간을 쉬고(DELETE) 같은 주제·한 줄·기간으로 오늘 다시 연다. 받은 책갈피는 그대로다. */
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
        duration_days: period.duration_days as JeongseongDuration,
        started_on: today,
        ...(period.resolution ? { resolution: period.resolution } : {}),
      });
      return true;
    } catch (error) {
      setMessage(createErrorMessage(error) === UNAUTHORIZED ? "다시 로그인해 주세요" : createErrorMessage(error));
      return false;
    } finally {
      setIsPending(false);
      void queryClient.resetQueries({ queryKey: JEONGSEONG_TODAY_KEY });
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
          오늘부터 다시 {period.duration_days}일<small>받은 책갈피는 그대로 남아요</small>
        </button>
        <button className="btn btn-line" type="button" onClick={() => router.push(`${CLOSE_HREF}?early=1`)}>
          여기서 마무리
          <small>받은 책갈피 중 한 장을 골라 맺어요</small>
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
