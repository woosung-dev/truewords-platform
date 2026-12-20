// AI 질문 홈 — 추천(공개 Q&A)·저장·내 질문 탭과 "+ 질문하기". 앱바 제목·탭 귀속은 screens.ts 레지스트리가 준다.
// 공개 목록은 클라이언트가 읽고(검색어로 다시 읽는다), 저장·내 질문은 로그인한 계정 목록(`/hoondok/me/asks`)이다.
// 머리는 시간대 하늘(PageSky), 바탕은 옅은 단색, 맨 끝에 눈 풍경이다.
import { SceneEnd } from "@/components/hoondok";
import { AskHome } from "@/features/hoondok/ask/components/ask-home";
import { PageSky } from "@/features/hoondok/components/page-sky";
import { skySlotAt } from "@/features/hoondok/sky";

export default function HoondokAskPage() {
  return (
    <div className="snowpage">
      <PageSky
        serverSlot={skySlotAt()}
        title="무엇이 궁금하세요?"
        sub="궁금한 것을 편하게 물어보세요."
        pose="search"
        className="pagesky--ask"
      />
      <AskHome />
      <SceneEnd />
    </div>
  );
}
