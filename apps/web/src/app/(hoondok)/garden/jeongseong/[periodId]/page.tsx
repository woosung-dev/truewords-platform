// /garden/jeongseong/[periodId] — 마친 정성 하나 보기 (방향 C). id 형식은 화면이 확인하고, 틀리면 요청하지 않고 "없는 정성"을 보인다.
import { notFound } from "next/navigation";
import { isHoondokCardsEnabled, isHoondokJeongseongThemeEnabled } from "@/features/hoondok/flag";
import { ClosedDetailScreen } from "@/features/hoondok/jeongseong/components/closed-screens";

type Props = { params: Promise<{ periodId: string }> };

export default async function HoondokClosedJeongseongPage({ params }: Props) {
  if (!isHoondokCardsEnabled() || !isHoondokJeongseongThemeEnabled()) notFound();
  const { periodId } = await params;
  return <ClosedDetailScreen periodId={periodId} />;
}
