// SCR-PWA-040 훈독 사용법 — 설정 "안내"에서 들어오는 한 장(DEC-PWA-033·039 D5·D18).
// 투어·체크리스트 대신 찾는 사람만 읽는 곳이다. 지금 동작하는 규칙만 적고, 꾸밈 없이 제목과 문장만 둔다.
import type { Metadata } from "next";
import { isHoondokCardsEnabled } from "@/features/hoondok/flag";

export const metadata: Metadata = {
  title: "훈독 사용법 · 훈독",
  description: "하루가 바뀌는 시각, 네 단계 훈독, 이번 주 말씀 카드, 로그인 없이 쓰는 법을 한 장에 모았습니다.",
};

export default function HoondokGuidePage() {
  return (
    <article className="col col--read gd">
      <section className="gd-sect" aria-labelledby="gd-day">
        <h2 className="gd-sect__t" id="gd-day">
          하루는 새벽 5시에 바뀌어요
        </h2>
        <p>
          오늘 말씀은 새벽 5시에 새로 열려요. 자정부터 새벽 5시까지는 전날로 보고, 이 시간에 열면 홈에 &ldquo;새 말씀은
          새벽 5시에 열려요&rdquo;가 보여요. AI 질문 하루 횟수도 새벽 5시에 다시 채워져요.
        </p>
      </section>

      <section className="gd-sect" aria-labelledby="gd-steps">
        <h2 className="gd-sect__t" id="gd-steps">
          훈독은 네 단계예요
        </h2>
        <p>
          새김 · 발견 · 적용 · 기도 순서로 가요. 발견과 적용은 건너뛰어도 돼요. 새김과 기도를 하면 오늘 훈독을 마친
          것이고, 하늘에 오늘의 별이 켜져요.
        </p>
      </section>

      {isHoondokCardsEnabled() && (
        <section className="gd-sect" aria-labelledby="gd-bookmark">
          <h2 className="gd-sect__t" id="gd-bookmark">
            말씀 카드는 한 주에 한 장이에요
          </h2>
          <p>
            한 주는 일요일에 시작해요. 훈독을 마친 날마다 새김에서 고른 줄이 이번 주 말씀 카드에 엮여요. 주일 아침
            &ldquo;정원에 꽂아 두기&rdquo;를 누르면 새 말씀 카드가 열리고, 누르지 않아도 월요일 새벽 5시에 저절로
            꽂혀요.
          </p>
        </section>
      )}

      <section className="gd-sect" aria-labelledby="gd-guest">
        <h2 className="gd-sect__t" id="gd-guest">
          로그인하지 않아도 훈독할 수 있어요
        </h2>
        <p>
          로그인하지 않으면 적은 글은 지금 연 창에만 두어요. 훈독을 마친 뒤 "간직하기"를 눌러 로그인하면 계정으로
          옮기고, 그냥 창을 닫으면 사라져요.
        </p>
      </section>
    </article>
  );
}
