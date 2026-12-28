"use client";

// 홈 "오늘의 하늘" (SCR-PWA-002). 위쪽이 KST 시간대(새벽·낮·저녁·밤)에 따라 바뀌는 낮은 하늘이고, 왼쪽에 날짜·한 줄 인사·정성 칩,
// 오른쪽 위 고정 자리에 오늘의 별(토요일 밤에는 이번 주 별자리), 오른쪽 아래에 시간대 부엉이(SKY_OWL)가 있다.
// 책갈피가 없는 날의 대체 판(cards/components/home-board.tsx)도 같은 SKY_OWL·useSkySlot 으로 부엉이를 그린다.
// 편성이 없거나 그림을 못 읽으면 그라데이션 네 장(opacity 전환)과 잔별·해달(transform), 구름·눈·능선이다(components/hoondok/scenery.tsx).
// 시간대: 서버가 요청 시각(KST)으로 고른 값을 serverSlot 으로 받아 hydration 은 그 값으로 하고, 직후 이 기기 시각으로 다시 본다
// (useSyncExternalStore 의 서버 스냅숏). 경계 시각에 서버·기기가 달라도 불일치 경고 없이 하늘만 한 번 바뀐다.
import { useQuery } from "@tanstack/react-query";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import {
  DialogSheet,
  HoondokButton,
  HoondokMascot,
  type MascotPose,
  SkyBackdrop,
  SkyCabin,
  WeekConstellation,
} from "@/components/hoondok";
import { pickGreeting, visitOn } from "@/features/hoondok/greeting";
import { useEffectiveToday } from "@/features/hoondok/jeongseong/use-effective-today";
import { useNoticeState } from "@/features/hoondok/notice/notice-store";
import type { SkySlot } from "@/features/hoondok/sky";
import type { TodayResponse } from "@/features/hoondok/today";
import { useKstDate } from "@/features/hoondok/use-kst-date";
import { useSummary } from "@/features/hoondok/use-missions";
import { lineDateLabel } from "@/features/hoondok/weekly/format";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { safeLocalStorage } from "@/lib/safe-storage";
import { HOONDOK_API_BASE, hoondokRequest } from "../api-client";
import { type HeroSchedule, heroClock, validHero } from "../hero";

/** 시간대별 부엉이. 시각으로만 고른다 — 완료·연속일에 따라 바꾸지 않는다(보상 연출 금지 DEC-PWA-019). cheer 는 쓰지 않고 밤은 잠든 rest(시안 s06) */
export const SKY_OWL: Record<SkySlot, MascotPose> = { dawn: "welcome", day: "welcome", dusk: "rest", night: "rest" };

const HeroContext = createContext<HeroSchedule | null>(null);

export function HeroProvider({ initial, children }: { initial: HeroSchedule | null; children: ReactNode }) {
  const day = useKstDate();
  const { data } = useQuery({
    queryKey: ["hoondok", "hero", day],
    queryFn: async () => {
      const result = await hoondokRequest<unknown>("/hoondok/hero/today");
      if (!validHero(result) || result.day !== day) throw new Error("홈 배경 편성을 확인할 수 없습니다");
      return result;
    },
    initialData: initial?.day === day ? initial : undefined,
    staleTime: 60_000,
    refetchInterval: 300_000,
    refetchOnWindowFocus: "always",
    retry: 1,
  });
  return <HeroContext.Provider value={data?.day === day ? data : null}>{children}</HeroContext.Provider>;
}

function subscribeSlot(onChange: () => void, hero: HeroSchedule | null) {
  let timer: ReturnType<typeof setTimeout>;
  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      onChange();
      schedule();
    }, heroClock(hero).delay + 50);
  };
  const refresh = () => {
    onChange();
    schedule();
  };
  schedule();
  window.addEventListener("focus", refresh);
  document.addEventListener("visibilitychange", refresh);
  return () => {
    clearTimeout(timer);
    window.removeEventListener("focus", refresh);
    document.removeEventListener("visibilitychange", refresh);
  };
}

/** 지금 KST 시간대. hydration 동안은 서버가 고른 값이고, 열어 둔 화면은 경계 시각·복귀 때 다시 고른다 */
export function useSkySlot(serverSlot: SkySlot): SkySlot {
  const hero = useContext(HeroContext);
  const subscribe = useCallback((notify: () => void) => subscribeSlot(notify, hero), [hero]);
  return useSyncExternalStore(
    subscribe,
    () => heroClock(hero).slot,
    () => serverSlot,
  );
}

/** 이 기기에서 홈을 마지막으로 연 서비스 하루(greeting.ts visitOn 형식). `hoondok:` 접두라 로그아웃 때 함께 지워진다 */
const LAST_HOME_VISIT_KEY = "hoondok:home-visit";

function readLastHomeVisit(): string | null {
  try {
    return safeLocalStorage()?.getItem(LAST_HOME_VISIT_KEY) ?? null;
  } catch {
    return null;
  }
}

const subscribeNothing = () => () => {};

/**
 * 오늘이 며칠 만에 돌아온 날인지. 기기 저장소로만 알 수 있어 hydration 동안은 false(서버와 같은 문장)이고, 마운트 뒤에 바로잡는다.
 * 방문 기록은 effect 에서 오늘로 바꾸고, 같은 날에는 첫 방문의 판정을 그대로 남겨 다시 열어도 돌아온 날 문장이다.
 */
function useReturningDay(date: string): boolean {
  const isReturning = useSyncExternalStore(
    subscribeNothing,
    () => visitOn(readLastHomeVisit(), date).isReturning,
    () => false,
  );
  useEffect(() => {
    try {
      safeLocalStorage()?.setItem(LAST_HOME_VISIT_KEY, visitOn(readLastHomeVisit(), date).next);
    } catch {
      // 저장소를 못 쓰면 늘 첫 방문으로 본다
    }
  }, [date]);
  return isReturning;
}

/** 인사 문장에 적힌 화면별 줄바꿈 자리(greeting.ts)를 <br> 로 바꾼다. "\n" 은 CSS(pre-line)가 끊는다 */
function greetingNodes(text: string): ReactNode {
  if (!text.includes("{")) return text;
  const nodes: ReactNode[] = [];
  let offset = 0;
  for (const part of text.split(/(\{m\}|\{pc\})/)) {
    if (part === "{m}" || part === "{pc}") nodes.push(<br key={offset} data-on={part === "{m}" ? "m" : "pc"} />);
    else if (part) nodes.push(part);
    offset += part.length;
  }
  return nodes;
}

/**
 * 히어로 하늘 + 인사. 이 화면에서 가장 큰 글자다. 날짜 · 인사(시간대 기본 문장은 두 줄)뿐이고 이름 인사 줄은 두지 않는다(D13 — 하늘 안 글자는 칩 하나까지).
 * children 은 인사 바로 아래 정성 칩과 오른쪽 위 고정 자리의 별(HomeWeek)이다. 부엉이는 시간대 자세만 쓴다(완료·연속일로 바꾸지 않는다).
 */
export function HomeGreeting({ serverSlot, children }: { serverSlot: SkySlot; children?: ReactNode }) {
  const slot = useSkySlot(serverSlot);
  const date = useKstDate();
  const hero = useContext(HeroContext);
  const image = hero?.periods.find((p) => p.slot === slot)?.image;
  const [failed, setFailed] = useState<string>();
  const painted = image && failed !== image;
  const isReturning = useReturningDay(date);
  // 오늘 훈독을 마쳤는지는 홈 실천(home-missions.tsx)이 하단 안내 자리에 보내는 신호를 그대로 읽는다 — 판정을 두 곳에 두지 않는다.
  // 신호는 마운트 뒤에야 걸리고 서버 스냅숏은 비어 있어 hydration 동안은 마치기 전 문장이다
  const { signal } = useNoticeState();
  const isDone = signal?.placement === "home" && signal.isReadDone;
  // 토요일 밤이면 별자리 옆에 맞춘 짧은 한 줄 문장 — HomeWeek 의 별자리와 같은 판정(홈 배경 편성의 밤 시간대)이다
  const isClosingNight = slot === "night";
  const greeting = pickGreeting(slot, date, { isReturning, isDone, isClosingNight });
  // 처음 그린 문장(서버 렌더와 같다)에서 바뀔 때만 짧게 나타난다 — 첫 그림은 움직이지 않는다(움직임 줄이기면 hoondok.css 가 끈다)
  const [firstGreeting] = useState(greeting);
  return (
    <div className="sky sky--home" data-sky={slot} data-painted={painted ? "" : undefined}>
      {painted ? (
        <div className="sky__bg sky__painting" aria-hidden="true">
          {/* biome-ignore lint/performance/noImgElement: 이미 WebP로 제공되는 동일 출처 프록시 그림 */}
          <img
            key={image}
            ref={(node) => {
              // 서버 HTML의 이미지 요청이 hydration 전에 이미 실패하면 onError가 오지 않는다.
              if (node?.complete && !node.naturalWidth) setFailed(image);
            }}
            src={`${HOONDOK_API_BASE}/hoondok/hero/images/${image}`}
            alt=""
            fetchPriority="high"
            onError={() => setFailed(image)}
          />
        </div>
      ) : (
        <SkyBackdrop>
          <svg aria-hidden="true" className="sky__horizon" viewBox="0 0 1280 132" preserveAspectRatio="none">
            <path className="sky__far" d="M0 64 C 180 26 400 30 620 60 S 1040 92 1280 46 L 1280 132 L 0 132 Z" />
            <path className="sky__near" d="M0 104 C 260 80 520 84 760 104 S 1120 122 1280 98 L 1280 132 L 0 132 Z" />
          </svg>
          <SkyCabin />
        </SkyBackdrop>
      )}
      <div className="home__wrap sky__in">
        <div className="sky__tx">
          <p className="sky__date">{lineDateLabel(date)}</p>
          <p key={greeting} className="sky__greet" data-swap={greeting === firstGreeting ? undefined : ""}>
            {greetingNodes(greeting)}
          </p>
        </div>
        {children}
        <span className="sky__owl" aria-hidden="true">
          <HoondokMascot pose={SKY_OWL[slot]} size={120} motion="none" isLarge />
        </span>
      </div>
    </div>
  );
}

/** 토요일 밤에만 이번 주 별자리를 그린다. "토요일 밤" 은 서비스 하루가 토요일인 날의 해 진 뒤 밤 시간대다(일요일 05시 전까지) */
export const SATURDAY = 6;

/** 오늘 별이 켜지는 연출을 이미 본 서비스 날짜(기기 저장소). `hoondok:` 접두라 로그아웃 때 함께 지워진다 */
const STAR_LIT_KEY = "hoondok:star-lit";
/** 켜지는 연출 길이 — home-meditate.css hoondok-star-bloom 보다 조금 길게 잡고 표시를 거둔다 */
const STAR_LIGHTING_MS = 1_400;

/**
 * 오늘 별이 처음 켜진 것을 이 기기에서 처음 볼 때 한 번만 true(짧은 빛 번짐 연출). 같은 서비스 하루에는 다시 하지 않는다.
 * 움직임 줄이기 설정이면 날짜만 남기고 연출 없이 바로 켜진 별이다. 저장소를 못 쓰면 연출하지 않는다(매번 반복되지 않게).
 */
function useStarLighting(isLit: boolean, date: string): boolean {
  const [isLighting, setIsLighting] = useState(false);
  useEffect(() => {
    if (!isLit) return;
    try {
      if (window.localStorage.getItem(STAR_LIT_KEY) === date) return;
      window.localStorage.setItem(STAR_LIT_KEY, date);
    } catch {
      return;
    }
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    // biome-ignore lint/nursery/useReactCompiler: 기기 저장소를 읽고 쓴 결과로 한 번만 켜는 외부 상태 동기화(날짜 표시가 다시 켜기를 막는다)
    setIsLighting(true);
    // 정리 함수로 타이머를 지우지 않는다 — 개발 모드의 effect 두 번 실행에서 두 번째는 날짜 표시로 돌아가 연출이 남아야 한다
    setTimeout(() => setIsLighting(false), STAR_LIGHTING_MS);
  }, [isLit, date]);
  return isLighting;
}

/** 별을 누르면 여는 작은 설명 시트. 숫자·합계·연속일·빈 칸은 말하지 않는다(DEC-PWA-034·019). 제목은 지금 보이는 별(토요일 밤엔 별자리)을 따른다 */
function StarSheet({
  isSignedIn,
  isWeekShown,
  onClose,
}: {
  isSignedIn: boolean;
  isWeekShown: boolean;
  onClose: () => void;
}) {
  return (
    <DialogSheet title={isWeekShown ? "이번 주 별자리" : "오늘의 별"} onClose={onClose}>
      <p className="star-sheet__p">
        오늘 훈독이나 말씀 읽기를 마치면 하루에 별 하나가 켜져요. 토요일 밤에는 이번 주 켜진 별이 별자리로 이어져요.
      </p>
      {/* 별은 계정 기록(summary)으로만 켜진다 — 비로그인에게 켜지지 않는 이유를 한 줄 덧붙인다 [가정] */}
      {isSignedIn ? null : <p className="star-sheet__p">별은 로그인한 계정에 기록돼요.</p>}
      <div className="js-close__cta">
        <HoondokButton variant="line" onClick={onClose}>
          닫기
        </HoondokButton>
      </div>
    </DialogSheet>
  );
}

/**
 * 하늘 오른쪽 위 고정 자리의 별 — 평소에는 오늘의 별 하나, 토요일 밤에는 이번 주 켠 별만 이은 작은 별자리.
 * 제목은 보조기기용으로만 남긴다(시안에는 별만 있다). summary(API-HD-004)의 week 그대로이고 날수는 말하지 않는다.
 * 별 자리 전체를 덮는 투명 버튼을 누르면 별의 뜻을 짧게 알려 주는 시트가 열린다(별 자체는 목록이라 버튼 안에 넣지 않는다).
 * 오늘 별이 처음 켜진 것을 이 기기에서 처음 볼 때 한 번 빛이 번진다(data-lighting).
 */
export function HomeWeek({
  today,
  todayWeekday,
  serverSlot,
}: {
  today: TodayResponse;
  todayWeekday: number;
  serverSlot: SkySlot;
}) {
  const effective = useEffectiveToday(today);
  // hydration 동안은 서버가 고른 시간대로 어림하고(토요일 05시~새벽은 직후 기기 시각으로 바로잡힌다), 그 뒤에는 기기 시각으로 본다
  const isClosingNight = useSkySlot(serverSlot) === "night";
  const { user } = useCurrentUser();
  const { data: summary } = useSummary(Boolean(user));
  const weekday =
    effective.date === today.date ? todayWeekday : new Date(`${effective.date}T12:00:00+09:00`).getUTCDay();
  const isWeekShown = weekday === SATURDAY && isClosingNight;
  const doneByDay = summary?.week.map((day) => day.done) ?? [];
  const isLighting = useStarLighting(Boolean(doneByDay[weekday]), effective.date);
  const [isExplaining, setIsExplaining] = useState(false);
  return (
    <div className="sky-week" data-week={isWeekShown ? "" : undefined} data-lighting={isLighting ? "" : undefined}>
      <h2 className="sr-only">{isWeekShown ? "이번 주 별자리" : "오늘의 별"}</h2>
      <WeekConstellation todayWeekday={weekday} doneByDay={doneByDay} isWeekShown={isWeekShown} />
      <button
        type="button"
        className="sky-week__tap"
        aria-label={isWeekShown ? "이번 주 별자리 설명" : "오늘의 별 설명"}
        aria-haspopup="dialog"
        onClick={() => setIsExplaining(true)}
      />
      {isExplaining ? (
        <StarSheet isSignedIn={Boolean(user)} isWeekShown={isWeekShown} onClose={() => setIsExplaining(false)} />
      ) : null}
    </div>
  );
}
