import { redirect } from "next/navigation";

// 훈독 편성 화면은 제거했다(DEC-PWA-030 후속). 예전 즐겨찾기·북마크는 AI 훈독 콘텐츠로 보낸다.
export default function HoondokIndex() {
  redirect("/hoondok/ai-daily");
}
