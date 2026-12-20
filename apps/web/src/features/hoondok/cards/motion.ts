// 책갈피 모션 (PLAN-HD-012). 받기·넣기는 봉투 시안 anim-2(②, 2026-12-18), 원문 펼침·다시 꺼내기는 승인 시안 bookmark-final 의 "모션 타이밍" 표.
// 원칙: transform·opacity 만 움직인다. 동작 줄이기 설정이면 받기·넣기는 연출 없이 끝 화면, 나머지는 opacity 페이드 하나로 바꾼다.
// 단계는 데이터(Step[])로 만들고 컴포넌트가 ref 로 요소를 골라 Web Animations API 로 재생한다 — 분기를 테스트할 수 있게.

export type MotionTarget =
  | "envBack" // 봉투 뒤판(받는 순간 무대의 봉투 네 겹은 카드와 앞뒤로 끼워 쌓는다)
  | "envFlapBack" // 덮개 안쪽 면 칸
  | "envPocket" // 앞 주머니
  | "envFlapFront" // 덮개 앞면 칸(하트 봉인)
  | "flapBack" // 덮개 안쪽 면 — 위로 펼쳐진다
  | "flapFront" // 덮개 앞면 — 세워지며 사라진다
  | "card" // 읽기 카드
  | "photo" // 카드 속 사진
  | "ui" // 카드 아래 버튼 묶음
  | "page" // 원문 단락
  | "ribbon" // 원문 왼쪽 리본 끈
  | "underline"; // 원문 밑줄

export type Step = {
  target: MotionTarget;
  keyframes: Keyframe[];
  options: KeyframeAnimationOptions & { duration: number; delay?: number };
};

export const E_OUT = "cubic-bezier(.2,.8,.2,1)";
export const E_POP = "cubic-bezier(.2,.9,.25,1.12)";
export const E_IN = "cubic-bezier(.5,0,.75,.2)";

const fade = (target: MotionTarget, from: number, to: number, duration: number, delay = 0): Step => ({
  target,
  keyframes: [{ opacity: from }, { opacity: to }],
  options: { duration, delay, easing: E_OUT },
});

/** 동작 줄이기 설정. 서버 렌더·matchMedia 없는 환경은 false. */
export function prefersReducedMotion(): boolean {
  try {
    return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/** 스텝 묶음이 끝나는 시각(ms). */
export function totalDuration(steps: readonly Step[]): number {
  return steps.reduce((max, step) => Math.max(max, (step.options.delay ?? 0) + step.options.duration), 0);
}

/** 봉투 네 겹 — 들어올 때·떨어질 때 함께 움직인다 */
const ENVELOPE: readonly MotionTarget[] = ["envBack", "envFlapBack", "envPocket", "envFlapFront"];

/** 카드 자세: 원근 + 세로 이동(px) + 크기 + 앞뒤로 눕힘. 가운데 기준으로 돈다 */
const pose = (y: number, scale: number, tilt: number) =>
  `perspective(900px) translateY(${y}px) scale(${scale}) rotateX(${tilt}deg)`;

/**
 * ② 받는 순간 — 봉투가 열리고 카드가 앞으로 (약 1.6초, 시안 anim-2 시간표).
 * 봉투 등장(0–340) → 덮개 앞면 세움(200–420)·안쪽 면 펼침(420–660) → 카드가 빠져나와 뒤로 살짝 눕고 앞으로(560–1400)
 * → 봉투는 아래로 떨어지며 사라짐(700–1160) → 버튼(1200–1600).
 * 시안의 px(카드 높이 437.5 기준 88·-64)는 카드 높이 비율로 바꿔 화면 폭이 달라도 같은 모양이 되게 한다.
 */
export function receiveSteps({ cardHeight }: { cardHeight: number }): Step[] {
  const inside = pose(cardHeight * 0.2, 0.56, 0);
  const lifted = pose(cardHeight * -0.146, 0.72, 10);
  return [
    ...ENVELOPE.map(
      (target): Step => ({
        target,
        keyframes: [
          { opacity: 0, transform: "translateY(11%) scale(0.96)" },
          { opacity: 1, transform: "none" },
        ],
        options: { duration: 340, easing: E_OUT },
      }),
    ),
    {
      target: "flapFront",
      keyframes: [
        { transform: "perspective(700px) rotateX(0deg)" },
        { transform: "perspective(700px) rotateX(-90deg)" },
      ],
      options: { duration: 220, delay: 200, easing: "cubic-bezier(.5,0,.9,.5)" },
    },
    {
      target: "flapBack",
      keyframes: [
        { transform: "perspective(700px) rotateX(-90deg)" },
        { transform: "perspective(700px) rotateX(0deg)" },
      ],
      options: { duration: 240, delay: 420, easing: "cubic-bezier(.1,.5,.3,1)" },
    },
    // 카드는 300ms 에 봉투 속(주머니 뒤)에서 보이기 시작한다
    { target: "card", keyframes: [{ opacity: 0 }, { opacity: 1 }], options: { duration: 1, delay: 300 } },
    {
      target: "card",
      keyframes: [
        { transform: inside, easing: "cubic-bezier(.33,0,.2,1)" },
        { transform: lifted, offset: 0.45, easing: "cubic-bezier(.3,0,.15,1)" },
        { transform: pose(0, 1, 0) },
      ],
      options: { duration: 840, delay: 560 },
    },
    {
      target: "photo",
      keyframes: [{ transform: "scale(1.1)" }, { transform: "scale(1)" }],
      options: { duration: 1000, delay: 560, easing: E_OUT },
    },
    // 같은 겹에 두 번째 애니메이션이라 앞 구간을 덮지 않게 뒤로만 채운다
    ...ENVELOPE.map(
      (target): Step => ({
        target,
        keyframes: [
          { opacity: 1, transform: "none" },
          { opacity: 0, transform: "translateY(88%)" },
        ],
        options: { duration: 460, delay: 700, easing: "cubic-bezier(.45,0,.8,.4)", fill: "forwards" },
      }),
    ),
    {
      target: "ui",
      keyframes: [
        { opacity: 0, transform: "translateY(10px)" },
        { opacity: 1, transform: "none" },
      ],
      options: { duration: 400, delay: 1200, easing: E_OUT },
    },
  ];
}

/**
 * 역방향: 봉투에 다시 넣기 (약 1.1초, [가정] 시안에 없는 연출이라 받는 순간을 거꾸로 짧게 돌린다).
 * 버튼 사라짐(0–140) → 봉투가 아래에서 올라옴(80–440) → 카드가 뒤로 눕고 봉투 속으로(140–780)
 * → 덮개 안쪽 면 접힘(680–900) → 앞면 닫힘(900–1120).
 */
export function foldSteps({ cardHeight }: { cardHeight: number }): Step[] {
  return [
    fade("ui", 1, 0, 140),
    ...ENVELOPE.map(
      (target): Step => ({
        target,
        keyframes: [
          { opacity: 0, transform: "translateY(88%)" },
          { opacity: 1, transform: "none" },
        ],
        options: { duration: 360, delay: 80, easing: E_OUT },
      }),
    ),
    {
      target: "card",
      keyframes: [
        { transform: pose(0, 1, 0), easing: "cubic-bezier(.5,0,.85,.7)" },
        { transform: pose(cardHeight * -0.146, 0.72, 10), offset: 0.55, easing: "cubic-bezier(.3,0,.2,1)" },
        { transform: pose(cardHeight * 0.2, 0.56, 0) },
      ],
      options: { duration: 640, delay: 140 },
    },
    {
      target: "flapBack",
      keyframes: [
        { transform: "perspective(700px) rotateX(0deg)" },
        { transform: "perspective(700px) rotateX(-90deg)" },
      ],
      options: { duration: 220, delay: 680, easing: E_IN },
    },
    {
      target: "flapFront",
      keyframes: [
        { transform: "perspective(700px) rotateX(-90deg)" },
        { transform: "perspective(700px) rotateX(0deg)" },
      ],
      options: { duration: 220, delay: 900, easing: E_OUT },
    },
  ];
}

/**
 * 원문 펼침 (약 0.9초): 쪽 translateY 16 → 0 + opacity(0–320) → 리본 끈 scaleY 0 → 1(200–620) → 밑줄(560–900).
 * 밑줄은 여러 줄에 걸친 인라인 글자라 scaleX 대신 opacity 로 나타난다(시안과 다른 점).
 */
export function pageSteps(reduced: boolean): Step[] {
  if (reduced) return [fade("page", 0, 1, 300)];
  return [
    {
      target: "page",
      keyframes: [
        { opacity: 0, transform: "translateY(16px)" },
        { opacity: 1, transform: "none" },
      ],
      options: { duration: 320, easing: E_OUT },
    },
    {
      target: "ribbon",
      keyframes: [{ transform: "scaleY(0)" }, { transform: "scaleY(1)" }],
      options: { duration: 420, delay: 200, easing: E_OUT },
    },
    fade("underline", 0, 1, 340, 560),
  ];
}

/** 책갈피 다시 꺼내기 — 원문 쪽: 리본 끈 scaleY 1 → 0 (0–220). 동작 줄이기면 움직임 없이 바로 넘어간다. */
export function pulloutExitSteps(reduced: boolean): Step[] {
  if (reduced) return [];
  return [
    {
      target: "ribbon",
      keyframes: [{ transform: "scaleY(1)" }, { transform: "scaleY(0)" }],
      options: { duration: 220, easing: E_IN },
    },
  ];
}

/** 책갈피 다시 꺼내기 — 읽기 쪽: 카드 translateY 48 → 0 + opacity (0–340), 버튼 페이드(120–360). */
export function pulloutEnterSteps(reduced: boolean): Step[] {
  if (reduced) return [fade("card", 0, 1, 200)];
  return [
    {
      target: "card",
      keyframes: [
        { opacity: 0, transform: "translateY(48px)" },
        { opacity: 1, transform: "none" },
      ],
      options: { duration: 340, easing: E_POP },
    },
    fade("ui", 0, 1, 240, 120),
  ];
}

/** 스텝을 재생하고 끝나면 resolve. animate 가 없는 환경(jsdom·구형)은 기다리지 않고 바로 끝난다. */
export async function playSteps(
  steps: readonly Step[],
  resolve: (target: MotionTarget) => Element | null | undefined,
): Promise<void> {
  const animations: Animation[] = [];
  for (const step of steps) {
    const element = resolve(step.target);
    if (!element || typeof element.animate !== "function") continue;
    animations.push(element.animate(step.keyframes, { fill: "both", ...step.options }));
  }
  if (animations.length === 0) return;
  await Promise.all(animations.map((animation) => animation.finished.catch(() => undefined)));
}

/** 재생이 끝난 요소의 fill 을 걷어 CSS 상태로 돌려 놓는다. */
export function clearAnimations(root: Element | null | undefined): void {
  if (!root || typeof root.getAnimations !== "function") return;
  for (const animation of root.getAnimations({ subtree: true })) animation.cancel();
}
