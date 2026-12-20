"use client";

// SCR-PWA-023 /bookmark — 받는 순간 → 읽기 (PLAN-HD-012).
// 오늘 처음이면 봉투가 열리고 카드가 빠져나와 앞으로 온다(약 1.6초, 1회, 봉투 ②). 이미 받은 날·동작 줄이기는 모션 없이 바로 읽기.
// 받기 기록: 비로그인은 이 기기(localStorage KST 날짜 키), 로그인은 receive(049) — use-cards.ts.
// 버튼: 보내기(사진 카드 시트) · 모음에 담기(로그인) 한 줄, 그 아래 엮인 줄(below), 맨 아래 봉투에 다시 넣기(역방향 모션 뒤 서고 원문).
// 펼친 말씀은 사진 카드(시안 p4)다. 바탕은 카드마다 정해진 사진이고 보내기에서 바꿀 수 있다.
import { PaperPlaneTiltIcon } from "@phosphor-icons/react/dist/ssr/PaperPlaneTilt";
import { BookOpen } from "lucide-react";
import { useRouter } from "next/navigation";
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CardPublic } from "../api";
import { defaultBackground } from "../look";
import {
  clearAnimations,
  foldSteps,
  type MotionTarget,
  playSteps,
  prefersReducedMotion,
  pulloutEnterSteps,
  receiveSteps,
} from "../motion";
import { cardWordsHref } from "../share";
import { useCardReceipt } from "../use-cards";
import { useCollectionAdd } from "./collection-sheet";
import { PhotoCard } from "./photo-card";
import { HeartIcon } from "./ribbon";
import { useShareFlow } from "./share-sheet";

type Phase = "wait" | "moment" | "read" | "fold";

export function BookmarkScreen({
  card,
  today,
  from,
  below,
}: {
  card: CardPublic;
  today: string;
  from?: string;
  /** 보내기 줄 아래에 둘 내용(이번 주 엮인 줄). 같은 칼럼·버튼 묶음 안에 둬서 폭과 나타나는 모션을 맞춘다 */
  below?: ReactNode;
}) {
  const router = useRouter();
  const { isReceived, isResolved, markReceived, userId } = useCardReceipt(card.id);
  const share = useShareFlow(userId);
  const collect = useCollectionAdd(card.id, userId);
  const [phase, setPhase] = useState<Phase>("wait");

  const els = useRef<Partial<Record<MotionTarget, HTMLElement | null>>>({});
  // 모션 대상마다 ref 콜백을 한 번만 만든다(렌더마다 새 콜백이면 React 가 null→요소로 다시 붙인다).
  const [bind] = useState(() => {
    const callbacks = new Map<MotionTarget, (element: HTMLElement | null) => void>();
    return (target: MotionTarget) => {
      let callback = callbacks.get(target);
      if (!callback) {
        callback = (element) => {
          els.current[target] = element;
        };
        callbacks.set(target, callback);
      }
      return callback;
    };
  });
  const stageRef = useRef<HTMLDivElement>(null);
  // 사진은 카드 속 img 라 따로 ref 를 받지 않고 찾는다(책 색 바탕이면 없어서 건너뛴다)
  const resolve = useCallback(
    (target: MotionTarget) => (target === "photo" ? els.current.card?.querySelector(".pc__img") : els.current[target]),
    [],
  );

  // 1) 받음 판정이 끝나면 한 번만 단계를 정한다 (판정 전에는 카드를 보이지 않는다)
  const decided = useRef(false);
  useEffect(() => {
    if (decided.current || !isResolved) return;
    decided.current = true;
    if (!isReceived) markReceived(card.id);
    // 비동기 받음 판정 뒤 한 번만 정한다. markReceived 가 isReceived 를 바로 바꿔 렌더 파생으로는 모션 여부를 지킬 수 없다.
    // 동작 줄이기면 봉투 연출 없이 끝 화면(읽기)으로 바로 간다
    setPhase(isReceived || prefersReducedMotion() ? "read" : "moment");
  }, [isResolved, isReceived, markReceived, card.id]);

  // 2) 받는 순간 재생 (레이아웃이 그려진 뒤 카드 높이를 재서 봉투 속 자리를 비율로 잡는다)
  useLayoutEffect(() => {
    if (phase !== "moment") return;
    const cardEl = els.current.card;
    if (!cardEl) {
      setPhase("read");
      return;
    }
    const steps = receiveSteps({ cardHeight: cardEl.offsetHeight });
    let isCancelled = false;
    void playSteps(steps, resolve).then(() => {
      if (isCancelled) return;
      setPhase("read");
    });
    return () => {
      isCancelled = true;
    };
  }, [phase, resolve]);

  // 읽기로 넘어오면 모션 fill 을 걷어 CSS 상태로 둔다. 원문에서 "다시 꺼내기" 로 왔으면 카드가 아래에서 올라온다.
  const hasPulledOut = useRef(false);
  useLayoutEffect(() => {
    if (phase !== "read") return;
    clearAnimations(stageRef.current);
    if (from === "words" && !hasPulledOut.current) {
      hasPulledOut.current = true;
      void playSteps(pulloutEnterSteps(prefersReducedMotion()), resolve).then(() => clearAnimations(stageRef.current));
    }
  }, [phase, from, resolve]);

  // 3) 봉투에 다시 넣기: 역방향 모션(약 1.1초) 뒤 서고 원문으로. 동작 줄이기면 바로 간다
  useLayoutEffect(() => {
    if (phase !== "fold") return;
    const cardEl = els.current.card;
    const href = cardWordsHref(card);
    if (!cardEl || prefersReducedMotion()) {
      router.push(href);
      return;
    }
    void playSteps(foldSteps({ cardHeight: cardEl.offsetHeight }), resolve).then(() => router.push(href));
  }, [phase, card, resolve, router]);

  const isMomentShown = phase === "moment" || phase === "fold";
  const className = ["bmk", `bmk--${phase}`].join(" ");
  return (
    <section className={`col ${className}`} data-from={from === "meditate" ? "meditate" : undefined}>
      <div className="bmk-stage" ref={stageRef}>
        <PhotoCard
          card={card}
          bg={defaultBackground(card.id)}
          label="이번 주 말씀 카드"
          className="bmk-card"
          refs={{ card: bind("card") }}
        />
        {/* 봉투 네 겹은 카드와 앞뒤로 끼워 쌓는다: 뒤판 < 덮개 안쪽 < 카드 < 주머니 < 덮개 앞.
            그래서 감싸는 .bmk-moment 는 쌓임 맥락을 만들지 않는다(z-index·opacity·transform 없음) */}
        <div className="bmk-moment" aria-hidden="true" hidden={!isMomentShown}>
          <div className="bmk-env bmk-env--back" ref={bind("envBack")}>
            <div className="bmk-env__back" />
          </div>
          <div className="bmk-env bmk-env--flap-back" ref={bind("envFlapBack")}>
            <div className="bmk-env__flap-back" ref={bind("flapBack")} />
          </div>
          <div className="bmk-env bmk-env--pocket" ref={bind("envPocket")}>
            <div className="bmk-env__pocket" />
          </div>
          <div className="bmk-env bmk-env--flap" ref={bind("envFlapFront")}>
            <div className="bmk-env__flap" ref={bind("flapFront")}>
              <span className="bmk-env__seal">
                <HeartIcon />
              </span>
            </div>
          </div>
        </div>
      </div>
      <div className="bmk-actions" ref={bind("ui")}>
        {/* 모음에 담기는 로그인에서만 보인다. 없으면 보내기가 한 줄을 다 쓴다 */}
        <div className="bmk-send">
          <button className="btn btn-line" type="button" onClick={() => share.open(card)}>
            <PaperPlaneTiltIcon size={20} aria-hidden="true" />
            보내기
          </button>
          {collect.isShown && (
            <button
              className="btn btn-line"
              type="button"
              aria-pressed={collect.isSaved}
              disabled={!collect.isReady}
              onClick={collect.open}
            >
              {collect.isSaved ? "담았어요" : "모음에 담기"}
            </button>
          )}
        </div>
        {collect.isSaved && collect.label && <p className="bmk-saved">{collect.label}</p>}
        {below}
        {/* 원문이 닫힌 책이면 원문 화면이 404 라 버튼을 두지 않는다. 엮인 줄이 첫 화면에 보이도록 맨 아래에 둔다 */}
        {card.can_read_full_text && (
          <button
            className="pc-cta bmk-fold"
            type="button"
            disabled={phase !== "read"}
            onClick={() => setPhase("fold")}
          >
            <span>
              봉투에 다시 넣기
              <small>앞뒤 문맥을 원문에서 읽어요</small>
            </span>
            <span className="pc-cta__ic" aria-hidden="true">
              <BookOpen size={22} />
            </span>
          </button>
        )}
      </div>
      {share.view}
      {collect.view}
    </section>
  );
}
