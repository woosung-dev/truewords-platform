"use client";

// SCR-PWA-022 홈 "오늘의 책갈피" 판. 하늘 지평선에 걸친 홈의 주인공 판으로, 오늘 꽂힌 책갈피를 그 자리에서 꺼낸다.
// 꺼내기 전에는 책 이름과 날짜만 보인다 — 본문·출처는 DOM 에 넣지 않는다. 꺼내면 종이가 들리며 가로형 사진 카드로 바뀌고
// (lift 모션, transform·opacity·filter 만), 카드 아래 "이 문장에서 이어 읽기" 가 원문 자리로, "한 사람에게 보내기" 가 건네기로 이어 준다. 오늘 이미 꺼냈으면 모션 없이 연 상태다.
// 판 아래 52px 줄이 "나의 책갈피" 책장 입구다. 비로그인도 꺼낼 수 있고, 줄만 로그인 안내로 바뀐다.
// 받은 화면(/c/)의 "나도 오늘의 한 장 꺼내기"는 /?pull=1 로 온다 — 아직 안 꺼냈으면 판으로 스크롤해 한 번 꺼내 준다.
import { ArrowRightIcon } from "@phosphor-icons/react/dist/ssr/ArrowRight";
import { ArrowUpIcon } from "@phosphor-icons/react/dist/ssr/ArrowUp";
import { BooksIcon } from "@phosphor-icons/react/dist/ssr/Books";
import { CheckIcon } from "@phosphor-icons/react/dist/ssr/Check";
import { MagnifyingGlassIcon } from "@phosphor-icons/react/dist/ssr/MagnifyingGlass";
import { PaperPlaneTiltIcon } from "@phosphor-icons/react/dist/ssr/PaperPlaneTilt";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { type ReactNode, type RefObject, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { preload } from "react-dom";
import { HoondokMascot } from "@/components/hoondok";
import { SKY_OWL, useSkySlot } from "@/features/hoondok/components/home-sky";
import type { SkySlot } from "@/features/hoondok/sky";
import { onboardingHref } from "@/features/identity/gate";
import { useCurrentUser } from "@/features/identity/use-current-user";
import type { CardPublic } from "../api";
import { defaultBackground } from "../look";
import { prefersReducedMotion } from "../motion";
import { cardWordsHref } from "../share";
import { useCardReceipt, useMyCards } from "../use-cards";
import { bookName } from "./book";
import { useCollectionAdd } from "./collection-sheet";
import { PhotoCard } from "./photo-card";
import { useShareFlow } from "./share-sheet";

const EXPO = "cubic-bezier(.16,1,.3,1)";
const SPRING = "cubic-bezier(.34,1.45,.64,1)";
/** 준비(종이 들림) 시간. 이 뒤에 카드로 바꾼다 */
const PREP_MS = 240;

type Phase = "idle" | "prep" | "lift";

type Motion = {
  list: Animation[];
  timers: ReturnType<typeof setTimeout>[];
  isReduced: boolean;
  h0: number;
  from: DOMRect | null;
};

/** fill 기본값 both. animate 가 없는 환경(jsdom)에서는 아무것도 하지 않는다 */
function play(
  list: Animation[],
  el: Element | null | undefined,
  keyframes: Keyframe[],
  options: KeyframeAnimationOptions,
) {
  if (!el || typeof el.animate !== "function") return;
  list.push(el.animate(keyframes, { fill: "both", ...options }));
}

/** 가운데 기준 FLIP: from 사각형에서 to 사각형으로 */
function centerFlip(from: DOMRect, to: DOMRect): string {
  const dx = from.left + from.width / 2 - (to.left + to.width / 2);
  const dy = from.top + from.height / 2 - (to.top + to.height / 2);
  return `translate(${dx}px, ${dy}px) scale(${from.width / to.width}, ${from.height / to.height})`;
}

/** 판 위에 앉은 부엉이. 책갈피를 꺼낸 판에서만 heart 포즈다 */
function BoardOwl({ serverSlot, isOpen = false }: { serverSlot: SkySlot; isOpen?: boolean }) {
  const slot = useSkySlot(serverSlot);
  return (
    <span className="home-board__owl">
      <span className="home-board__owl-shadow" />
      <HoondokMascot pose={isOpen ? "heart" : SKY_OWL[slot]} size={96} isLarge />
    </span>
  );
}

/** 판 아래 책장 줄. 로그인 사용자는 나의 책갈피로, 비로그인은 로그인 안내로 간다. 장수는 서버 값이 온 뒤에만 말한다 */
function ShelfRow({ isIn }: { isIn: boolean }) {
  const { user, isLoading } = useCurrentUser();
  const received = useMyCards("received", user?.id ?? null);
  if (isLoading) return <span className="home-board__shelf home-board__shelf--wait" aria-hidden="true" />;
  const spines = (
    <span className="home-board__sps" aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
      <b />
    </span>
  );
  const nub = (
    <span className="home-board__shelf-nub" aria-hidden="true">
      <ArrowRightIcon size={16} />
    </span>
  );
  if (!user)
    return (
      <Link className="home-board__shelf" href={onboardingHref("/")} data-row="">
        {spines}
        <span className="home-board__shelf-t">로그인하고 책갈피 모아 두기</span>
        {nub}
      </Link>
    );
  const count = received.data?.items.length;
  return (
    <Link className="home-board__shelf" href="/bookmarks" data-row="">
      {spines}
      <span className="home-board__shelf-t">
        <b>
          나의 책갈피
          {count !== undefined && (
            <>
              {" "}
              <span className={`home-board__shelf-n${isIn ? " is-in" : ""}`}>{count}</span>장
            </>
          )}
        </b>{" "}
        <span>· 모두 보기</span>
      </span>
      {nub}
    </Link>
  );
}

/**
 * ?pull=1 로 왔을 때 한 번만 처리한다. 아직 꺼내지 않았으면 판으로 스크롤하고 꺼내며, 이미 꺼냈으면 아무것도 하지 않는다.
 * 어느 쪽이든 주소에서 pull 만 지운다(다른 쿼리는 둔다). 판이 그려진 뒤(받음 판정 뒤)에만 붙는다.
 */
function PullFromLink({
  isReceived,
  onPull,
  targetRef,
}: {
  isReceived: boolean;
  onPull: () => void;
  targetRef: RefObject<HTMLElement | null>;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const isHandled = useRef(false);
  useEffect(() => {
    if (isHandled.current) return;
    isHandled.current = true;
    if (!isReceived) {
      targetRef.current?.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "center" });
      onPull();
    }
    const rest = new URLSearchParams(searchParams.toString());
    rest.delete("pull");
    const query = rest.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }, [isReceived, onPull, targetRef, router, pathname, searchParams]);
  return null;
}

/** 판이 아직 무엇을 그릴지 모를 때(서버·hydration·받음 판정 전)의 정적 자리. 닫힌 판과 같은 높이를 지킨다 */
export function HomeBoardSkeleton({ serverSlot, title }: { serverSlot: SkySlot; title?: string }) {
  return (
    <section
      className="home-board"
      data-state="loading"
      aria-busy="true"
      aria-label={`${title ?? "오늘의 책갈피"}를 불러오는 중`}
    >
      <BoardOwl serverSlot={serverSlot} />
      <div className="home-board__core">
        {/* 방향 C(정성 = 책갈피의 기간)는 알약 대신 제목을 둔다 */}
        {title ? (
          <div className="jt-head">
            <span className="home-board__title jt-head__title">{title}</span>
          </div>
        ) : (
          <span className="home-board__kick">오늘의 책갈피</span>
        )}
        <p className="home-board__title" aria-hidden="true">
          <span className="home-board__skel" />
        </p>
        <p className="home-board__lede" aria-hidden="true">
          <span className="home-board__skel home-board__skel--short" />
        </p>
        <div className="home-board__pocket" aria-hidden="true">
          <div className="home-board__pages" />
        </div>
        <span className="home-board__pull home-board__pull--wait" aria-hidden="true" />
        <span className="home-board__shelf home-board__shelf--wait" aria-hidden="true" />
      </div>
    </section>
  );
}

// 판의 사진은 고정 그림이다. 판은 hydration 뒤에야 사진을 그려 브라우저가 늦게 발견하므로,
// 서버 HTML 의 head 에 preload 링크를 넣어 먼저 받게 한다(서버 컴포넌트의 preload 는 RSC 힌트로만 가서 HTML 에 안 박힌다).
const HOME_PHOTO_SRC = "/hoondok/photos/home-morning-field.webp";

export function HomePhotoPreload() {
  preload(HOME_PHOTO_SRC, { as: "image" });
  return null;
}

/** 카드가 없는 날(기능 꺼짐·오늘 카드 없음): 서고·검색으로 안내한다 */
export function HomeBoardFallback({ serverSlot }: { serverSlot: SkySlot }) {
  const kickId = useId();
  return (
    <section className="home-board" data-state="fallback" aria-labelledby={kickId}>
      <BoardOwl serverSlot={serverSlot} />
      <div className="home-board__core">
        <h2 className="home-board__kick" id={kickId}>
          말씀 서고
        </h2>
        <p className="home-board__title">말씀 서고에서 골라 읽어요</p>
        <p className="home-board__lede">읽고 싶은 말씀을 직접 골라 읽을 수 있어요.</p>
        <Link className="btn btn-primary home-board__go" href="/library">
          서고에서 고르기
          <span className="home-board__nub" aria-hidden="true">
            <BooksIcon size={20} />
          </span>
        </Link>
        <Link className="btn btn-ghost home-board__go home-board__go--2" href="/search">
          말씀 검색
          <span className="home-board__nub" aria-hidden="true">
            <MagnifyingGlassIcon size={18} />
          </span>
        </Link>
      </div>
    </section>
  );
}

/**
 * 방향 C 머리(NEXT_PUBLIC_HOONDOK_JEONGSEONG_THEME). 있으면 "오늘의 책갈피" 알약과 닫힌 판 제목·안내 대신
 * 제목 + 배지("나에게") + 까닭 한 줄(+ 내가 쓴 한 줄)을 판 맨 위에 두고, 열어도 그대로 둔다. 없으면 지금 판 그대로다.
 */
export type BoardTheme = {
  title: string;
  badge: string;
  why: ReactNode;
  /** 정성 한 줄. 비면 그리지 않는다 */
  vow?: ReactNode;
  /** jeong = 정성 중 책 표지 색 */
  tone?: "jeong";
  /** 꺼내기·연 카드 아래(책장 줄 위)에 덧붙일 줄 — 마지막 날 맺기 */
  after?: ReactNode;
};

export function HomeBookmarkBoard({
  card,
  dateLabel,
  serverSlot,
  footer,
  theme,
}: {
  card: CardPublic;
  dateLabel: string;
  serverSlot: SkySlot;
  /** 닫힌 판 맨 아래 맞춤 줄(까닭·바꾸기 또는 고르기). 연 판에서는 그리지 않는다 */
  footer?: ReactNode;
  theme?: BoardTheme;
}) {
  const kickId = useId();
  const { isReceived, isResolved, markReceived, userId } = useCardReceipt(card.id);
  const share = useShareFlow(userId);
  // 모음에 담기는 로그인한 사람만 — 비로그인은 아래 책장 줄이 로그인 안내를 맡는다
  const collect = useCollectionAdd(card.id, userId);
  // markReceived 는 기기 기록을 바로 써서 isReceived 가 즉시 바뀐다 — 모션 순서는 판이 따로 쥔다
  const [phase, setPhase] = useState<Phase>("idle");
  const coreRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const motion = useRef<Motion>({ list: [], timers: [], isReduced: true, h0: 0, from: null });
  const sectionRef = useRef<HTMLElement>(null);
  // 테스트처럼 라우터 문맥이 없으면 null 이다 — 그때는 pull 을 보지 않는다
  const isPullAsked = useSearchParams()?.get("pull") === "1";

  const view =
    phase === "lift" ? "open" : phase === "prep" ? "closed" : !isResolved ? "loading" : isReceived ? "open" : "closed";

  function stopMotion() {
    const m = motion.current;
    for (const timer of m.timers) clearTimeout(timer);
    for (const animation of m.list) animation.cancel();
    m.timers = [];
    m.list = [];
  }

  // 화면을 떠나면 남은 타이머·모션을 걷는다
  // biome-ignore lint/correctness/useExhaustiveDependencies: 언마운트 때 한 번만 정리한다. stopMotion 은 ref 만 만지는 함수라 넣으면 렌더마다 모션이 취소된다
  useEffect(() => () => stopMotion(), []);

  function pull() {
    if (phase !== "idle") return;
    markReceived(card.id);
    const m = motion.current;
    const core = coreRef.current;
    if (!core || typeof core.animate !== "function" || prefersReducedMotion()) {
      m.isReduced = true;
      setPhase("lift");
      return;
    }
    m.isReduced = false;
    setPhase("prep");
    // 1) 준비: 글·버튼은 비켜 주고 종이는 살짝 들린다
    for (const el of core.querySelectorAll("[data-prep]"))
      play(m.list, el, [{ opacity: 1 }, { opacity: 0 }], { duration: PREP_MS - 40, easing: "ease-out" });
    const slip = core.querySelector("[data-slip]");
    play(m.list, slip, [{ transform: "none" }, { transform: "translateY(-18px) scale(1.03)" }], {
      duration: PREP_MS,
      easing: SPRING,
    });
    m.timers.push(
      setTimeout(() => {
        m.from = slip?.getBoundingClientRect() ?? null;
        m.h0 = core.offsetHeight;
        setPhase("lift");
      }, PREP_MS),
    );
  }

  // 2) 카드로 바뀐 직후(그리기 전) 새 자리를 재고 모션을 건다
  // biome-ignore lint/correctness/useExhaustiveDependencies: phase 가 lift 로 바뀔 때만 모션을 건다. stopMotion 은 ref 만 만지므로 넣으면 렌더마다 모션이 다시 걸린다
  useLayoutEffect(() => {
    if (phase !== "lift") return;
    const m = motion.current;
    const core = coreRef.current;
    const frame = frameRef.current;
    frame?.focus({ preventScroll: true });
    if (!core || !frame) return;
    const rise = [...core.querySelectorAll("[data-cta]"), core.querySelector("[data-row]")];
    if (m.isReduced) {
      for (const el of [frame, ...rise]) play(m.list, el, [{ opacity: 0 }, { opacity: 1 }], { duration: 200 });
      m.timers.push(setTimeout(stopMotion, 260));
      return;
    }
    const h1 = core.offsetHeight;
    if (h1 !== m.h0) {
      core.style.overflow = "hidden";
      play(m.list, core, [{ height: `${m.h0}px` }, { height: `${h1}px` }], {
        duration: 620,
        easing: EXPO,
        fill: "none",
      });
    }
    play(m.list, core.querySelector("[data-kick]"), [{ opacity: 0 }, { opacity: 1 }], {
      duration: 300,
      delay: 300,
      easing: "ease-out",
    });
    const to = frame.getBoundingClientRect();
    if (m.from)
      play(
        m.list,
        frame,
        [
          { transform: centerFlip(m.from, to), borderRadius: "12px" },
          { transform: "none", borderRadius: "16px" },
        ],
        { duration: 680, easing: EXPO },
      );
    const q = (selector: string) => frame.querySelector(selector);
    play(m.list, q(".pc-frame__paper"), [{ opacity: 1 }, { opacity: 0 }], {
      duration: 360,
      delay: 90,
      easing: "ease-out",
    });
    play(
      m.list,
      q(".pc__img"),
      [
        { transform: "scale(1.22)", filter: "blur(14px) saturate(.7)" },
        { transform: "none", filter: "none" },
      ],
      { duration: 1000, easing: EXPO },
    );
    play(
      m.list,
      q(".pc__quote"),
      [
        { opacity: 0, transform: "translateY(8px)" },
        { opacity: 1, transform: "none" },
      ],
      { duration: 420, delay: 260, easing: EXPO },
    );
    // 사진 카드는 낱말을 나누지 않는다 — 본문을 한 덩이로 띄우고, 끝 시각만 낱말 수로 잡는다
    play(
      m.list,
      q(".pc__text"),
      [
        { opacity: 0, transform: "translateY(.45em)", filter: "blur(4px)" },
        { opacity: 1, transform: "none", filter: "none" },
      ],
      { duration: 460, delay: 300, easing: EXPO },
    );
    const wordCount = (q(".pc__text")?.textContent ?? "").trim().split(/\s+/).length;
    const textEnd = 300 + wordCount * 26;
    play(m.list, q(".pc__foot"), [{ opacity: 0 }, { opacity: 1 }], {
      duration: 360,
      delay: textEnd,
      easing: "ease-out",
    });
    for (const [index, el] of rise.entries())
      play(
        m.list,
        el,
        [
          { opacity: 0, transform: "translateY(10px)" },
          { opacity: 1, transform: "none" },
        ],
        { duration: 420, delay: 420 + index * 60, easing: EXPO },
      );
    // 시계가 멈춘 환경(백그라운드 탭)에서도 최종 모양이 남도록 fill 을 걷는다
    m.timers.push(
      setTimeout(
        () => {
          stopMotion();
          core.style.overflow = "";
        },
        Math.max(1400, textEnd + 800),
      ),
    );
  }, [phase]);

  if (view === "loading") return <HomeBoardSkeleton serverSlot={serverSlot} />;
  return (
    <section className="home-board" data-state={view} aria-labelledby={kickId} ref={sectionRef}>
      {isPullAsked && <PullFromLink isReceived={isReceived} onPull={pull} targetRef={sectionRef} />}
      <BoardOwl serverSlot={serverSlot} isOpen={view === "open"} />
      <div className="home-board__core" ref={coreRef}>
        {theme ? (
          <div className="jt-head" data-kick="" data-prep="">
            <div className="jt-head__row">
              <h2 className="home-board__title jt-head__title" id={kickId}>
                {theme.title}
              </h2>
              <span className="badge badge--accent">{theme.badge}</span>
            </div>
            <p className="jt-head__why">{theme.why}</p>
            {theme.vow}
          </div>
        ) : (
          <h2 className="home-board__kick" id={kickId} data-kick="" data-prep="">
            오늘의 책갈피
          </h2>
        )}
        {view === "closed" ? (
          <>
            {!theme && (
              <>
                <p className="home-board__title" data-prep="">
                  새 책갈피가 한 장 꽂혀 있어요
                </p>
                <p className="home-board__lede" data-prep="">
                  {card.can_read_full_text
                    ? "꺼내면 이 문장이 있는 원문 자리로 바로 들어가요."
                    : "꺼내면 오늘 고른 한 문장을 읽어요."}
                </p>
              </>
            )}
            {/* 책 표지에 끈 달린 사진 책갈피가 꽂힌 모습. 사진은 고정 그림이다 — 카드의 배경·본문을 미리 드러내지 않는다 */}
            <div className="home-board__pocket bkp" aria-hidden="true" data-book={theme?.tone}>
              <span className="bkp__light" />
              <div className="home-board__slip" data-slip="">
                {/* biome-ignore lint/performance/noImgElement: 크기를 맞춘 public 정적 자산. /_next/image 는 SW 오프라인 대체·CSS 크기를 바꾼다 */}
                <img className="bkp__photo" src={HOME_PHOTO_SRC} alt="" decoding="async" fetchPriority="high" />
                <span className="bkp__slipshade" />
                <span className="home-board__ribbon" />
              </div>
              <div className="home-board__pages" />
              <div className="bkp__cover">
                <svg aria-hidden="true" className="bkp__frame" viewBox="0 0 300 96" preserveAspectRatio="none">
                  <rect x="8" y="8" width="284" height="80" rx="3" />
                  <rect x="12.5" y="12.5" width="275" height="71" rx="2" />
                </svg>
                <svg aria-hidden="true" className="bkp__emblem" viewBox="0 0 60 68">
                  <path d="M16 42a14 14 0 0 1 28 0Z" />
                  <path d="M30 20v5M17 26l3.4 3.6M43 26l-3.4 3.6M11 38h4.5M44.5 38H49M13 46h34" />
                </svg>
              </div>
              <p className="home-board__note" data-prep="">
                <span>{bookName(card)}에서 고른 한 장</span>
                <span>{dateLabel}</span>
              </p>
            </div>
            <button
              className="btn btn-primary home-board__pull"
              type="button"
              aria-label="오늘의 책갈피 꺼내기"
              onClick={pull}
              data-prep=""
            >
              꺼내기
              <span className="home-board__nub" aria-hidden="true">
                <ArrowUpIcon size={20} />
              </span>
            </button>
            {footer && (
              <div className="home-board__foot" data-prep="">
                {footer}
              </div>
            )}
          </>
        ) : (
          <>
            {!theme && <p className="home-board__title">오늘 꺼낸 한 장</p>}
            <div className="home-board__pk">
              {/* biome-ignore lint/a11y/useSemanticElements: fieldset 은 기본 테두리·여백·min-width 가 생겨 배치가 바뀌므로 div 에 묶음 역할과 이름만 준다 */}
              <div className="pc-frame" ref={frameRef} tabIndex={-1} role="group" aria-label="꺼낸 오늘의 책갈피">
                <PhotoCard
                  card={card}
                  bg={defaultBackground(card.id)}
                  className="pc--wide"
                  label="오늘의 책갈피 카드"
                />
                <span className="pc-frame__paper" aria-hidden="true" />
              </div>
              {/* 원문이 닫힌 책이면 원문 화면이 404 라 연결을 두지 않는다 */}
              {card.can_read_full_text && (
                <Link className="btn btn-primary home-board__go" href={cardWordsHref(card)} data-cta="">
                  이 문장에서 이어 읽기
                  <span className="home-board__nub" aria-hidden="true">
                    <ArrowRightIcon size={20} />
                  </span>
                </Link>
              )}
              {!collect.isShown ? (
                <button
                  className="btn btn-line home-board__go home-board__go--2"
                  type="button"
                  onClick={() => share.open(card)}
                  data-cta=""
                >
                  한 사람에게 보내기
                  <span className="home-board__nub" aria-hidden="true">
                    <PaperPlaneTiltIcon size={18} />
                  </span>
                </button>
              ) : (
                // 로그인: 보내기·모음에 담기를 나란히(D-5). 좁은 판이라 둥근 아이콘 자리를 빼고 글만 둔다
                <div className="home-board__duo" data-cta="">
                  <button
                    className="btn btn-line home-board__go home-board__go--2"
                    type="button"
                    onClick={() => share.open(card)}
                  >
                    한 사람에게 보내기
                  </button>
                  <button
                    className="btn btn-line home-board__go home-board__go--2"
                    type="button"
                    aria-pressed={collect.isSaved}
                    disabled={!collect.isReady}
                    onClick={collect.open}
                  >
                    {collect.isSaved && <CheckIcon size={18} aria-hidden="true" />}
                    {collect.isSaved ? "담았어요" : "모음에 담기"}
                  </button>
                </div>
              )}
              {collect.isSaved && collect.label && (
                <p className="home-board__saved">
                  {collect.label}.{" "}
                  <button type="button" className="home-board__change" onClick={collect.open}>
                    모음 바꾸기
                  </button>
                </p>
              )}
            </div>
          </>
        )}
        {theme?.after}
        <ShelfRow isIn={phase !== "idle"} />
      </div>
      {share.view}
      {collect.view}
    </section>
  );
}
