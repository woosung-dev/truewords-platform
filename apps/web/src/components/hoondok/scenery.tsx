// 눈 풍경 그림 (SCR-PWA-002 홈 하늘과 탭 화면 머리 하늘이 함께 쓴다). 장식이라 모두 aria-hidden 이다.
// 색은 시간대별 토큰(--snow-1·--pine·--ridge …)을 CSS 클래스(.sc-*)가 칠한다 — _hoondok/home.css "눈 풍경".
import type { CSSProperties, ReactNode } from "react";
import { FIELD_STARS } from "@/features/hoondok/sky";

const CLOUD_PATH =
  "M22 52 a18 18 0 0 1 4 -35 a26 26 0 0 1 48 -6 a22 22 0 0 1 40 6 a20 20 0 0 1 36 8 a14 14 0 0 1 26 13 a10 10 0 0 1 -4 14 Z";

/** 눈송이 여섯 개 — 자리(--x)·한 바퀴 시간(--d)·크기(--w)·시작 어긋남(--t) */
const FLAKES = [
  ["8%", "19s", "4px", "-3s"],
  ["24%", "26s", "3px", "-11s"],
  ["41%", "22s", "5px", "-17s"],
  ["59%", "28s", "3px", "-6s"],
  ["73%", "21s", "4px", "-13s"],
  ["90%", "25s", "3px", "-9s"],
] as const;

/** 은하수 띠와 잔별. 하늘 바탕과 네 단계 훈독 단계 머리의 낮은 하늘 띠(md-topsky)가 함께 쓴다 */
export function SkyStars() {
  return (
    <>
      <span className="sky__band">
        <span className="sky__band-half" />
        <span className="sky__band-half" />
      </span>
      <span className="sky__stars">
        {FIELD_STARS.map((star) => (
          <i
            key={`${star.left}-${star.top}`}
            className={star.isTwinkle ? "is-twinkle" : undefined}
            style={{ left: star.left, top: star.top, width: star.size, height: star.size, opacity: star.alpha }}
          />
        ))}
      </span>
    </>
  );
}

/**
 * 하늘 바탕: 시간대 그라데이션 네 장 · 은하수 띠 · 잔별 · 구름 · 해무리와 해달 · 눈 · 먼 능선.
 * `.sky[data-sky]` 안에 둔다. children 은 그 위에 얹는 지평선 그림이다.
 */
export function SkyBackdrop({ children }: { children?: ReactNode }) {
  return (
    <div className="sky__bg" aria-hidden="true">
      <span className="sky__layer sky__layer--night" />
      <span className="sky__layer sky__layer--dawn" />
      <span className="sky__layer sky__layer--day" />
      <span className="sky__layer sky__layer--dusk" />
      <SkyStars />
      <span className="sky__clouds">
        {[1, 2, 3].map((n) => (
          <svg aria-hidden="true" key={n} className={`cloud cloud--${n}`} viewBox="0 0 200 60">
            <path d={CLOUD_PATH} />
          </svg>
        ))}
      </span>
      <span className="sky__orb-pos">
        <span className="sky__halo" />
        <span className="sky__orb" />
      </span>
      <span className="sky__snow">
        {FLAKES.map(([x, d, w, t]) => (
          <i key={x} style={{ "--x": x, "--d": d, "--w": w, "--t": t } as CSSProperties} />
        ))}
      </span>
      <svg aria-hidden="true" className="sky__ridge" viewBox="0 0 1280 160" preserveAspectRatio="none">
        <path
          className="sc-ridge"
          d="M0 160 L0 96 L90 62 L150 84 L250 30 L330 78 L400 58 L520 104 L640 70 L720 96 L850 22 L940 74 L1010 52 L1120 98 L1200 60 L1280 90 L1280 160Z"
        />
        <path
          className="sc-ridge-cap"
          d="M250 30 L286 52 L268 50 L256 62 L240 48 L222 56 Z M850 22 L890 48 L868 44 L856 58 L838 42 L816 52 Z M90 62 L112 70 L96 72 L84 80 L70 72 Z M1010 52 L1036 62 L1018 64 L1006 74 L992 62 Z M640 70 L662 78 L646 80 L636 88 L620 78 Z"
        />
      </svg>
      {children}
    </div>
  );
}

/** 지평선 위 먼 오두막과 소나무 — 넓은 화면의 홈 하늘에만 보인다 */
export function SkyCabin() {
  return (
    <svg aria-hidden="true" className="sky__props" viewBox="0 0 300 120">
      <rect className="sc-wood" x="22" y="98.7" width="4.1" height="10.4" />
      <path className="sc-pine2" d="M24 72 L39.1 101 Q24 103.9 8.9 101 Z" />
      <path className="sc-cap" d="M24 72 L30 84.2 Q25.8 81.3 24 85.4 Q21 80.7 17.4 84.8 Z" />
      <path className="sc-pine2" d="M24 59.3 L36.1 87.1 Q24 90 11.9 87.1 Z" />
      <path className="sc-cap" d="M24 59.3 L28.8 71 Q25.4 68.2 24 72.1 Q21.6 67.6 18.7 71.5 Z" />
      <path className="sc-pine2" d="M24 50 L32.7 73.2 Q24 76.1 15.3 73.2 Z" />
      <path className="sc-cap" d="M24 50 L27.5 59.7 Q25 57.4 24 60.7 Q22.3 57 20.2 60.2 Z" />
      <rect className="sc-wood" x="59.1" y="98.6" width="5.9" height="15.1" />
      <path className="sc-pine" d="M62 59.9 L83.8 101.9 Q62 106.1 40.2 101.9 Z" />
      <path className="sc-cap" d="M62 59.9 L70.7 77.6 Q64.6 73.4 62 79.2 Q57.6 72.5 52.4 78.4 Z" />
      <path className="sc-pine" d="M62 41.4 L79.5 81.8 Q62 86 44.5 81.8 Z" />
      <path className="sc-cap" d="M62 41.4 L69 58.4 Q64.1 54.3 62 60 Q58.5 53.5 54.3 59.2 Z" />
      <path className="sc-pine" d="M62 28 L74.7 61.6 Q62 65.8 49.3 61.6 Z" />
      <path className="sc-cap" d="M62 28 L67.1 42.1 Q63.5 38.8 62 43.5 Q59.5 38.1 56.4 42.8 Z" />
      <g className="sc-cabin">
        <rect className="sc-wood" x="144" y="53" width="7.4" height="16.6" />
        <rect className="sc-wall" x="104" y="76.9" width="58.9" height="33.1" />
        <path className="sc-wood" d="M98.5 76.9 L133.4 53 L168.4 76.9 Z" />
        <path
          className="sc-cap"
          d="M96.6 77.9 L133.4 49.3 L170.2 77.9 Q151.1 71.4 133.4 58.5 Q115.8 71.4 96.6 77.9 Z"
        />
        <rect className="sc-glow" x="107.6" y="79.6" width="23.9" height="23.9" rx="5.5" />
        <rect className="sc-win" x="112.2" y="84.2" width="14.7" height="14.7" rx="1.5" />
        <path className="sc-wood" d="M119.6 84.2 v14.7 M112.2 91.5 h14.7" fill="none" strokeWidth="1.3" />
        <rect className="sc-wood" x="139.3" y="86.8" width="12" height="23.2" rx="1.5" />
        <circle className="sc-smoke sc-smoke--1" cx="147.7" cy="47.4" r="4.6" />
        <circle className="sc-smoke sc-smoke--2" cx="152.3" cy="36.4" r="6.4" />
      </g>
      <rect className="sc-wood" x="202.6" y="96.6" width="6.7" height="17.3" />
      <path className="sc-pine" d="M206 52.5 L231 100.5 Q206 105.3 181 100.5 Z" />
      <path className="sc-cap" d="M206 52.5 L216 72.6 Q209 67.8 206 74.6 Q201 66.9 195 73.6 Z" />
      <path className="sc-pine" d="M206 31.4 L226 77.4 Q206 82.2 186 77.4 Z" />
      <path className="sc-cap" d="M206 31.4 L214 50.7 Q208.4 46.1 206 52.6 Q202 45.2 197.2 51.6 Z" />
      <path className="sc-pine" d="M206 16 L220.5 54.4 Q206 59.2 191.5 54.4 Z" />
      <path className="sc-cap" d="M206 16 L211.8 32.1 Q207.7 28.3 206 33.7 Q203.1 27.5 199.6 32.9 Z" />
      <rect className="sc-wood" x="247.9" y="98.4" width="4.2" height="10.8" />
      <path className="sc-pine2" d="M250 70.8 L265.6 100.8 Q250 103.8 234.4 100.8 Z" />
      <path className="sc-cap" d="M250 70.8 L256.2 83.4 Q251.9 80.4 250 84.6 Q246.9 79.8 243.1 84 Z" />
      <path className="sc-pine2" d="M250 57.6 L262.5 86.4 Q250 89.4 237.5 86.4 Z" />
      <path className="sc-cap" d="M250 57.6 L255 69.7 Q251.5 66.8 250 70.8 Q247.5 66.2 244.5 70.3 Z" />
      <path className="sc-pine2" d="M250 48 L259 72 Q250 75 241 72 Z" />
      <path className="sc-cap" d="M250 48 L253.6 58.1 Q251.1 55.7 250 59 Q248.2 55.2 246 58.6 Z" />
    </svg>
  );
}

/** 화면 맨 끝의 흰 눈밭 — 완만한 언덕 한 줄 아래로 흰 바닥이 이어진다. 집·나무는 두지 않는다 */
export function SceneEnd() {
  return (
    <div className="scene scene--end" aria-hidden="true">
      <svg aria-hidden="true" viewBox="0 0 1280 40" preserveAspectRatio="none">
        <path className="sc-front" d="M0 30 C 260 8 500 20 700 18 S 1100 36 1280 12 L1280 40 L0 40Z" />
      </svg>
    </div>
  );
}
