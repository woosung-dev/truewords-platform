// /garden/jeongseong — 마친 정성 목록 (방향 C). 맺은 날의 해로 묶고 올해만 펼친다.
import { notFound } from "next/navigation";
import { isHoondokCardsEnabled, isHoondokJeongseongThemeEnabled } from "@/features/hoondok/flag";
import { ClosedListScreen } from "@/features/hoondok/jeongseong/components/closed-screens";

export default function HoondokClosedJeongseongListPage() {
  if (!isHoondokCardsEnabled() || !isHoondokJeongseongThemeEnabled()) notFound();
  return <ClosedListScreen />;
}
