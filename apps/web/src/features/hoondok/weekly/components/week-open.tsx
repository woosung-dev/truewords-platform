"use client";

// 주일에 지난주를 정원에 꽂은 직후(시안 s08-1): 하늘 아래에 새 이번 주 책갈피만 크게 연다.
// 열림은 이 화면 메모리에만 있다 — 새로고침·다시 들어오면 평일 홈이다. 홈(page.tsx)이 Provider 로 감싸 형제 블록이 같은 값을 본다.
// 꽂는 순간 지난주 사진 카드 사본이 줄어들며 "나의 정원" 탭으로 날아가 사라지고, 그동안 토스트를 함께 띄운다. 움직임 줄이기면 날지 않는다.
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
import { ShareToast } from "../../cards/components/share-sheet";
import { type CardBackground, defaultBackground } from "../../cards/look";
import { readCardLook } from "../../cards/storage";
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

function PinFly({ from, onDone }: { from: PinFlyFrom; onDone: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const to = gardenTabRect();
    if (!el || !to || typeof el.animate !== "function") {
      onDone();
      return;
    }
    const dx = to.left + to.width / 2 - (from.rect.left + from.rect.width / 2);
    const dy = to.top + to.height / 2 - (from.rect.top + from.rect.height / 2);
    const end = `translate(${dx}px, ${dy}px) rotate(8deg) scale(${FLY_END_WIDTH / from.rect.width})`;
    const animation = el.animate(
      [
        { transform: "none", opacity: 1 },
        { transform: end, opacity: 0.92, offset: 0.85 },
        { transform: end, opacity: 0 },
      ],
      { duration: FLY_MS, easing: "cubic-bezier(0.4, 0, 0.2, 1)", fill: "forwards" },
    );
    animation.onfinish = onDone;
    return () => animation.cancel();
  }, [from, onDone]);
  return (
    <div
      ref={ref}
      className="wk-fly"
      style={{ left: from.rect.left, top: from.rect.top, width: from.rect.width }}
      aria-hidden="true"
    >
      <PhotoCard card={from.card} bg={from.bg} isDecorative />
    </div>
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
  const basis = card && thisWeek?.card?.id === card.id ? thisWeek.basis : null;
  return (
    <section className="wk-open" aria-labelledby={titleId}>
      <h2 className="wk-open__k" id={titleId}>
        이번 주 책갈피 <span>{weekRangeLabel(weekStart)}</span>
      </h2>
      {card ? (
        <PhotoCard card={card} bg={cardBackground(card.id)} label="이번 주 책갈피 카드" className="wk-open__card" />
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
