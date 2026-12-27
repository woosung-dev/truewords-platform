"use client";

// 원문 뷰 머리줄의 오른쪽 버튼: 검색(앱 셸) · Aa(읽기 설정) · 북마크.
// app-shell 은 화면별 버튼 자리를 두지 않으므로 앱바 줄(.appbar__in)에 포털로 붙인다 — 셸·탭 정의는 그대로다.
// 읽던 자리(이어 읽기)는 구간을 열 때 자동으로 남는다. 북마크는 그와 별개로 여러 곳을 남기는 기록이다.
import { BookmarkSimpleIcon } from "@phosphor-icons/react/dist/ssr/BookmarkSimple";
import { useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

/** 앱 셸의 앱바 줄. 셸 밖(테스트 등)에서는 null 이라 아무것도 그리지 않는다. */
function useAppbarSlot(): Element | null {
  return useSyncExternalStore(subscribeNothing, findAppbarSlot, () => null);
}
// 앱바는 원문 화면보다 먼저 그려지고 화면이 떠 있는 동안 바뀌지 않는다 — 구독할 변화가 없다
function subscribeNothing(): () => void {
  return () => {};
}
function findAppbarSlot(): Element | null {
  return document.querySelector(".appbar__in");
}

export function ReaderHeaderActions({
  isBookmarked,
  isBookmarkDisabled,
  onToggleBookmark,
  onOpenSettings,
}: {
  /** 지금 구간에 북마크가 있는가 */
  isBookmarked: boolean;
  /** 로그인·북마크 목록을 아직 모르거나 저장하는 중 */
  isBookmarkDisabled: boolean;
  onToggleBookmark: () => void;
  /** Aa — 좁은 화면은 읽기 설정 시트, 넓은 화면은 오른쪽 칸 '읽기 설정' 탭 */
  onOpenSettings: () => void;
}) {
  const slot = useAppbarSlot();
  if (!slot) return null;
  return createPortal(
    <>
      <button type="button" className="icon-btn icon-btn--aa" aria-label="읽기 설정" onClick={onOpenSettings}>
        <span aria-hidden="true">
          A<small>a</small>
        </span>
      </button>
      <button
        type="button"
        className="icon-btn icon-btn--mark"
        aria-label="이 구간 북마크"
        aria-pressed={isBookmarked}
        disabled={isBookmarkDisabled}
        onClick={onToggleBookmark}
      >
        <BookmarkSimpleIcon size={22} weight={isBookmarked ? "fill" : "regular"} aria-hidden="true" />
      </button>
    </>,
    slot,
  );
}
