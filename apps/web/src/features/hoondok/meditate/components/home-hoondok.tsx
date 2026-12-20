"use client";

// 홈의 주인공 "오늘의 훈독" 판 (SCR-PWA-043). 말씀은 AI 훈독 편성(GET /hoondok/ai-daily/today, use-ai-daily.ts 공유 캐시)에서 온다.
// 오늘 공개분이 있을 때만 그린다 — 공개분 없음(쉬는 날)·네트워크 오류·불러오는 중에는 아무것도 없다.
// 진행은 로그인이면 /meditate 와 같은 서버 기록 캐시에서, 비로그인이면 이 탭의 임시본(sessionStorage)에서 읽는다.
// 제목은 원문 책 이름(work_title, 없으면 글 제목), 그 아래 화자 한 줄. 시작 전·진행 중에는 첫 단락 발췌와 네 칸 막대(단계 이름)를 둔다.
// 마친 뒤(progress.finished — /meditate 마침 화면과 같은 기준이고, 마치기는 새김+기도를 해야 된다)에는 막대 대신 머리 줄의 "✓ 새김·기도" 칩과
// (하늘의 오늘 별이 실제로 켜졌을 때만 — 같은 요약(summary) 캐시를 본다 — 칩 뒤에 "· 오늘의 별이 켜졌어요" 를 이어 별의 뜻을 알린다)
// 오늘 새긴 줄(로그인: 이번 주 엮인 줄 중 오늘 것, 비로그인: 이 탭 임시본의 첫 밑줄 [가정])을 둔다. 값이 없으면 그 자리를 그리지 않는다.
// 넓은 화면(≥1024, 시안 C1b sheet)의 시작 전·진행 중 판은 눈썹 "오늘의 훈독" · 글 제목 · "책 이름 · 말씀 구간 · 네 단계 약 7분" · 여는 말로 보이고,
// 시작 전에만 버튼 옆에 "짧게 하기 · 약 3분"을 둔다. 이 줄들은 좁은 화면에서 숨는다(home-meditate.css).
// 버튼은 하나이고 판 너비를 채운다: 시작·이어 하기는 채운 버튼, 마친 뒤 "오늘 기록 보기"는 테두리 버튼이라 마친 판에는 채운 버튼이 없다.
import { CheckIcon } from "@phosphor-icons/react/dist/ssr/Check";
import Link from "next/link";
import { MissionPeople } from "@/features/hoondok/together/components/mission-people";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { weekStartOf } from "../../today";
import { useKstDate } from "../../use-kst-date";
import { useSummary } from "../../use-missions";
import { useGuestTodayLine, useWeeklyBookmark } from "../../weekly/use-weekly";
import { pastDayHref } from "../past";
import { type Progress, STEP_NUMBERS } from "../progress";
import { excerptOf, rangeLabel, STEP_NAMES } from "../text";
import { useAiDailyToday } from "../use-ai-daily";
import { useTodayProgress } from "../use-today-progress";

const MEDITATE_HREF = "/meditate";
// 넓은 화면 판의 "짧게 하기 · 약 3분" — 새김·기도만 하는 짧은 흐름(?short=1)으로 바로 들어간다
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
  const today = useAiDailyToday();
  const data = today.data;
  const { user } = useCurrentUser();
  const progress = useTodayProgress(data);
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
  const excerpt = excerptOf(data.source_paragraphs);
  return (
    <section className="card hd-home" data-state={state} aria-labelledby="hd-home-title">
      <div className="hd-home__top">
        <p className="hd-home__kind">{state === "done" ? "오늘 훈독을 마쳤어요" : "오늘의 훈독 · 네 단계"}</p>
        {state === "done" ? (
          <span className="hd-home__chip">
            <CheckIcon size={14} weight="bold" aria-hidden="true" />
            새김·기도
            {isStarLit ? <span> · 오늘의 별이 켜졌어요</span> : null}
          </span>
        ) : null}
      </div>
      {state === "done" ? null : (
        <div className="hd-home__sheet">
          <p className="hd-home__eyebrow">오늘의 훈독</p>
          {/* 책 이름이 없으면 h2 가 이미 글 제목이라 화면 읽기 프로그램에는 한 번만 읽힌다 */}
          <p className="hd-home__topic" aria-hidden={data.work_title ? undefined : true}>
            {data.content.title}
          </p>
          <p className="hd-home__line">
            {data.work_title ? (
              <>
                <span>{data.work_title}</span>
                <span aria-hidden="true">·</span>
              </>
            ) : null}
            <span className="hd-home__range">{rangeLabel(data)}</span>
            <span aria-hidden="true">·</span>
            <span>네 단계 약 7분</span>
          </p>
          {data.content.opening ? <p className="hd-home__open">{data.content.opening}</p> : null}
        </div>
      )}
      <div className="hd-home__src">
        <h2 className="hd-home__title" id="hd-home-title">
          {data.work_title ?? data.content.title}
        </h2>
        <p className="hd-home__by">{SPEAKER}</p>
      </div>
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
          {excerpt ? <p className="hd-home__q">{excerpt}</p> : null}
          <Steps progress={progress} />
        </>
      )}
      <MissionPeople kind="meditate" />
      <div className="hd-home__foot">
        {state === "done" ? (
          // 로그인이면 오늘 기록(지난 훈독 하루 보기), 비로그인이면 이 탭의 마침 화면
          <Link className="btn btn-line hd-home__go" href={user ? pastDayHref(data.open_date) : MEDITATE_HREF}>
            오늘 기록 보기
          </Link>
        ) : (
          <Link className="btn btn-primary hd-home__go" href={MEDITATE_HREF}>
            {state === "doing" ? "이어 하기" : "훈독 시작하기"}
          </Link>
        )}
        {state === "start" ? (
          <Link className="hd-home__alt" href={MEDITATE_SHORT_HREF}>
            <b>짧게 하기</b> · 약 3분
          </Link>
        ) : null}
      </div>
    </section>
  );
}
