// /jeongseong/close — 정성 마치기 (방향 C). 처음 정한 마음 → 지금 마음 한 줄(선택) → 마치기 → 나의 정원에 남김.
// ?official=1 이면 마지막 날의 공식 정성을 마친다(한 줄 칸 없음).
import { JeongseongCloseScreen } from "@/features/hoondok/jeongseong/components/theme-screens";

export default async function HoondokJeongseongClosePage({
  searchParams,
}: {
  searchParams: Promise<{ official?: string }>;
}) {
  const { official } = await searchParams;
  return <JeongseongCloseScreen official={official === "1"} />;
}
