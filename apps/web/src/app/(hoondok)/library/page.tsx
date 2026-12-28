// 말씀 서고. 머리는 화면 안의 인사·큰 검색창·작은 부엉이(LibraryScreen), 바탕은 끝까지 옅은 단색이다.
import { LibraryScreen } from "@/features/hoondok/library/components/library-screen";

export default function Page() {
  return (
    <div className="snowpage">
      <LibraryScreen />
    </div>
  );
}
