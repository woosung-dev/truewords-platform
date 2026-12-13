// /jeongseong/close — 정성 맺기 (방향 C). 처음 정한 마음 → 이 기간에 받은 책갈피 한 장 → 지금 마음 한 줄 → 건네기 / 보관.
import { notFound } from "next/navigation";
import { isHoondokCardsEnabled, isHoondokJeongseongThemeEnabled } from "@/features/hoondok/flag";
import { JeongseongCloseScreen } from "@/features/hoondok/jeongseong/components/theme-screens";

export default function HoondokJeongseongClosePage() {
  if (!isHoondokCardsEnabled() || !isHoondokJeongseongThemeEnabled()) notFound();
  return <JeongseongCloseScreen />;
}
