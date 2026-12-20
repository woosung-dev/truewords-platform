"use client";

// 책 즐겨찾기(핀)는 로그인해야 켠다. 비로그인이 서고·전체 메뉴에서 핀을 누를 때 묻는 시트.
// 로그인하고 돌아와도 핀은 저절로 켜지지 않는다 — 다시 눌러야 한다 [가정].
import { RecordLoginSheet } from "../../components/record-login-sheet";

export function FavoriteLoginSheet({ returnTo, onClose }: { returnTo: string; onClose: () => void }) {
  return (
    <RecordLoginSheet
      returnTo={returnTo}
      // [가정] 문구
      title="즐겨찾기에 담을까요?"
      lede="로그인하면 즐겨찾는 책이 내 계정에 저장돼요."
      recordLabel="로그인하고 담기"
      skipLabel="다음에 할게요"
      onRecord={() => {}}
      onSkip={() => {}}
      onClose={onClose}
    />
  );
}
