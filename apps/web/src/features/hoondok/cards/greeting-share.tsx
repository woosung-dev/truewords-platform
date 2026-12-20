"use client";

// 보내기 인사(DEC-PWA-042, D25). 보내기 계기 두 곳(주일 접기 SCR-PWA-039 · 정성 마친 날)에서 인사 한 문장을 제안한다.
// 버튼을 누르면 그 문장을 클립보드에 복사하고 보내기 시트(SCR-PWA-024)를 계기 화면이 넘긴 책갈피로 연다
// (주일 접기는 보이는 지난주 책갈피, 정성 마친 날은 이번 주 말씀 카드). 시트·카드 이미지·카카오 피드는 그대로다.
// 복사가 막혀도 문구가 화면에 있으니 오류를 띄우지 않는다. 인사는 저장하지 않는다.
import { PaperPlaneTiltIcon } from "@phosphor-icons/react/dist/ssr/PaperPlaneTilt";
import { useEffect, useRef, useState } from "react";
import type { CardPublic } from "./api";
import { isGivenOutcome, type ShareOutcome, ShareSheet, ShareToast, shareToastMessage } from "./components/share-sheet";
import { useMarkShared } from "./use-cards";

/** 주일 접기에서 복사하는 인사 */
export const SUNDAY_GREETING = "이 말씀을 나누고 싶었어요";
/** 정성 마친 날 복사하는 인사 */
export const THANKS_GREETING = "함께 기도해 주셔서 감사해요";
export const GREETING_TOAST = "인사를 복사해 두었어요 · 대화방에 붙여 넣어 보내세요";

/**
 * 인사를 클립보드에 넣는다. 누른 동작 안에서 기다리지 않고 바로 부른다(iOS 는 동작이 끊기면 복사를 막는다).
 * 클립보드가 없거나(비보안 주소·옛 브라우저) 거절되면 false — 조용히 넘긴다.
 */
export function copyGreeting(text: string): Promise<boolean> {
  try {
    return navigator.clipboard.writeText(text).then(
      () => true,
      () => false,
    );
  } catch {
    return Promise.resolve(false);
  }
}

/** 카드가 실제로 나간 결과. 글 복사(시트의 "글로 복사"·클립보드 대체)는 인사를 덮어쓰므로 넣지 않는다 */
function isSentOutcome(outcome: ShareOutcome): boolean {
  return outcome === "file" || outcome === "link" || outcome === "kakao";
}

/**
 * 인사 복사 + 보내기 시트 + 건넴 표시(050). useShareFlow 와 같은 흐름에 인사 토스트만 더한다.
 * sheet 는 열렸을 때만 있고, toast 는 시트가 닫혔을 때 화면에 그릴 문구다(열려 있으면 시트 안에 그린다).
 */
export function useGreetingShare(userId: string | null) {
  const markShared = useMarkShared();
  const [card, setCard] = useState<CardPublic | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const copied = useRef<Promise<boolean>>(Promise.resolve(false));
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 2400);
    return () => clearTimeout(timer);
  }, [toast]);

  function send(target: CardPublic, greeting: string) {
    copied.current = copyGreeting(greeting);
    setCard(target);
  }

  async function handleDone(target: CardPublic, outcome: ShareOutcome) {
    if (isGivenOutcome(outcome) && userId) markShared.mutate(target.id);
    if (outcome === "file" || outcome === "link") setCard(null);
    // 글 복사로 클립보드가 바뀌었으면 그 뒤에 보내도 인사 토스트를 띄우지 않는다
    if (outcome === "clipboard" || outcome === "copied") copied.current = Promise.resolve(false);
    // [가정] 복사가 됐고 카드가 나갔을 때만 인사 토스트로 바꾼다. 그 밖은 시트의 평소 토스트
    const isGreetingKept = isSentOutcome(outcome) && (await copied.current);
    const message = isGreetingKept ? GREETING_TOAST : shareToastMessage(outcome, Boolean(userId));
    if (message) setToast(message);
  }

  const sheet = card ? (
    <ShareSheet
      card={card}
      onClose={() => setCard(null)}
      onDone={(outcome) => void handleDone(card, outcome)}
      toast={<ShareToast message={toast} />}
    />
  ) : null;
  return { send, sheet, toast: card ? null : toast };
}

/** 보내기 버튼(종이비행기 + 글자) */
export function GreetingSendButton({
  className,
  label,
  onClick,
}: {
  className: string;
  label: string;
  onClick: () => void;
}) {
  return (
    <button type="button" className={className} onClick={onClick}>
      <PaperPlaneTiltIcon size={18} aria-hidden="true" />
      {label}
    </button>
  );
}
