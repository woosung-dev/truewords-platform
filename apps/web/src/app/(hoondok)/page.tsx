// SCR-PWA-002 오늘 훈독 (홈) "오늘의 하늘". 비로그인 읽기 + 로그인 시 완료·연속일(Phase 2).
// 위는 KST 시간대 낮은 하늘(날짜 · 한 줄 인사 · 정성 칩, 오른쪽 위 오늘의 별 — 토요일 밤에는 이번 주 별자리 — 와 부엉이), 주인공은 "오늘의 훈독" 판(SCR-PWA-043) 하나다.
// 그 아래 "이번 주 말씀 카드" 한 줄(/bookmark 입구), 오늘의 실천 · 정성 · 말씀 서고로 이어진다.
// 책갈피는 한 주(일요일 시작) 한 장이다. 주일에 지난주가 아직 안 꽂혔으면 한 줄 대신 "정원에 꽂아 두기" 접기 카드가 하늘 바로 아래에 온다.
// 꽂은 직후에는 하늘 아래에 새 이번 주 말씀 카드만 연다(WeekOpenProvider — 이 화면 메모리에만 있다). 카드가 없으면 서고·검색 안내다.
// 설치 권유·알림 제안은 layout 의 하단 안내 자리가 그린다 — 홈은 HomeMissions 가 신호만 보낸다.
import type { Metadata } from "next";
import { loadHero, loadToday } from "@/features/hoondok/api";
import { loadTodayCard } from "@/features/hoondok/cards/api";
import { HomeBoardFallback } from "@/features/hoondok/cards/components/home-board";
import { HomeDawnLine } from "@/features/hoondok/components/home-dawn-line";
import { HomeMissions } from "@/features/hoondok/components/home-missions";
import { HeroProvider, HomeGreeting, HomeWeek } from "@/features/hoondok/components/home-sky";
import { isHoondokCardsEnabled, isHoondokEnabled } from "@/features/hoondok/flag";
import { heroClock } from "@/features/hoondok/hero";
import { OfficialJeongseongLine } from "@/features/hoondok/jeongseong/components/official-home";
import {
  ThemeBookmarkHome,
  ThemeJeongseongChip,
  ThemeJeongseongRow,
} from "@/features/hoondok/jeongseong/components/theme-home";
import { ThemeHomeSheets } from "@/features/hoondok/jeongseong/components/theme-sheets";
import { HomeHoondok } from "@/features/hoondok/meditate/components/home-hoondok";
import { HomePcShelf } from "@/features/hoondok/meditate/components/home-pc-shelf";
import { formatKstDate } from "@/features/hoondok/today";
import { TogetherLine } from "@/features/hoondok/together/components/together-line";
import { WeekOpenProvider } from "@/features/hoondok/weekly/components/week-open";
import { WEB_ORIGIN } from "@/lib/origins";

const preview = {
  title: "훈독",
  description: "하루 3분, 오늘의 말씀을 읽고 마음에 남은 한 줄을 새겨 보세요.",
  images: [
    {
      url: new URL("/hoondok/icons/hoondok-share-v2.png", WEB_ORIGIN).href,
      width: 1200,
      height: 600,
      alt: "오늘의 훈독 — 일곱 별 아래 책에 기대어 잠든 부엉이",
    },
  ],
};

export const metadata: Metadata = isHoondokEnabled()
  ? {
      openGraph: { ...preview, type: "website", siteName: "훈독", locale: "ko_KR" },
      twitter: { ...preview, card: "summary_large_image" },
    }
  : {};

export default async function HoondokHomePage() {
  // 나의 책갈피(PLAN-HD-012)는 플래그 ON 일 때만 부른다. 풀이 비었거나 못 읽으면 오늘의 카드는 없다.
  // 이번 주 장은 클라이언트가 정성 주제·답으로 고르고 계정에 고정한다(ThemeBookmarkHome). 오늘의 카드는 고를 장이 없을 때의 폴백이다.
  const isCardsEnabled = isHoondokCardsEnabled();
  const [today, hero, card] = await Promise.all([loadToday(), loadHero(), isCardsEnabled ? loadTodayCard() : null]);
  const { weekday } = formatKstDate();
  // 요청 시각(KST)의 하늘. 클라이언트는 hydration 뒤 기기 시각으로 다시 고른다(home-sky.tsx useSkySlot)
  const skySlot = heroClock(hero).slot;

  // 이번 주 말씀 카드 → 오늘의 훈독 → 정성 한 줄. 하늘에는 진행 중인 정성 칩("정성 12일째 · 가정을 위해")을 둔다.
  // 정성 주제는 책갈피 고르기에만 쓰고 훈독(모두 같은 편성)은 바꾸지 않는다. 요즘 마음은 홈에 두지 않고 설정에서만 고른다(DEC-PWA-035 D11). 책갈피 플래그가 꺼지면 책갈피 줄 대신 서고 안내다.
  return (
    <section className="home home--jt">
      <HeroProvider initial={hero}>
        <WeekOpenProvider>
          <HomeGreeting serverSlot={skySlot}>
            {/* 칩은 인사 바로 아래 흐름에 두고, 별은 하늘 오른쪽 위 고정 자리에 띄운다 */}
            <ThemeJeongseongChip />
            <HomeWeek today={today} todayWeekday={weekday} serverSlot={skySlot} />
          </HomeGreeting>

          <div className="land-wrap">
            <div className="home__wrap home__ground">
              {/* KST 0~5시에만 — 오늘 말씀이 아직 전날 몫이라는 안내 */}
              <HomeDawnLine />
              {/* 두 칸 묶음은 넓은 화면에서만 칸이 된다(좁은 화면은 display: contents 로 한 줄 흐름 그대로) */}
              <div className="home__grid">
                <div className="home__col home__col--main">
                  <div className="home__daily">
                    <HomeHoondok />
                    <TogetherLine />
                  </div>
                  {/* 공식 정성 한 줄 — 판 바로 아래. 함께하면 사라지고 하늘 칩이 공식 정성으로 바뀐다 */}
                  <OfficialJeongseongLine />
                </div>
                <div className="home__col home__col--side">
                  {isCardsEnabled ? (
                    <ThemeBookmarkHome todayCard={card} serverSlot={skySlot} />
                  ) : (
                    <HomeBoardFallback serverSlot={skySlot} />
                  )}
                  {/* 넓은 화면 C1b 판에서만 "오늘 이어서" 판(오늘의 실천 · 내 정성)이 된다. 좁은 화면은 상자 없이 지금 흐름 그대로다 */}
                  <section className="home__today" aria-labelledby="home-today-title">
                    <h2 className="home__today-title" id="home-today-title">
                      오늘 이어서
                    </h2>
                    <div className="home__practice">
                      <HomeMissions today={today} />
                    </div>
                    <div className="home__slices jt-side">
                      <ThemeJeongseongRow />
                    </div>
                  </section>
                </div>
                {/* 말씀 서고 표지 3권 */}
                <HomePcShelf />
              </div>
            </div>
          </div>
          <ThemeHomeSheets />
        </WeekOpenProvider>
      </HeroProvider>
    </section>
  );
}
