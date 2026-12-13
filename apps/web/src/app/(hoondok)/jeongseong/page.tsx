// /jeongseong — 정성 살펴보기 (방향 C). 주제·한 줄·시작일, 이 정성으로 받은 책갈피, 정성 쉬기.
// 정성이 책갈피의 기간이라 책갈피 플래그와 방향 C 플래그가 함께 켜진 빌드에만 있다.
import { notFound } from "next/navigation";
import { isHoondokCardsEnabled, isHoondokJeongseongThemeEnabled } from "@/features/hoondok/flag";
import { JeongseongOverviewScreen } from "@/features/hoondok/jeongseong/components/theme-screens";

export default function HoondokJeongseongPage() {
  if (!isHoondokCardsEnabled() || !isHoondokJeongseongThemeEnabled()) notFound();
  return <JeongseongOverviewScreen />;
}
