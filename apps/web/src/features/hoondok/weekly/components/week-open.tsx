"use client";

// 주일에 지난주를 정원에 꽂은 직후(시안 s08-1): 하늘 아래에 새 이번 주 말씀 카드만 크게 연다.
// 열림은 이 화면 메모리에만 있다 — 새로고침·다시 들어오면 평일 홈이다. 홈(page.tsx)이 Provider 로 감싸 형제 블록이 같은 값을 본다.
// 꽂는 순간 리본 단 지난주 사진 카드 사본이 줄어들며 엷은 점선 궤적을 따라 "나의 정원" 탭으로 날아가 사라지고, 그동안 토스트를 함께 띄운다.
// 움직임 줄이기면 날지 않고 궤적도 없다.
import type { CardPublic } from "@truewords/api-client-ts/types";
import { Check } from "lucide-react";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { PhotoCard } from "../../cards/components/photo-card";
import { Ribbon } from "../../cards/components/ribbon";
import { ShareToast } from "../../cards/components/share-sheet";
import { type CardBackground, defaultBackground } from "../../cards/look";
import { readCardLook } from "../../cards/storage";
import { useCardReceipt } from "../../cards/use-cards";
import { themeChipLabel } from "../../jeongseong/theme-state";
import {
  WEEK_REASON_GENERAL,
  WEEK_REASON_JEONGSEONG,
  WEEK_REASON_WOVEN,
  type WeeklyBasis,
} from "../../personal/use-personal";
import { weekStartOf } from "../../today";
import { useKstDate } from "../../use-kst-date";
import { weekRangeLabel } from "../format";
import { useWeeklyBookmark } from "../use-weekly";

export const PINNED_TOAST = "정원에 꽂아 두었어요";
const TOAST_MS = 2000;
const FLY_MS = 700;
/** 날아간 카드가 탭에 닿을 때의 너비(px) */
const FLY_END_WIDTH = 58;
/** 탭에 닿기까지(전체의 85%) — 남은 시간은 그 자리에서 사라진다 */
const FLY_ARRIVE = 0.85;
const FLY_EASING = "cubic-bezier(0.4, 0, 0.2, 1)";
/** 곡선을 이만큼 나눠 카드 키프레임으로 쓴다(offset-path 없이 transform 만으로 곡선을 탄다) */
const FLY_SAMPLES = 10;

/** 날아갈 사본: 꽂기 직전 접기 카드 안 사진 카드의 자리 */
export type PinFlyFrom = { card: CardPublic; bg: CardBackground; rect: DOMRect };

type WeekOpenValue = { opened: boolean; open: (from: PinFlyFrom | null) => void; close: () => void };

const WeekOpenContext = createContext<WeekOpenValue>({ opened: false, open: () => {}, close: () => {} });

export function useWeekOpen() {
  return useContext(WeekOpenContext);
}

/** 사진 카드 배경 — 계정·기기에 고른 모양이 있으면 그것, 없으면 /bookmark 와 같은 기본 사진 */
export function cardBackground(cardId: string): CardBackground {
  return readCardLook(cardId)?.bg ?? defaultBackground(cardId);
}

function prefersReducedMotion() {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function WeekOpenProvider({ children }: { children: ReactNode }) {
  const [opened, setOpened] = useState(false);
  const [fly, setFly] = useState<PinFlyFrom | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  const open = useCallback((from: PinFlyFrom | null) => {
    const reduce = prefersReducedMotion();
    setOpened(true);
    // 열린 책갈피가 하늘 바로 아래 오게 맨 위로
    window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
    // 시안처럼 날아가는 카드와 토스트가 함께 보인다
    if (from && !reduce) setFly(from);
    setToast(PINNED_TOAST);
  }, []);
  const close = useCallback(() => setOpened(false), []);
  const landed = useCallback(() => setFly(null), []);

  return (
    <WeekOpenContext.Provider value={{ opened, open, close }}>
      {children}
      {fly ? <PinFly from={fly} onDone={landed} /> : null}
      <ShareToast message={toast} icon={<Check aria-hidden="true" strokeWidth={2.6} />} />
    </WeekOpenContext.Provider>
  );
}

/** 보이는 "나의 정원" 탭(좁은 화면은 아래 탭, 넓은 화면은 위 탭) */
function gardenTabRect(): DOMRect | null {
  for (const tab of document.querySelectorAll<HTMLElement>('.nav__item[href="/garden"]')) {
    const rect = tab.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) return rect;
  }
  return null;
}

/**
 * 날기 시작하는 자리. 꽂으면 접기 카드가 사라지고 그 자리에 이번 주 큰 카드가 열리므로
 * 옛 작은 카드 자리 대신 큰 카드 자리에서 줄어들기 시작한다([가정] 시안 s08-1 에 첫 프레임이 없다). 없으면 옛 자리.
 */
function flyStartRect(fallback: DOMRect): DOMRect {
  const rect = document.querySelector<HTMLElement>(".wk-open__card")?.getBoundingClientRect();
  return rect && rect.width > 0 ? rect : fallback;
}

/** 시작 → 탭 2차 곡선의 조절점: 탭 쪽 옆으로 먼저 나간 뒤 휘어 내려(넓은 화면은 올라)간다 */
function flyControl(sy: number, tx: number, ty: number) {
  return { x: tx, y: sy + (ty - sy) * 0.2 };
}

function PinFly({ from, onDone }: { from: PinFlyFrom; onDone: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const trailRef = useRef<SVGSVGElement>(null);
  const drawRef = useRef<SVGPathElement>(null);
  const maskId = `wk-fly-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const [path, setPath] = useState<string | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const to = gardenTabRect();
    if (!el || !to || typeof el.animate !== "function") {
      onDone();
      return;
    }
    // 큰 카드는 이 렌더와 같은 커밋에 생기므로 그린 뒤(여기)에 재서 첫 프레임 전에 자리를 옮긴다
    const start = flyStartRect(from.rect);
    el.style.left = `${start.left}px`;
    el.style.top = `${start.top}px`;
    el.style.width = `${start.width}px`;
    const sx = start.left + start.width / 2;
    // 사본은 지난주 글 길이만큼 높이가 다를 수 있어 너비를 맞춘 뒤 제 높이로 가운데를 잡는다
    const sy = start.top + el.offsetHeight / 2;
    const tx = to.left + to.width / 2;
    const ty = to.top + to.height / 2;
    const c = flyControl(sy, tx, ty);
    const endScale = FLY_END_WIDTH / start.width;
    // 2차 베지어 위 점들을 키프레임으로 — 카드 가운데가 궤적을 따라간다
    const frames: Keyframe[] = [];
    let last = "none";
    for (let i = 0; i <= FLY_SAMPLES; i++) {
      const t = i / FLY_SAMPLES;
      const u = 1 - t;
      const x = u * u * sx + 2 * u * t * c.x + t * t * tx - sx;
      const y = u * u * sy + 2 * u * t * c.y + t * t * ty - sy;
      last = `translate(${x}px, ${y}px) rotate(${8 * t}deg) scale(${1 + (endScale - 1) * t})`;
      frames.push({ transform: last, opacity: 1 - 0.08 * t, offset: t * FLY_ARRIVE });
    }
    frames.push({ transform: last, opacity: 0 });
    const animation = el.animate(frames, { duration: FLY_MS, easing: FLY_EASING, fill: "forwards" });
    animation.onfinish = onDone;
    setPath(`M${sx} ${sy} Q${c.x} ${c.y} ${tx} ${ty}`);
    return () => animation.cancel();
  }, [from, onDone]);
  // 궤적: 카드와 같은 시간·곡선으로 그려지고(가림 막의 stroke-dashoffset), 닿을 즈음 엷어지며 사라진다
  useLayoutEffect(() => {
    const trail = trailRef.current;
    const draw = drawRef.current;
    if (!path || !trail || !draw || typeof trail.animate !== "function") return;
    const animations = [
      draw.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0, offset: FLY_ARRIVE }, { strokeDashoffset: 0 }], {
        duration: FLY_MS,
        easing: FLY_EASING,
        fill: "forwards",
      }),
      trail.animate([{ opacity: 1 }, { opacity: 1, offset: 0.6 }, { opacity: 0 }], {
        duration: FLY_MS,
        fill: "forwards",
      }),
    ];
    return () => {
      for (const animation of animations) animation.cancel();
    };
  }, [path]);
  return (
    <>
      {path ? (
        <svg ref={trailRef} className="wk-fly-trail" aria-hidden="true">
          <mask id={maskId} maskUnits="userSpaceOnUse" x="0" y="0" width="100%" height="100%">
            <path ref={drawRef} d={path} className="wk-fly-trail__draw" pathLength={1} />
          </mask>
          <path d={path} className="wk-fly-trail__dots" mask={`url(#${maskId})`} />
        </svg>
      ) : null}
      <div
        ref={ref}
        className="wk-fly"
        style={{ left: from.rect.left, top: from.rect.top, width: from.rect.width }}
        aria-hidden="true"
      >
        <div className="wk-fly__card">
          <PhotoCard card={from.card} bg={from.bg} isDecorative />
        </div>
        <Ribbon className="wk-fly__rib" />
      </div>
    </>
  );
}

/**
 * 열린 책갈피 아래 이유 한 줄. 정성 주제로 고른 장은 주제 이름(칩 글자)을 넣어 말하고,
 * 마지막 이름이 "~위해"로 끝나면 "드리는 정성"으로 잇는다. 이름을 모르면 기존 문장을 쓴다.
 */
export function weekOpenReason(basis: WeeklyBasis | "legacy", labels: readonly string[]): string {
  if (basis === "woven") return WEEK_REASON_WOVEN;
  if (basis !== "jeongseong") return WEEK_REASON_GENERAL;
  const names = labels.map(themeChipLabel);
  const last = names.at(-1);
  if (!last) return WEEK_REASON_JEONGSEONG;
  const joined = names.join(" · ");
  return last.endsWith("위해") ? `${joined} 드리는 정성에 맞춰 골랐어요` : `${joined} 정성에 맞춰 골랐어요`;
}

/**
 * 꽂은 직후 하늘 아래 블록. card 는 홈과 같은 이번 주 장(useThemeHomeCard), undefined 면 아직 고르는 중이다.
 * 이유 줄의 종류는 계정 이번 주 행(134)의 basis 로 본다 — 꽂은 뒤 기기가 이번 주 장을 넣기 전에는 비워 둔다.
 */
export function WeekOpen({ card, labels }: { card: CardPublic | undefined; labels: readonly string[] }) {
  const titleId = useId();
  const { close } = useWeekOpen();
  const today = useKstDate();
  const { user } = useCurrentUser();
  const server = useWeeklyBookmark(user?.id ?? null, today);
  const weekStart = weekStartOf(today);
  const thisWeek = server.data?.this_week.week_start === weekStart ? server.data.this_week : undefined;
  // 꽂은 뒤 화면에 실제로 열린 장도 상세 화면과 같은 기준으로 한 주에 한 번 받는다.
  const { isReceived, isResolved, markReceived } = useCardReceipt(card?.id ?? null);
  const recorded = useRef<string | null>(null);
  useEffect(() => {
    if (!card || !user || !isResolved || isReceived) return;
    const key = JSON.stringify([user.id, today, card.id]);
    if (recorded.current === key) return;
    recorded.current = key;
    markReceived(card.id);
  }, [card, user, today, isReceived, isResolved, markReceived]);
  const basis = card && thisWeek?.card?.id === card.id ? thisWeek.basis : null;
  return (
    <section className="wk-open" aria-labelledby={titleId}>
      <h2 className="wk-open__k" id={titleId}>
        이번 주 말씀 카드 <span>{weekRangeLabel(weekStart)}</span>
      </h2>
      {card ? (
        <PhotoCard card={card} bg={cardBackground(card.id)} label="이번 주 말씀 카드" className="wk-open__card" />
      ) : (
        <div className="wk-open__card wk-open__card--wait" aria-busy="true" />
      )}
      {basis ? <p className="wk-open__why">{weekOpenReason(basis, labels)}</p> : null}
      <button type="button" className="btn btn-line wk-open__go" onClick={close}>
        오늘 훈독으로
      </button>
    </section>
  );
}
