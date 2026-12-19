// 네 단계 훈독 진행의 모양과 단계 규칙(순수 함수). 저장은 여기서 하지 않는다 —
// 로그인하면 서버 기록이 원본이고(use-meditate-record.ts), 비로그인 진행은 화면 상태가 원본이며 탭 안 임시본만 둔다(guest-draft.ts).
// parseProgress 는 저장본·서버 응답을 같은 규칙으로 정리한다. 서버는 넘치는 값을 422 로 거절하므로 보내기 전에도 이 규칙으로 정리한다(cleanProgress).

import { isMarkKey } from "./marks";

// v2: 같은 글이 여러 날 나갈 수 있어 진행을 공개 날짜별로 둔다(v1 기록은 버린다)
const VERSION = 2;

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
  /** 새김에서 그은 밑줄. "단락순번:시작-끝"(글자 위치) 키. 예전 "단락순번-문장순번" 키도 읽는다(marks.ts) */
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

const isStep = (value: unknown): value is Step => value === 1 || value === 2 || value === 3 || value === 4;
const steps = (value: unknown): Step[] =>
  Array.isArray(value) ? [...new Set(value.filter(isStep))].sort((a, b) => a - b) : [];
const choiceOf = (value: unknown): number | null =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= OWN_CHOICE ? value : null;
const textOf = (value: unknown): string => (typeof value === "string" ? value.slice(0, 500) : "");
const MARK_MAX = 50;
// 밑줄이 없던 예전 저장본도 빈 밑줄로 읽는다
const marksOf = (value: unknown): string[] =>
  Array.isArray(value) ? [...new Set(value.filter(isMarkKey))].slice(0, MARK_MAX) : [];

/** 저장된 원문을 검증한다. 깨졌거나 버전이 다르면 새로 시작한다. */
export function parseProgress(raw: string | null): Progress {
  if (!raw) return freshProgress();
  try {
    return readProgress(JSON.parse(raw));
  } catch {
    return freshProgress();
  }
}

/** 이미 객체로 받은 값(서버 응답·임시본)을 같은 규칙으로 검증한다 */
export function readProgress(data: unknown): Progress {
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

/** 보내기 전 정리 — 화면 상태를 저장본과 같은 규칙(글 500자·밑줄 50개·단계 중복 없음)으로 맞춘다 */
export function cleanProgress(progress: Progress): Progress {
  return readProgress(JSON.parse(JSON.stringify(progress)));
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

/** 훈독을 마친 것으로 보는 조건: 새김을 하고(건너뛰지 않고) 기도했다. 서버 record_service 도 같은 조건으로 오늘 마침을 남긴다 */
export function isHoondokDone(progress: Progress): boolean {
  return progress.completed.includes(1) && !progress.skipped.includes(1) && progress.prayed;
}

/** 마치기. 새김·기도가 빠졌으면 마치지 않고 빠진 자리(새김 → 기도 순)에 멈춘다 */
export function finish(progress: Progress): Progress {
  const base = { ...progress, completed: withStep(progress.completed, 4), skipped: without(progress.skipped, 4) };
  if (isHoondokDone(base)) return { ...base, finished: true };
  const isWordDone = progress.completed.includes(1) && !progress.skipped.includes(1);
  return { ...progress, completed: without(progress.completed, 4), at: isWordDone ? 4 : 1, finished: false };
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

/** 새김의 밑줄을 바꾼다(글자 범위 키 — marks.ts). 너무 많으면 앞의 것만 남긴다 */
export function setMarks(progress: Progress, marks: string[]): Progress {
  return { ...progress, marks: [...new Set(marks)].slice(0, MARK_MAX) };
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
