// 말씀 서고. 머리는 화면 안의 인사·큰 검색창·작은 부엉이(LibraryScreen), 바탕은 옅은 단색, 맨 끝에 눈 풍경이다.
import { SceneEnd } from "@/components/hoondok";
import { LibraryScreen } from "@/features/hoondok/library/components/library-screen";

export default function Page() {
  return (
    <div className="snowpage">
      <LibraryScreen />
      <SceneEnd />
    </div>
  );
}
