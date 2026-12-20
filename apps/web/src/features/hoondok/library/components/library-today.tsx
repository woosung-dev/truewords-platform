"use client";

// 서고 "오늘 훈독" 칸. 홈과 같은 오늘 편성(GET /hoondok/ai-daily/today)·같은 진행(useTodayProgress)을 본다.
// 상태는 넷이다: 시작 전(before)·진행 중(doing)·마침(done)·새벽(dawn, KST 0~5시라 아직 어제 말씀).
// 위치 띠는 그 절의 전체 말씀 수(paragraph_count)를 눈금으로 깔고 오늘 구간과 바로 앞·뒤 구간(prev_range·next_range) 번호만 보인다.
// 편성이 없거나(null)·불러오는 중·오류면 칸을 그리지 않는다 [가정].
import { CheckIcon } from "@phosphor-icons/react/dist/ssr/Check";
import { MoonIcon } from "@phosphor-icons/react/dist/ssr/Moon";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import type { CSSProperties } from "react";
import { useCurrentUser } from "@/features/identity/use-current-user";
import type { AiDailyToday } from "../../meditate/api";
import { pastDayHref } from "../../meditate/past";
import { type Progress, STEP_NUMBERS } from "../../meditate/progress";
import { imagesFor, rangeLabel, STEP_NAMES } from "../../meditate/text";
import { useAiDailyToday } from "../../meditate/use-ai-daily";
import { useTodayProgress } from "../../meditate/use-today-progress";
import { useIsDawn } from "../../use-dawn";
import { wordsAtHref, wordsHref } from "../api";

const MEDITATE_HREF = "/meditate";
// 눈금이 이보다 많으면 틈을 없애 띠로 보인다(좁은 화면에서 눈금이 사라지지 않게)
const DENSE_TICKS = 60;
const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

export type LibraryTodayState = "before" | "doing" | "done" | "dawn";

/** 새벽(isDawnFor 로 정한다)이 먼저다 — 그 시간의 말씀은 어제 것이라 진행과 상관없이 새벽 안내를 보인다 [가정].
 *  나머지는 홈 판(homeHoondokState)과 같은 기준이다. */
export function libraryTodayState(progress: Progress, isDawn: boolean): LibraryTodayState {
  if (isDawn) return "dawn";
  if (progress.finished) return "done";
  return progress.at > 0 ? "doing" : "before";
}

/** "2026-12-18" → { day: "12월 18일", weekday: "금요일" } */
function openDateParts(iso: string): { day: string; weekday: string } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  return { day: `${m}월 ${d}일`, weekday: `${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}요일` };
}

const span = (from: number, to: number) => (from === to ? `${from}` : `${from}–${to}`);

function StepsMark({ progress }: { progress: Progress }) {
  const done = STEP_NUMBERS.filter((s) => progress.completed.includes(s));
  const label =
    done.length > 0
      ? `네 단계 중 ${done.map((s) => STEP_NAMES[s]).join("·")} 마침`
      : progress.at > 0
        ? `네 단계 중 ${STEP_NAMES[progress.at]}부터 이어 해요`
        : "네 단계 중 시작 전";
  return (
    <div className="lib-td__steps" role="img" aria-label={label}>
      {STEP_NUMBERS.map((s) => (
        <i key={s} data-done={progress.completed.includes(s) || undefined} />
      ))}
      {STEP_NUMBERS.map((s) => (
        <span
          key={s}
          data-s={progress.completed.includes(s) ? "done" : progress.at === s ? "now" : undefined}
          aria-hidden="true"
        >
          {STEP_NAMES[s]}
        </span>
      ))}
    </div>
  );
}

/** 그 절의 눈금 띠. 오늘 구간은 높고 진하게, 앞·뒤 구간은 중간 높이로, 나머지는 낮게. 화면 읽기에는 머리 줄 글자로 충분해 숨긴다 */
function PlaceBand({ data }: { data: AiDailyToday }) {
  const { paragraph_from: from, paragraph_to: to } = data;
  const prev = data.prev_range ?? null;
  const next = data.next_range ?? null;
  const total = Math.max(data.paragraph_count, to, next?.paragraph_to ?? 0);
  const inRange = (n: number, range: { paragraph_from: number; paragraph_to: number } | null) =>
    range !== null && n >= range.paragraph_from && n <= range.paragraph_to;
  const pct = (n: number) => `${((n / total) * 100).toFixed(2)}%`;
  return (
    <div className="lib-td__loc">
      <p className="lib-td__cap">
        <b>{data.location_label}</b>
        <span className="lib-td__rng num">{rangeLabel(data)}</span>
      </p>
      <div className="lib-td__ticks" data-dense={total > DENSE_TICKS || undefined} aria-hidden="true">
        {Array.from({ length: total }, (_, i) => {
          const n = i + 1;
          const kind = n >= from && n <= to ? "today" : inRange(n, prev) || inRange(n, next) ? "near" : undefined;
          return <i key={n} data-k={kind} />;
        })}
      </div>
      {(prev || next) && (
        <div className="lib-td__lab num" aria-hidden="true">
          {prev && (
            <span data-side="prev" style={{ "--at": pct(total - prev.paragraph_to) } as CSSProperties}>
              앞 {span(prev.paragraph_from, prev.paragraph_to)}
            </span>
          )}
          {next && (
            <span data-side="next" style={{ "--at": pct(to) } as CSSProperties}>
              뒤 {span(next.paragraph_from, next.paragraph_to)}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/** readable: 그 권의 원문 읽기가 허용됐는지(서고 목록 scope_full_text). 아니면 "책에서 읽기" 류 버튼을 두지 않는다. */
export function LibraryToday({ readable }: { readable: (volume: string) => boolean }) {
  const today = useAiDailyToday();
  const data = today.data ?? null;
  const { user } = useCurrentUser();
  const progress = useTodayProgress(data);
  const isDawn = useIsDawn(data?.open_date ?? "");
  if (today.isError || !data) return null;
  const state = libraryTodayState(progress, isDawn);
  // "책에서 읽기"는 오늘 구간 첫 말씀이 든 원문 구간으로 바로 간다. 서버가 위치를 못 찾으면(null) 그 권의 처음을 연다
  const start = data.start_chunk_index;
  const bookHref = !readable(data.volume)
    ? null
    : start == null
      ? wordsHref(data.volume)
      : wordsAtHref(data.volume, start);

  if (state === "dawn") {
    return (
      <article className="lib-dawn" aria-label="오늘 훈독">
        <span className="lib-dawn__ic">
          <MoonIcon size={20} weight="fill" aria-hidden="true" />
        </span>
        <span className="lib-dawn__t">
          <b>새 말씀은 새벽 5시에 열려요</b>
          <span>어제 말씀 · {[data.work_title, rangeLabel(data)].filter(Boolean).join(" ")}</span>
        </span>
        {bookHref && (
          <Link className="lib-dawn__go" href={bookHref}>
            책에서 읽기
            <ChevronRight size={16} aria-hidden="true" />
          </Link>
        )}
      </article>
    );
  }

  const date = openDateParts(data.open_date);
  const image = imagesFor(data.images, "s2")[0] ?? imagesFor(data.images, "s3")[0];
  return (
    <article className="lib-td" data-state={state} aria-labelledby="lib-td-t">
      <div className="lib-td__hd">
        <p className="lib-td__where">
          <b>오늘 훈독</b>
          {date && (
            <>
              {" "}
              · {date.day}
              <span className="lib-td__dow"> {date.weekday}</span>
            </>
          )}
        </p>
        {state === "done" ? (
          <span className="lib-td__done">
            <CheckIcon size={16} weight="bold" aria-hidden="true" />
            새김·기도
          </span>
        ) : (
          <StepsMark progress={progress} />
        )}
      </div>
      <div className="lib-td__top">
        <div className="lib-td__txt">
          <h3 id="lib-td-t" className="lib-td__t">
            {data.content.title}
          </h3>
          <p className="lib-td__ks">{data.content.key_sentence}</p>
        </div>
        {image && (
          <figure className="lib-td__pic">
            {/* 관리자가 올린 그림 원본을 작게 잘라 보인다(meditate-flow 와 같이 next/image 를 거치지 않는다) */}
            {/* biome-ignore lint/performance/noImgElement: 위 주석의 이유 */}
            <img
              src={image.url}
              width={image.width}
              height={image.height}
              alt={image.caption ?? ""}
              loading="lazy"
              decoding="async"
            />
            <figcaption>AI가 만든 그림</figcaption>
          </figure>
        )}
      </div>
      <PlaceBand data={data} />
      <div className="lib-td__bot">
        {state === "done" ? (
          <>
            {bookHref && (
              <Link className="btn btn-line" href={bookHref}>
                책에서 앞뒤로 읽기
                <ChevronRight size={18} aria-hidden="true" />
              </Link>
            )}
            {/* 로그인이면 오늘 기록(지난 훈독 하루 보기), 비로그인이면 이 탭의 마침 화면 — 홈 판과 같다 */}
            <Link
              className="btn btn-line lib-td__rec"
              data-solo={!bookHref || undefined}
              href={user ? pastDayHref(data.open_date) : MEDITATE_HREF}
              aria-label="오늘 훈독 기록 보기"
            >
              기록 보기
            </Link>
          </>
        ) : (
          <Link className="btn btn-line" href={MEDITATE_HREF}>
            {state === "doing" ? "이어 하기" : "시작하기"}
            <ChevronRight size={18} aria-hidden="true" />
          </Link>
        )}
      </div>
    </article>
  );
}
