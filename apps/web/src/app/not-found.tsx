// 404 — 없는 주소(/words·/jeongseong/start 등)와 notFound() 를 모두 받는 루트 안내 1장.
// 루트 not-found 는 (hoondok) 레이아웃 밖에서 그려지므로 훈독 토큰·글꼴 CSS 를 직접 가져오고 [data-app="hoondok"] 로 감싼다.
// 모든 경로에 함께 실리는 파일이라 서버 컴포넌트로만 두고(클라이언트 컴포넌트·마스코트 없음) `.empty` 규격만 따른다.
// 플래그 OFF 빌드에서는 홈도 404 라 이동 링크를 그리지 않는다.
import { SearchX } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import "@/app/hoondok.css";
import "@/app/hoondok-pretendard.css";
import { isHoondokEnabled } from "@/features/hoondok/flag";

export const metadata: Metadata = {
  title: "찾는 화면이 없어요 · 훈독",
};

export default function NotFound() {
  const enabled = isHoondokEnabled();
  return (
    <div data-app="hoondok">
      <main className="col">
        <div className="empty">
          <span className="empty__ic" aria-hidden="true">
            <SearchX size={26} />
          </span>
          <h1 className="empty__title">찾는 화면이 없어요</h1>
          <p className="empty__body">주소가 바뀌었거나 없어진 화면이에요.</p>
          {enabled ? (
            <div className="notfound__actions">
              <Link className="btn btn-primary" href="/">
                홈으로
              </Link>
              <Link className="btn btn-line" href="/read">
                오늘 훈독으로
              </Link>
            </div>
          ) : null}
        </div>
        <p className="notice">독립 운영 베타</p>
      </main>
    </div>
  );
}
