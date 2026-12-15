"use client";

// SCR-PWA-004 정성 기간 시트. 프로토타입과 같은 URL(`?sheet=jeongseong`)이 열림 상태의 원본이라
// 뒤로가기로 닫히고 링크로 다시 열린다. 배경막·포커스 가둠·Esc 는 <dialog>.showModal() 이 맡는다.
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type MouseEvent, Suspense, useCallback, useEffect, useRef } from "react";
import { onboardingHref } from "@/features/identity/gate";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { JeongseongForm } from "./jeongseong-form";

const SHEET_PARAM = "jeongseong";
const HOME = "/";

/** showModal·close 가 없는 환경(jsdom 29)에서는 open 속성만 세운다 — 마크업·문구 검증은 그대로 돈다. */
function openDialog(dialog: HTMLDialogElement): void {
  if (dialog.open) return;
  if (typeof dialog.showModal === "function") dialog.showModal();
  else dialog.setAttribute("open", "");
  // showModal 은 첫 조작 요소(기간 첫 칸)에 포커스를 준다 — 그러면 포커스 링과 기본 선택(채움)이 두 칸에 동시에
  // 떠서 무엇이 골라졌는지 헷갈린다. 시작 포커스는 제목(읽기 시작점)에 두고 조작은 Tab 으로 들어간다.
  dialog.querySelector<HTMLElement>(".js-title")?.focus();
}

function JeongseongSheetPanel() {
  const router = useRouter();
  const { user, isLoading } = useCurrentUser();
  const dialogRef = useRef<HTMLDialogElement>(null);

  // 닫기 = URL 에서 sheet 를 지우는 것 하나. Esc·백드롭·닫기 버튼·성공이 모두 여기로 모인다.
  const close = useCallback(() => router.replace(HOME, { scroll: false }), [router]);

  useEffect(() => {
    // 열기 전 포커스를 기억했다가 닫힐 때 돌려준다 (DES-PWA-003 §2.7) — 여는 순간 포커스가 시트 안으로 옮겨 가므로 먼저 잡는다
    const opener = document.activeElement;
    const dialog = dialogRef.current;
    if (dialog) openDialog(dialog);
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  // <dialog> 는 배경막 영역의 클릭도 자신이 받는다 — 패널 밖일 때만 닫는다
  function handleBackdrop(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === dialogRef.current) close();
  }

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: 네이티브 dialog 의 바깥(backdrop) 클릭 닫기이고, Esc 닫기는 브라우저가 처리한다
    <dialog className="sheet" ref={dialogRef} aria-labelledby="js-title" onClose={close} onClick={handleBackdrop}>
      <div className="sheet__panel">
        <div className="sheet__grip" aria-hidden="true" />
        <h2 className="js-title" id="js-title" tabIndex={-1}>
          정성 기간 만들기
        </h2>
        <p className="js-lede">
          기간 동안 매일 주제에 맞는 말씀을 골라 드려요. 말씀은 권리가 확인된 정본 안에서만 고르고, AI가 만들지 않아요.
        </p>
        {isLoading || user ? (
          <JeongseongForm onClose={close} />
        ) : (
          <div className="js-cta">
            <p className="js-gate">정성은 기록이 남는 기능이라 로그인이 필요해요.</p>
            <Link className="btn btn-primary" href={onboardingHref(`${HOME}?sheet=${SHEET_PARAM}`)}>
              로그인하고 시작하기
            </Link>
            <button className="btn btn-ghost" type="button" onClick={close}>
              닫기
            </button>
          </div>
        )}
      </div>
    </dialog>
  );
}

function JeongseongSheetGate() {
  const isOpen = useSearchParams().get("sheet") === SHEET_PARAM;
  // 닫힌 동안은 마운트하지 않는다 — showModal 은 마운트 직후 한 번만 부르면 된다.
  return isOpen ? <JeongseongSheetPanel /> : null;
}

export function JeongseongSheet() {
  return (
    <Suspense fallback={null}>
      <JeongseongSheetGate />
    </Suspense>
  );
}
