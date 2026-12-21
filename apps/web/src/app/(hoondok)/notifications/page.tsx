// /notifications — 알림센터 (전체 메뉴). 알림 탭은 훈독하기 알림 상태와 켜는 길, 공지 탭은 공지 게시판이다.
// ?tab=notices&category= 로 공지 탭·분류를 연다(공지 상세의 "목록 보기"·뒤로가 여기로 온다).
// 주소는 화면이 useSearchParams 로 읽으므로 정적 셸에서 Suspense 로 감싼다.
import { Suspense } from "react";
import { NotificationCenter } from "@/features/hoondok/notifications/components/notification-center";

export default function HoondokNotificationsPage() {
  return (
    <Suspense
      fallback={<span className="skeleton ac-skel--hero" role="status" aria-busy="true" aria-label="불러오는 중" />}
    >
      <NotificationCenter />
    </Suspense>
  );
}
