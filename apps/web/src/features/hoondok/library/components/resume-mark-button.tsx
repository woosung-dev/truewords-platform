"use client";

// 원문 뷰 머리줄의 오른쪽 버튼(시안 03): 검색(앱 셸) · Aa(읽기 설정) · 읽던 자리.
// app-shell 은 화면별 버튼 자리를 두지 않으므로 앱바 줄(.appbar__in)에 포털로 붙인다 — 셸·탭 정의는 그대로다.
// 읽던 자리는 이어 읽기(API-HD-025 · 기기 hoondok:read:last)와 같은 저장소다. 페이지를 열 때의 자동 저장과
// 누른 저장 중 나중 것이 남는다. 저장만 하고 빼는 동작은 없다(API-HD-025 는 저장만 한다).
import { BookmarkSimpleIcon } from "@phosphor-icons/react/dist/ssr/BookmarkSimple";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { RecordLoginSheet } from "@/features/hoondok/components/record-login-sheet";
import { READING_POSITIONS_KEY } from "@/features/hoondok/query-keys";
import { libraryAPI } from "../api";
import { writeLastReading } from "../last-reading";
import { resumeHref } from "../resume";

/**
 * 지금 화면에서 읽고 있는 단락: 앱바·세그먼트 바 아래로 아직 보이는 첫 본문 단락.
 * 다음 칸에서 가져온 꼬리(.verse--tail)는 앞 단락의 이어짐이라 고르지 않는다. 못 찾으면 fallback.
 */
export function visibleChunkIndex(root: ParentNode, fallback: number): number {
  const covers = [document.querySelector(".appbar"), root.querySelector(".wd-chrome")];
  const topLine = Math.max(0, ...covers.map((node) => node?.getBoundingClientRect().bottom ?? 0));
  for (const verse of root.querySelectorAll<HTMLElement>(".verse[data-chunk-index]:not(.verse--tail)")) {
    if (verse.getBoundingClientRect().bottom > topLine) return Number(verse.dataset.chunkIndex);
  }
  return fallback;
}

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

export function ReaderHeaderActions({ children, onOpenSettings }: { children: ReactNode; onOpenSettings: () => void }) {
  const slot = useAppbarSlot();
  if (!slot) return null;
  return createPortal(
    <>
      <button type="button" className="icon-btn icon-btn--aa" aria-label="읽기 설정" onClick={onOpenSettings}>
        <span aria-hidden="true">
          A<small>a</small>
        </span>
      </button>
      {children}
    </>,
    slot,
  );
}

export function ResumeMarkButton({
  volume,
  isLoggedIn,
  pickIndex,
  onToast,
  onOpenSettings,
}: {
  volume: string;
  /** 로그인 여부. 아직 모르면 null 이고 그동안 버튼을 누를 수 없다 */
  isLoggedIn: boolean | null;
  /** 누른 순간 화면에서 읽고 있는 단락(chunk_index) */
  pickIndex: () => number;
  onToast: (message: string) => void;
  /** Aa — 좁은 화면은 읽기 설정 시트, 넓은 화면은 오른쪽 칸 '읽기 설정' 탭 */
  onOpenSettings: () => void;
}) {
  const client = useQueryClient();
  const [markedIndex, setMarkedIndex] = useState<number | null>(null);
  const [guestIndex, setGuestIndex] = useState<number | null>(null);
  const save = useMutation({
    mutationFn: (index: number) => libraryAPI.saveReadingPosition(volume, index),
    onSuccess: (_, index) => {
      void client.invalidateQueries({ queryKey: READING_POSITIONS_KEY });
      setMarkedIndex(index);
      onToast("읽던 자리를 남겼어요");
    },
    onError: () => onToast("읽던 자리를 남기지 못했어요. 잠시 뒤 다시 눌러 주세요."),
  });

  function handleClick() {
    const index = pickIndex();
    if (isLoggedIn) save.mutate(index);
    else setGuestIndex(index);
  }
  function markOnDevice(index: number) {
    writeLastReading({ volume, chunkIndex: index });
    setMarkedIndex(index);
  }

  return (
    <>
      <ReaderHeaderActions onOpenSettings={onOpenSettings}>
        <button
          type="button"
          className="icon-btn icon-btn--mark"
          aria-label="읽던 자리"
          aria-pressed={markedIndex !== null}
          disabled={isLoggedIn === null || save.isPending}
          onClick={handleClick}
        >
          <BookmarkSimpleIcon size={22} weight={markedIndex !== null ? "fill" : "regular"} aria-hidden="true" />
        </button>
      </ReaderHeaderActions>
      {guestIndex !== null && (
        <RecordLoginSheet
          returnTo={resumeHref({ volume, chunkIndex: guestIndex })}
          title="읽던 자리를 남길까요?"
          lede="로그인하면 읽던 자리가 내 계정에 저장돼요."
          recordLabel="로그인하고 남기기"
          skipLabel="이 기기에만 남기기"
          // 로그인하러 가기 전에도 기기에 남긴다 — 돌아오면 useReadingSync 가 계정으로 올린다
          onRecord={() => markOnDevice(guestIndex)}
          onSkip={() => {
            markOnDevice(guestIndex);
            onToast("읽던 자리를 이 기기에 남겼어요");
          }}
          onClose={() => setGuestIndex(null)}
        />
      )}
    </>
  );
}
