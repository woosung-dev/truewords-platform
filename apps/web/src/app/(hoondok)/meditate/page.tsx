// /meditate — 네 단계 훈독(새김 → 발견 → 적용 → 기도). 단계 이동은 한 화면 안의 상태로 다룬다.
// ?short=1 이면 짧게 하기(새김·기도)로 바로 시작한다. 값이 정확히 "1" 이 아니면(배열 포함) 무시한다.
import { MeditateFlow } from "@/features/hoondok/meditate/components/meditate-flow";
import { skySlotAt } from "@/features/hoondok/sky";

export default async function HoondokMeditatePage({ searchParams }: { searchParams: Promise<{ short?: unknown }> }) {
  const { short } = await searchParams;
  return <MeditateFlow serverSlot={skySlotAt()} isShort={short === "1"} />;
}
