// SCR-PWA-002 오늘 훈독 (홈) "오늘의 하늘". 비로그인 읽기 + 로그인 시 완료·연속일(Phase 2).
// 위는 KST 시간대 하늘(인사 · 오늘의 별, 토요일 밤에는 이번 주 별자리), 주인공은 "오늘의 훈독" 판(SCR-PWA-043) 하나다.
// 그 아래 "이번 주 책갈피" 한 줄(/bookmark 입구), 땅에 실천 · 정성, 맨 끝에 눈 풍경.
// 책갈피는 한 주(일요일 시작) 한 장이다. 주일에 지난주가 아직 안 꽂혔으면 한 줄 대신 "정원에 꽂아 두기" 접기 카드가 먼저다. 카드가 없으면 서고·검색 안내다.
// 설치 권유·알림 제안은 layout 의 하단 안내 자리가 그린다 — 홈은 HomeMissions 가 신호만 보낸다.
import { SceneEnd } from "@/components/hoondok";
import { loadToday } from "@/features/hoondok/api";
import { loadTodayCard } from "@/features/hoondok/cards/api";
import { HomeBoardFallback } from "@/features/hoondok/cards/components/home-board";
import { HomeMissions } from "@/features/hoondok/components/home-missions";
import { HomeGreeting, HomeWeek } from "@/features/hoondok/components/home-sky";
import { isHoondokCardsEnabled, isHoondokJeongseongThemeEnabled } from "@/features/hoondok/flag";
import { JeongseongCard } from "@/features/hoondok/jeongseong/components/jeongseong-card";
import { JeongseongSheet } from "@/features/hoondok/jeongseong/components/jeongseong-sheet";
import {
  ThemeBookmarkHome,
  ThemeJeongseongRow,
  ThemeMoodLine,
} from "@/features/hoondok/jeongseong/components/theme-home";
import { ThemeHomeSheets } from "@/features/hoondok/jeongseong/components/theme-sheets";
import { HomeHoondok } from "@/features/hoondok/meditate/components/home-hoondok";
import { PersonalBookmarkHome } from "@/features/hoondok/personal/components/home-bookmark";
import { skySlotAt } from "@/features/hoondok/sky";
import { formatKstDate } from "@/features/hoondok/today";

export default async function HoondokHomePage() {
  // 나의 책갈피(PLAN-HD-012)는 플래그 ON 일 때만 부른다. 풀이 비었거나 못 읽으면 오늘의 카드는 없다.
  // 이번 주 장은 클라이언트가 고르고 계정에 고정한다(PersonalBookmarkHome — 답은 브라우저 저장소에서 읽는다). 오늘의 카드는 고를 장이 없을 때의 폴백이다.
  const isCardsEnabled = isHoondokCardsEnabled();
  const [today, card] = await Promise.all([loadToday(), isCardsEnabled ? loadTodayCard() : null]);
  const { weekday } = formatKstDate();
  // 요청 시각(KST)의 하늘. 클라이언트는 hydration 뒤 기기 시각으로 다시 고른다(home-sky.tsx useSkySlot)
  const skySlot = skySlotAt();

  // 방향 C(정성 = 책갈피의 기간). 책갈피 플래그와 함께 켜졌을 때만 — 요즘 마음 → 이번 주 책갈피 → 오늘의 훈독 → 정성 한 줄.
  // 하늘 장면·별·부엉이는 그대로이고, 기도하기(준비 중)·예전 정성 기간 카드는 이 구도에 두지 않는다.
  if (isCardsEnabled && isHoondokJeongseongThemeEnabled())
    return (
      <section className="home home--jt">
        <HomeGreeting serverSlot={skySlot}>
          <HomeWeek today={today} todayWeekday={weekday} serverSlot={skySlot} />
          <ThemeMoodLine />
        </HomeGreeting>

        <div className="land-wrap">
          <div className="home__wrap home__ground">
            <div className="home__grid">
              <HomeHoondok />
              <ThemeBookmarkHome todayCard={card} serverSlot={skySlot} />
              <div className="home__practice">
                <HomeMissions today={today} />
              </div>
              {/* 넓은 화면에서는 왼쪽 칸(오늘의 훈독 아래)에 이어 붙는다 — 오른쪽 판이 길어 생기는 빈칸을 메운다 */}
              <div className="home__slices jt-side">
                <ThemeJeongseongRow />
              </div>
            </div>

            <p className="notice">독립 운영 베타</p>
          </div>
          <SceneEnd />
        </div>
        <ThemeHomeSheets />
      </section>
    );

  return (
    <section className="home">
      <HomeGreeting serverSlot={skySlot}>
        <HomeWeek today={today} todayWeekday={weekday} serverSlot={skySlot} />
      </HomeGreeting>

      <div className="land-wrap">
        <div className="home__wrap home__ground">
          <div className="home__grid">
            <HomeHoondok />
            {isCardsEnabled ? (
              <PersonalBookmarkHome todayCard={card} serverSlot={skySlot} />
            ) : (
              <HomeBoardFallback serverSlot={skySlot} />
            )}
            <div className="home__practice">
              <HomeMissions today={today} />
            </div>
          </div>

          <div className="home__slices">
            <JeongseongCard />
          </div>

          <p className="notice">독립 운영 베타</p>
        </div>
        <SceneEnd />
      </div>
      <JeongseongSheet />
    </section>
  );
}
