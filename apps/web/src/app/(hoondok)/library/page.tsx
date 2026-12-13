// 말씀 서고. 머리는 시간대 하늘(PageSky), 바탕은 옅은 단색, 맨 끝에 눈 풍경이다.
import { SceneEnd } from "@/components/hoondok";
import { PageSky } from "@/features/hoondok/components/page-sky";
import { LibraryScreen } from "@/features/hoondok/library/components/library-screen";
import { skySlotAt } from "@/features/hoondok/sky";

export default function Page() {
  return (
    <div className="snowpage">
      <PageSky
        serverSlot={skySlotAt()}
        title="오늘은 어떤 말씀을 펼칠까요?"
        sub="공개된 원문을 책으로 읽어요."
        pose="reading"
      />
      <LibraryScreen />
      <SceneEnd />
    </div>
  );
}
