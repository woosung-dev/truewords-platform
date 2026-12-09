// 네 단계 훈독 진행·고른 답·적은 글은 이 기기 localStorage 에만 둔다(서버로 보내지 않는다).
// 키가 "hoondok:" 로 시작해 로그아웃·기기 기록 지우기(clearHoondokStorage)가 함께 지운다.
// 저장소는 없거나 던질 수 있으므로(사생활 모드·차단) 모든 접근을 try/catch 로 감싼다.

import { safeLocalStorage as storage } from "@/lib/safe-storage";

const PREFIX = "hoondok:meditate:";
// v2: 같은 글이 여러 날 나갈 수 있어 키에 공개 날짜를 넣었다(v1 기록은 버린다)
const VERSION = 2;
const CHANGE_EVENT = "hoondok:meditate-change";

/** 단계 번호 1 새김 · 2 발견 · 3 적용 · 4 기도 */
export type Step = 1 | 2 | 3 | 4;
export const STEP_NUMBERS: Step[] = [1, 2, 3, 4];
/** 보기 0~2 는 관리자가 쓴 보기, 3 은 "내 말로 적기" */
export const OWN_CHOICE = 3;

export type Progress = {
  v: typeof VERSION;
  /** 지금(또는 마지막으로 멈춘) 단계. 0 이면 시작 전 */
  at: 0 | Step;
  short: boolean;
  completed: Step[];
  skipped: Step[];
  choice: { find: number | null; act: number | null };
  lines: { find: string; act: string };
  prayed: boolean;
  finished: boolean;
  /** 새김에서 그은 밑줄. "단락순번-문장순번" 키 */
  marks: string[];
};

export function freshProgress(): Progress {
  return {
    v: VERSION,
    at: 0,
    short: false,
    completed: [],
    skipped: [],
    choice: { find: null, act: null },
    lines: { find: "", act: "" },
    prayed: false,
    finished: false,
    marks: [],
  };
}

/** 같은 글이라도 나간 날마다 진행을 따로 둔다 */
export function progressKey(contentId: string, openDate: string): string {
  return `${PREFIX}v${VERSION}:${openDate}:${contentId}`;
}

const isStep = (value: unknown): value is Step => value === 1 || value === 2 || value === 3 || value === 4;
const steps = (value: unknown): Step[] =>
  Array.isArray(value) ? [...new Set(value.filter(isStep))].sort((a, b) => a - b) : [];
const choiceOf = (value: unknown): number | null =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= OWN_CHOICE ? value : null;
const textOf = (value: unknown): string => (typeof value === "string" ? value.slice(0, 500) : "");
const MARK_MAX = 50;
const isMarkKey = (value: unknown): value is string => typeof value === "string" && /^\d{1,3}-\d{1,3}$/.test(value);
// 밑줄이 없던 예전 저장본도 빈 밑줄로 읽는다
const marksOf = (value: unknown): string[] =>
  Array.isArray(value) ? [...new Set(value.filter(isMarkKey))].slice(0, MARK_MAX) : [];

/** 저장된 원문을 검증한다. 깨졌거나 버전이 다르면 새로 시작한다. */
export function parseProgress(raw: string | null): Progress {
  if (!raw) return freshProgress();
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return freshProgress();
  }
  if (typeof data !== "object" || data === null) return freshProgress();
  const record = data as Record<string, unknown>;
  if (record.v !== VERSION) return freshProgress();
  const choice = (typeof record.choice === "object" && record.choice !== null ? record.choice : {}) as Record<
    string,
    unknown
  >;
  const lines = (typeof record.lines === "object" && record.lines !== null ? record.lines : {}) as Record<
    string,
    unknown
  >;
  return {
    v: VERSION,
    at: isStep(record.at) ? record.at : 0,
    short: record.short === true,
    completed: steps(record.completed),
    skipped: steps(record.skipped),
    choice: { find: choiceOf(choice.find), act: choiceOf(choice.act) },
    lines: { find: textOf(lines.find), act: textOf(lines.act) },
    prayed: record.prayed === true,
    finished: record.finished === true,
    marks: marksOf(record.marks),
  };
}

/** useSyncExternalStore 스냅샷용 원문. 읽기 실패는 null(시작 전) */
export function readProgressRaw(contentId: string, openDate: string): string | null {
  try {
    return storage()?.getItem(progressKey(contentId, openDate)) ?? null;
  } catch {
    return null;
  }
}

function notify(): void {
  try {
    window.dispatchEvent(new Event(CHANGE_EVENT));
  } catch {
    // SSR·구형 환경
  }
}

/** 저장하고 다른 날 콘텐츠의 진행은 지운다. 실패해도 화면 상태는 그대로 두고 false 를 돌려준다. */
export function writeProgress(contentId: string, openDate: string, progress: Progress): boolean {
  const store = storage();
  if (!store) return false;
  let saved = false;
  try {
    const key = progressKey(contentId, openDate);
    store.setItem(key, JSON.stringify(progress));
    saved = true;
    const stale: string[] = [];
    for (let i = 0; i < store.length; i += 1) {
      const name = store.key(i);
      if (name && name.startsWith(PREFIX) && name !== key) stale.push(name);
    }
    for (const name of stale) store.removeItem(name);
  } catch {
    // 저장 실패(용량·차단)는 조용히 넘긴다. 적은 글을 로그로 보내지 않는다.
  }
  notify();
  return saved;
}

export function subscribeProgress(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** 고른 답이나 적은 글이 있으면 그 단계를 "한 것"으로 본다. 새김은 읽기만으로 한 것이다([가정]). */
export function hasAnswer(progress: Progress, step: Step): boolean {
  if (step === 1) return true;
  if (step === 2) return progress.choice.find !== null || progress.lines.find.trim() !== "";
  if (step === 3) return progress.choice.act !== null || progress.lines.act.trim() !== "";
  return progress.prayed;
}

/** 시작한 적이 있으면 표지 대신 이어하기 표지를 보인다. */
export function hasProgress(progress: Progress): boolean {
  return progress.finished || progress.at > 0;
}

export function nextFrom(progress: Progress, step: Step): Step | null {
  for (let next = step + 1; next <= 4; next += 1) {
    if (isStep(next) && !progress.skipped.includes(next)) return next;
  }
  return null;
}

export function prevFrom(progress: Progress, step: Step): Step | null {
  for (let prev = step - 1; prev >= 1; prev -= 1) {
    if (isStep(prev) && !progress.skipped.includes(prev)) return prev;
  }
  return null;
}

const without = (list: Step[], step: Step) => list.filter((s) => s !== step);
const withStep = (list: Step[], step: Step) => [...without(list, step), step].sort((a, b) => a - b);

/** 단계를 마치고 다음으로 (마지막이면 finished) */
export function completeStep(progress: Progress, step: Step): Progress {
  const base = { ...progress, completed: withStep(progress.completed, step), skipped: without(progress.skipped, step) };
  const next = step === 4 ? null : nextFrom(base, step);
  return next ? { ...base, at: next } : finish(base);
}

/** 이 단계를 건너뛰고 다음으로 */
export function skipStep(progress: Progress, step: Step): Progress {
  const base = { ...progress, skipped: withStep(progress.skipped, step), completed: without(progress.completed, step) };
  const next = nextFrom(base, step);
  return next ? { ...base, at: next } : finish(base);
}

export function finish(progress: Progress): Progress {
  return {
    ...progress,
    completed: withStep(progress.completed, 4),
    skipped: without(progress.skipped, 4),
    finished: true,
  };
}

/** 표지에서 시작. 짧게 하기는 발견·적용을 건너뛴다(이미 마친 단계는 그대로). */
export function start(progress: Progress, short: boolean): Progress {
  const base = hasProgress(progress) && !progress.finished ? progress : freshProgress();
  const skipped: Step[] = short ? ([2, 3] as Step[]).filter((s) => !base.completed.includes(s)) : [];
  return { ...base, short, skipped, at: 1, finished: false };
}

/** 기도만 하고 마치기: 멈춘 자리부터 적용까지, 답이 있으면 한 것·없으면 건너뜀 */
export function prayOnly(progress: Progress): Progress {
  const from = progress.at === 0 ? 1 : progress.at;
  let next = progress;
  for (let step = from; step <= 3; step += 1) {
    if (!isStep(step)) continue;
    next = hasAnswer(next, step)
      ? { ...next, completed: withStep(next.completed, step), skipped: without(next.skipped, step) }
      : { ...next, skipped: withStep(next.skipped, step), completed: without(next.completed, step) };
  }
  return { ...next, at: 4, skipped: without(next.skipped, 4) };
}

/** 단계에서 닫기: 그 자리를 멈춘 곳으로 남겨 다음에 이어 한다 */
export function closeAt(progress: Progress, step: Step): Progress {
  return {
    ...progress,
    at: step,
    completed: without(progress.completed, step),
    skipped: without(progress.skipped, step),
  };
}

/** 새김의 문장 밑줄을 켜고 끈다 */
export function toggleMark(progress: Progress, key: string): Progress {
  const marks = progress.marks.includes(key)
    ? progress.marks.filter((mark) => mark !== key)
    : [...progress.marks, key].slice(0, MARK_MAX);
  return { ...progress, marks };
}

/** 머리 오솔길의 단계를 눌러 옮긴다. 앞으로 건너뛰면 지나친 단계는 답이 있으면 한 것·없으면 건너뜀(확정 시안 동작) */
export function jumpTo(progress: Progress, from: Step, to: Step): Progress {
  let next = { ...progress, at: to, skipped: without(progress.skipped, to) };
  for (let step = from; step < to; step += 1) {
    if (!isStep(step) || next.completed.includes(step)) continue;
    next = hasAnswer(next, step)
      ? { ...next, completed: withStep(next.completed, step), skipped: without(next.skipped, step) }
      : { ...next, skipped: withStep(next.skipped, step) };
  }
  return next;
}
