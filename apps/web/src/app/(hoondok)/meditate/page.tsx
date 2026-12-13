// /meditate — 네 단계 훈독(새김 → 발견 → 적용 → 기도). 단계 이동은 한 화면 안의 상태로 다룬다.
import { MeditateFlow } from "@/features/hoondok/meditate/components/meditate-flow";
import { skySlotAt } from "@/features/hoondok/sky";

export default function HoondokMeditatePage() {
  return <MeditateFlow serverSlot={skySlotAt()} />;
}
