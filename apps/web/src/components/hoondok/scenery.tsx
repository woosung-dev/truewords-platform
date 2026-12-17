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

/** 화면 맨 끝의 눈 풍경 — 소나무 숲·오두막·감나무·울타리 */
export function SceneEnd() {
  return (
    <div className="scene scene--end" aria-hidden="true">
      <svg aria-hidden="true" viewBox="0 0 1280 200" preserveAspectRatio="xMidYMax slice">
        <path className="sc-sh" d="M0 118 C 200 78 420 98 640 92 S 1060 66 1280 106 L1280 200 L0 200Z" />
        <rect className="sc-wood" x="94" y="102.7" width="4.1" height="10.4" />
        <path className="sc-pine2" d="M96 76 L111.1 105 Q96 107.9 80.9 105 Z" />
        <path className="sc-cap" d="M96 76 L102 88.2 Q97.8 85.3 96 89.4 Q93 84.7 89.4 88.8 Z" />
        <path className="sc-pine2" d="M96 63.3 L108.1 91.1 Q96 94 83.9 91.1 Z" />
        <path className="sc-cap" d="M96 63.3 L100.8 75 Q97.4 72.2 96 76.1 Q93.6 71.6 90.7 75.5 Z" />
        <path className="sc-pine2" d="M96 54 L104.7 77.2 Q96 80.1 87.3 77.2 Z" />
        <path className="sc-cap" d="M96 54 L99.5 63.7 Q97 61.4 96 64.7 Q94.3 61 92.2 64.2 Z" />
        <rect className="sc-wood" x="147.4" y="94.2" width="5.2" height="13.3" />
        <path className="sc-pine2" d="M150 60.1 L169.2 97.1 Q150 100.8 130.8 97.1 Z" />
        <path className="sc-cap" d="M150 60.1 L157.7 75.7 Q152.3 72 150 77.1 Q146.2 71.2 141.5 76.4 Z" />
        <path className="sc-pine2" d="M150 43.8 L165.4 79.4 Q150 83.1 134.6 79.4 Z" />
        <path className="sc-cap" d="M150 43.8 L156.2 58.8 Q151.8 55.2 150 60.2 Q146.9 54.5 143.2 59.5 Z" />
        <path className="sc-pine2" d="M150 32 L161.2 61.6 Q150 65.3 138.8 61.6 Z" />
        <path className="sc-cap" d="M150 32 L154.5 44.4 Q151.3 41.5 150 45.6 Q147.8 40.9 145.1 45 Z" />
        <rect className="sc-wood" x="320.2" y="94" width="3.5" height="9" />
        <path className="sc-pine2" d="M322 71 L335 96 Q322 98.5 309 96 Z" />
        <path className="sc-cap" d="M322 71 L327.2 81.5 Q323.6 79 322 82.5 Q319.4 78.5 316.3 82 Z" />
        <path className="sc-pine2" d="M322 60 L332.4 84 Q322 86.5 311.6 84 Z" />
        <path className="sc-cap" d="M322 60 L326.2 70.1 Q323.2 67.7 322 71 Q319.9 67.2 317.4 70.6 Z" />
        <path className="sc-pine2" d="M322 52 L329.5 72 Q322 74.5 314.5 72 Z" />
        <path className="sc-cap" d="M322 52 L325 60.4 Q322.9 58.4 322 61.2 Q320.5 58 318.7 60.8 Z" />
        <rect className="sc-wood" x="1001.8" y="81.8" width="4.5" height="11.5" />
        <path className="sc-pine2" d="M1004 52.3 L1020.6 84.3 Q1004 87.5 987.4 84.3 Z" />
        <path className="sc-cap" d="M1004 52.3 L1010.7 65.8 Q1006 62.6 1004 67 Q1000.7 61.9 996.7 66.4 Z" />
        <path className="sc-pine2" d="M1004 38.2 L1017.3 69 Q1004 72.2 990.7 69 Z" />
        <path className="sc-cap" d="M1004 38.2 L1009.3 51.1 Q1005.6 48.1 1004 52.4 Q1001.3 47.5 998.1 51.8 Z" />
        <path className="sc-pine2" d="M1004 28 L1013.7 53.6 Q1004 56.8 994.3 53.6 Z" />
        <path className="sc-cap" d="M1004 28 L1007.9 38.8 Q1005.2 36.2 1004 39.8 Q1002.1 35.7 999.8 39.3 Z" />
        <rect className="sc-wood" x="1063.1" y="82.6" width="5.9" height="15.1" />
        <path className="sc-pine2" d="M1066 43.9 L1087.8 85.9 Q1066 90.1 1044.2 85.9 Z" />
        <path className="sc-cap" d="M1066 43.9 L1074.7 61.6 Q1068.6 57.4 1066 63.2 Q1061.6 56.5 1056.4 62.4 Z" />
        <path className="sc-pine2" d="M1066 25.4 L1083.5 65.8 Q1066 70 1048.5 65.8 Z" />
        <path className="sc-cap" d="M1066 25.4 L1073 42.4 Q1068.1 38.3 1066 44 Q1062.5 37.5 1058.3 43.2 Z" />
        <path className="sc-pine2" d="M1066 12 L1078.7 45.6 Q1066 49.8 1053.3 45.6 Z" />
        <path className="sc-cap" d="M1066 12 L1071.1 26.1 Q1067.5 22.8 1066 27.5 Q1063.5 22.1 1060.4 26.8 Z" />
        <rect className="sc-wood" x="1188" y="95" width="3.9" height="10.1" />
        <path className="sc-pine2" d="M1190 69.3 L1204.6 97.3 Q1190 100.1 1175.4 97.3 Z" />
        <path className="sc-cap" d="M1190 69.3 L1195.8 81 Q1191.7 78.2 1190 82.2 Q1187.1 77.7 1183.6 81.6 Z" />
        <path className="sc-pine2" d="M1190 57 L1201.6 83.8 Q1190 86.6 1178.4 83.8 Z" />
        <path className="sc-cap" d="M1190 57 L1194.7 68.2 Q1191.4 65.6 1190 69.3 Q1187.7 65 1184.9 68.8 Z" />
        <path className="sc-pine2" d="M1190 48 L1198.4 70.4 Q1190 73.2 1181.6 70.4 Z" />
        <path className="sc-cap" d="M1190 48 L1193.4 57.4 Q1191 55.2 1190 58.3 Q1188.3 54.7 1186.3 57.9 Z" />
        <rect className="sc-wood" x="496.2" y="95.7" width="3.6" height="9.4" />
        <path className="sc-pine2" d="M498 71.8 L511.5 97.8 Q498 100.4 484.5 97.8 Z" />
        <path className="sc-cap" d="M498 71.8 L503.4 82.7 Q499.6 80.1 498 83.7 Q495.3 79.6 492.1 83.2 Z" />
        <path className="sc-pine2" d="M498 60.3 L508.8 85.3 Q498 87.9 487.2 85.3 Z" />
        <path className="sc-cap" d="M498 60.3 L502.3 70.8 Q499.3 68.3 498 71.8 Q495.8 67.8 493.2 71.3 Z" />
        <path className="sc-pine2" d="M498 52 L505.8 72.8 Q498 75.4 490.2 72.8 Z" />
        <path className="sc-cap" d="M498 52 L501.1 60.7 Q498.9 58.7 498 61.6 Q496.4 58.2 494.5 61.2 Z" />
        <rect className="sc-wood" x="797.9" y="86.4" width="4.2" height="10.8" />
        <path className="sc-pine2" d="M800 58.8 L815.6 88.8 Q800 91.8 784.4 88.8 Z" />
        <path className="sc-cap" d="M800 58.8 L806.2 71.4 Q801.9 68.4 800 72.6 Q796.9 67.8 793.1 72 Z" />
        <path className="sc-pine2" d="M800 45.6 L812.5 74.4 Q800 77.4 787.5 74.4 Z" />
        <path className="sc-cap" d="M800 45.6 L805 57.7 Q801.5 54.8 800 58.8 Q797.5 54.2 794.5 58.3 Z" />
        <path className="sc-pine2" d="M800 36 L809 60 Q800 63 791 60 Z" />
        <path className="sc-cap" d="M800 36 L803.6 46.1 Q801.1 43.7 800 47 Q798.2 43.2 796 46.6 Z" />
        <path className="sc-mid" d="M0 146 C 220 112 470 132 660 128 S 1080 150 1280 122 L1280 200 L0 200Z" />
        <g className="sc-cabin">
          <rect className="sc-wood" x="611.7" y="68.9" width="8.4" height="18.9" />
          <rect className="sc-wall" x="566" y="96.2" width="67.2" height="37.8" />
          <path className="sc-wood" d="M559.7 96.2 L599.6 68.9 L639.5 96.2 Z" />
          <path
            className="sc-cap"
            d="M557.6 97.2 L599.6 64.7 L641.6 97.2 Q619.8 89.9 599.6 75.2 Q579.4 89.9 557.6 97.2 Z"
          />
          <rect className="sc-glow" x="570.2" y="99.3" width="27.3" height="27.3" rx="6.3" />
          <rect className="sc-win" x="575.4" y="104.5" width="16.8" height="16.8" rx="1.5" />
          <path className="sc-wood" d="M583.8 104.5 v16.8 M575.4 112.9 h16.8" fill="none" strokeWidth="1.5" />
          <rect className="sc-wood" x="606.3" y="107.5" width="13.7" height="26.5" rx="1.5" />
          <circle className="sc-smoke sc-smoke--1" cx="615.9" cy="62.6" r="5.2" />
          <circle className="sc-smoke sc-smoke--2" cx="621.1" cy="50" r="7.4" />
        </g>
        <g className="sc-tree">
          <path
            className="sc-branch"
            d="M716 136 C714.28 110.2 718.58 98.16 716 79.24 M716 106.76 C703.96 98.16 697.08 93 690.2 79.24 M716.86 98.16 C728.04 91.28 734.92 87.84 743.52 72.36 M700.52 94.72 C695.36 96.44 688.48 96.44 681.6 93 M731.48 89.56 C738.36 91.28 745.24 93 752.12 89.56 M716 84.4 C710.84 75.8 709.12 68.92 705.68 62.04"
          />
          <circle className="sc-fruit" cx="690.2" cy="82.7" r="3.6" />
          <circle className="sc-fruit" cx="743.5" cy="75.8" r="3.6" />
          <circle className="sc-fruit" cx="681.6" cy="96.4" r="3.6" />
          <circle className="sc-fruit" cx="752.1" cy="93" r="3.6" />
          <circle className="sc-fruit" cx="705.7" cy="65.5" r="3.6" />
          <circle className="sc-fruit" cx="722.9" cy="86.1" r="3.6" />
        </g>
        <rect className="sc-wood" x="466.6" y="134.6" width="6.7" height="17.3" />
        <path className="sc-pine" d="M470 90.5 L495 138.5 Q470 143.3 445 138.5 Z" />
        <path className="sc-cap" d="M470 90.5 L480 110.6 Q473 105.8 470 112.6 Q465 104.9 459 111.6 Z" />
        <path className="sc-pine" d="M470 69.4 L490 115.4 Q470 120.2 450 115.4 Z" />
        <path className="sc-cap" d="M470 69.4 L478 88.7 Q472.4 84.1 470 90.6 Q466 83.2 461.2 89.6 Z" />
        <path className="sc-pine" d="M470 54 L484.5 92.4 Q470 97.2 455.5 92.4 Z" />
        <path className="sc-cap" d="M470 54 L475.8 70.1 Q471.7 66.3 470 71.7 Q467.1 65.5 463.6 70.9 Z" />
        <rect className="sc-wood" x="517.8" y="136.1" width="4.3" height="11.2" />
        <path className="sc-pine" d="M520 107.6 L536.1 138.6 Q520 141.7 503.9 138.6 Z" />
        <path className="sc-cap" d="M520 107.6 L526.4 120.6 Q521.9 117.5 520 121.8 Q516.8 116.9 512.9 121.2 Z" />
        <path className="sc-pine" d="M520 93.9 L532.9 123.7 Q520 126.8 507.1 123.7 Z" />
        <path className="sc-cap" d="M520 93.9 L525.2 106.4 Q521.5 103.4 520 107.6 Q517.4 102.8 514.3 107 Z" />
        <path className="sc-pine" d="M520 84 L529.3 108.8 Q520 111.9 510.7 108.8 Z" />
        <path className="sc-cap" d="M520 84 L523.7 94.4 Q521.1 91.9 520 95.4 Q518.1 91.4 515.9 94.9 Z" />
        <rect className="sc-wood" x="839.1" y="138.9" width="5.7" height="14.8" />
        <path className="sc-pine" d="M842 101.2 L863.3 142.2 Q842 146.3 820.7 142.2 Z" />
        <path className="sc-cap" d="M842 101.2 L850.5 118.4 Q844.6 114.3 842 120 Q837.7 113.5 832.6 119.2 Z" />
        <path className="sc-pine" d="M842 83.1 L859.1 122.5 Q842 126.6 824.9 122.5 Z" />
        <path className="sc-cap" d="M842 83.1 L848.8 99.7 Q844 95.7 842 101.2 Q838.6 94.9 834.5 100.4 Z" />
        <path className="sc-pine" d="M842 70 L854.4 102.8 Q842 106.9 829.6 102.8 Z" />
        <path className="sc-cap" d="M842 70 L846.9 83.8 Q843.5 80.5 842 85.1 Q839.5 79.8 836.6 84.4 Z" />
        <rect className="sc-wood" x="228.9" y="135.9" width="6.2" height="15.8" />
        <path className="sc-pine" d="M232 95.4 L254.9 139.4 Q232 143.8 209.1 139.4 Z" />
        <path className="sc-cap" d="M232 95.4 L241.2 113.9 Q234.7 109.5 232 115.7 Q227.4 108.6 221.9 114.8 Z" />
        <path className="sc-pine" d="M232 76.1 L250.3 118.3 Q232 122.7 213.7 118.3 Z" />
        <path className="sc-cap" d="M232 76.1 L239.3 93.8 Q234.2 89.6 232 95.5 Q228.3 88.8 223.9 94.7 Z" />
        <path className="sc-pine" d="M232 62 L245.3 97.2 Q232 101.6 218.7 97.2 Z" />
        <path className="sc-cap" d="M232 62 L237.3 76.8 Q233.6 73.3 232 78.2 Q229.3 72.6 226.2 77.5 Z" />
        <rect className="sc-wood" x="1126.4" y="133.4" width="7.3" height="18.7" />
        <path className="sc-pine" d="M1130 85.5 L1157 137.5 Q1130 142.7 1103 137.5 Z" />
        <path className="sc-cap" d="M1130 85.5 L1140.8 107.4 Q1133.2 102.2 1130 109.4 Q1124.6 101.1 1118.1 108.4 Z" />
        <path className="sc-pine" d="M1130 62.6 L1151.6 112.6 Q1130 117.8 1108.4 112.6 Z" />
        <path className="sc-cap" d="M1130 62.6 L1138.7 83.6 Q1132.6 78.6 1130 85.6 Q1125.7 77.6 1120.5 84.6 Z" />
        <path className="sc-pine" d="M1130 46 L1145.7 87.6 Q1130 92.8 1114.3 87.6 Z" />
        <path className="sc-cap" d="M1130 46 L1136.3 63.5 Q1131.9 59.3 1130 65.1 Q1126.9 58.5 1123.1 64.3 Z" />
        <path className="sc-fence" d="M600 138 H790 M600 145 H790" />
        <rect className="sc-wood" x="598" y="132" width="4" height="20" rx="1" />
        <rect className="sc-cap" x="597" y="130" width="6" height="3" rx="1.5" />
        <rect className="sc-wood" x="620" y="132" width="4" height="20" rx="1" />
        <rect className="sc-cap" x="619" y="130" width="6" height="3" rx="1.5" />
        <rect className="sc-wood" x="642" y="132" width="4" height="20" rx="1" />
        <rect className="sc-cap" x="641" y="130" width="6" height="3" rx="1.5" />
        <rect className="sc-wood" x="664" y="132" width="4" height="20" rx="1" />
        <rect className="sc-cap" x="663" y="130" width="6" height="3" rx="1.5" />
        <rect className="sc-wood" x="686" y="132" width="4" height="20" rx="1" />
        <rect className="sc-cap" x="685" y="130" width="6" height="3" rx="1.5" />
        <rect className="sc-wood" x="708" y="132" width="4" height="20" rx="1" />
        <rect className="sc-cap" x="707" y="130" width="6" height="3" rx="1.5" />
        <rect className="sc-wood" x="730" y="132" width="4" height="20" rx="1" />
        <rect className="sc-cap" x="729" y="130" width="6" height="3" rx="1.5" />
        <rect className="sc-wood" x="752" y="132" width="4" height="20" rx="1" />
        <rect className="sc-cap" x="751" y="130" width="6" height="3" rx="1.5" />
        <rect className="sc-wood" x="774" y="132" width="4" height="20" rx="1" />
        <rect className="sc-cap" x="773" y="130" width="6" height="3" rx="1.5" />
        <path className="sc-front" d="M0 176 C 260 150 500 166 700 162 S 1100 182 1280 158 L1280 200 L0 200Z" />
        <ellipse className="sc-step" cx="540" cy="178" rx="3.4" ry="2" transform="rotate(-20 540 178)" />
        <ellipse className="sc-step" cx="556" cy="184" rx="3.4" ry="2" transform="rotate(15 556 184)" />
        <ellipse className="sc-step" cx="574" cy="178" rx="3.4" ry="2" transform="rotate(-20 574 178)" />
        <ellipse className="sc-step" cx="592" cy="185" rx="3.4" ry="2" transform="rotate(15 592 185)" />
        <ellipse className="sc-step" cx="612" cy="180" rx="3.4" ry="2" transform="rotate(-20 612 180)" />
      </svg>
    </div>
  );
}
