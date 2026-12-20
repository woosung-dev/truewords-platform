"use client";

import { CheckIcon } from "@phosphor-icons/react/dist/ssr/Check";
import { ArrowRight, BookOpen } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { MissionPeople } from "@/features/hoondok/together/components/mission-people";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { weekStartOf } from "../../today";
import { useKstDate } from "../../use-kst-date";
import { useSummary } from "../../use-missions";
import { useGuestTodayLine, useWeeklyBookmark } from "../../weekly/use-weekly";
import { type Progress, STEP_NUMBERS } from "../progress";
import { excerptOf, imagesFor, rangeLabel, STEP_NAMES } from "../text";
import { useAiDailyToday } from "../use-ai-daily";
import { useTodaySession } from "../use-today-progress";

const MEDITATE_HREF = "/meditate";
// "짧게 하기 · 약 3분" — 새김·기도만 하는 짧은 흐름(?short=1)으로 바로 들어간다
const MEDITATE_SHORT_HREF = "/meditate?short=1";
// 화자는 데이터가 없어 고정한다(DB·API 필드를 두지 않는다)
const SPEAKER = "참부모님";

export type HomeHoondokState = "start" | "doing" | "done";

export function homeHoondokState(progress: Progress): HomeHoondokState {
  if (progress.finished) return "done";
  return progress.at > 0 ? "doing" : "start";
}

function Dots({ progress }: { progress: Progress }) {
  return (
    <span className="mission__dots" aria-hidden="true">
      {STEP_NUMBERS.map((s) => (
        <span
          key={s}
          data-s={
            progress.skipped.includes(s)
              ? "skip"
              : progress.completed.includes(s)
                ? "done"
                : progress.at === s
                  ? "now"
                  : "todo"
          }
        />
      ))}
    </span>
  );
}

function Steps({ progress }: { progress: Progress }) {
  return (
    <div className="hd-home__steps">
      <Dots progress={progress} />
      <span className="hd-home__steps-l" aria-hidden="true">
        {STEP_NUMBERS.map((s) => (
          <span key={s}>{STEP_NAMES[s]}</span>
        ))}
      </span>
    </div>
  );
}

/** 진행 중일 때만 한 줄. 시작 전에는 없다 */
function doingMetaOf(progress: Progress, range: string): string | null {
  if (progress.at > 1) return `${STEP_NAMES[progress.at]}부터 이어 해요 · ${range}`;
  if (progress.at === 1) return `새김에서 멈췄어요 · ${range}`;
  return null;
}

/** 오늘 새긴 줄 [가정]. 로그인은 이번 주 엮인 줄(134, 홈 책갈피 한 줄과 같은 캐시)에서, 비로그인은 이 탭 임시본의 첫 밑줄 */
function usePickedLine(openDate: string | undefined): string | null {
  const today = useKstDate();
  const { user, isLoading } = useCurrentUser();
  const userId = user?.id ?? null;
  const server = useWeeklyBookmark(userId, today);
  const guestLine = useGuestTodayLine(!isLoading && !user);
  if (!userId) return guestLine;
  // 탭을 연 채 주가 바뀌면 지난 응답은 쓰지 않는다
  const week = server.data?.this_week.week_start === weekStartOf(today) ? server.data.this_week : undefined;
  return week?.lines.find((line) => line.open_date === openDate)?.text ?? null;
}

export function HomeHoondok() {
  const [shortDate, setShortDate] = useState<string | null>(null);
  const today = useAiDailyToday();
  const data = today.data;
  const { user } = useCurrentUser();
  const { progress, canRecover } = useTodaySession(data);
  const picked = usePickedLine(data?.open_date);
  // 하늘의 오늘 별(home-sky.tsx HomeWeek)과 같은 요약이다. 비로그인은 별이 켜지지 않으니 별 문구도 없다
  const kstDate = useKstDate();
  const { data: summary } = useSummary(Boolean(user));
  const isStarLit = Boolean(summary?.week.find((day) => day.date === kstDate)?.done);
  if (today.isError)
    return (
      <section className="card hd-home" role="alert">
        오늘의 말씀을 불러오지 못했어요. 연결을 확인해 주세요.
      </section>
    );
  if (!data) return null;
  const state = homeHoondokState(progress);
  const doingMeta = doingMetaOf(progress, rangeLabel(data));
  // 이미 시작했다면 저장된 진행을 따른다.
  const short = state === "start" ? shortDate === data.open_date : progress.short;
  const scene =
    state === "done"
      ? [...imagesFor(data.images, "s2"), ...imagesFor(data.images, "s3")].find(
          (image) => image.kind === "scene" && image.url.trim(),
        )
      : undefined;
  const opening = data.content.opening || excerptOf(data.source_paragraphs);
  return (
    <section className="card hd-home" data-state={state} aria-labelledby="hd-home-title">
      <div className="hd-home__top">
        <p className="hd-home__kind">{state === "done" ? "오늘 훈독을 마쳤어요" : "오늘의 훈독"}</p>
        {state === "start" && (
          <fieldset aria-label="훈독 시간" className="hd-home__choice">
            <button type="button" aria-pressed={!short} onClick={() => setShortDate(null)}>
              7분 훈독
            </button>
            <button type="button" aria-pressed={short} onClick={() => setShortDate(data.open_date)}>
              3분 훈독
            </button>
          </fieldset>
        )}
        {state === "done" && (
          <span className="hd-home__chip">
            <CheckIcon size={14} weight="bold" aria-hidden="true" />
            새김·기도
            {isStarLit ? <span> · 오늘의 별이 켜졌어요</span> : null}
          </span>
        )}
      </div>
      <div className="hd-home__sheet">
        {scene && (
          // biome-ignore lint/performance/noImgElement: 훈독 본문과 같은 공개 그림 경로를 사용한다.
          <img
            key={scene.url}
            className="hd-home__scene"
            src={scene.url}
            alt={scene.caption ?? ""}
            onError={(event) => {
              event.currentTarget.hidden = true;
            }}
          />
        )}
        <h2 id="hd-home-title" className="hd-home__topic">
          {data.content.title}
        </h2>
        <p className="hd-home__line">
          <BookOpen size={17} aria-hidden="true" />
          {data.work_title && <span>{data.work_title} · </span>}
          <span>{rangeLabel(data)}</span>
          <span aria-live="polite">· {state === "done" ? SPEAKER : short ? "두 단계 약 3분" : "네 단계 약 7분"}</span>
        </p>
        {state !== "done" && opening && <p className="hd-home__open">{opening}</p>}
        {state === "done" ? (
          picked ? (
            <p className="hd-home__picked">
              <span className="hd-home__picked-k">오늘 새긴 줄</span>
              <span className="md-mark">{picked}</span>
            </p>
          ) : null
        ) : (
          <>
            {doingMeta ? <p className="hd-home__meta">{doingMeta}</p> : null}
            {state === "doing" && <Steps progress={progress} />}
          </>
        )}
      </div>
      <MissionPeople kind="meditate" />
      {canRecover && (
        <aside className="hd-recover">
          <strong>로그인 전에 이 탭에서 마친 훈독이 있어요.</strong>
          <span>내 기록이라면 계정에 간직할 수 있어요.</span>
          <Link href={MEDITATE_HREF}>
            간직 여부 확인하기 <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </aside>
      )}
      <div className="hd-home__foot">
        {state === "done" ? (
          <Link className="btn btn-line hd-home__go" href={MEDITATE_HREF}>
            오늘 기록 보기
          </Link>
        ) : (
          <Link
            className="btn btn-primary hd-home__go"
            href={state === "start" && short ? MEDITATE_SHORT_HREF : MEDITATE_HREF}
          >
            {state === "doing" ? "이어 하기" : short ? "짧게 시작하기" : "훈독 시작하기"}{" "}
            <ArrowRight size={18} aria-hidden="true" />
          </Link>
        )}
        {state === "start" && (
          <span className="hd-home__hint">{short ? "새김 · 기도" : "새김 · 발견 · 적용 · 기도"}</span>
        )}
      </div>
    </section>
  );
}
