"use client";

// 비로그인으로 오늘 기록(훈독 완료·말씀 읽음·네 단계 마침)을 남기는 순간에만 묻는 시트. 모바일은 바텀시트, 1024px 이상은 가운데 창(sheet.css).
// 기본(말씀 읽음·훈독 완료): 두 버튼 모두 onRecord 로 이 기기에 오늘 완료를 남긴다 — 로그인하면 돌아온 화면의 완료 훅이 그 기록을 계정에 올린다(use-missions 소급).
// 네 단계 훈독은 문구와 "그냥 마치기"(onSkip, 로그인 없이 마침 — 진행은 탭 임시본에만)를 따로 넣는다.
// 배경막·Esc 로 닫으면 아무것도 남기지 않는다.
import { useRouter } from "next/navigation";
import { DialogSheet, HoondokButton } from "@/components/hoondok";
import { onboardingHref } from "@/features/identity/gate";

export function RecordLoginSheet({
  returnTo,
  title = "오늘 기록을 남길까요?",
  lede = "로그인하면 오늘 기록이 계정에 남아요.",
  recordLabel = "로그인하고 기록",
  onRecord,
  leave = (go) => go(),
  onSkip,
  skipLabel = "이번엔 그냥 마칠게요",
  onClose,
}: {
  returnTo: string;
  title?: string;
  lede?: string;
  recordLabel?: string;
  /** 로그인하러 떠나기 직전에 부른다 */
  onRecord: () => void;
  /** 쓰던 글을 지키는 화면이면 그 가드의 leave(useLeaveGuard). 뒤로 가기를 받으려고 넣은 기록 한 칸을 되돌리고 떠난다 */
  leave?: (go: () => void) => void;
  /** "이번엔 그냥 마칠게요". 없으면 onRecord 를 부른다 */
  onSkip?: () => void;
  /** 둘째 버튼 문구 */
  skipLabel?: string;
  onClose: () => void;
}) {
  const router = useRouter();
  return (
    <DialogSheet title={title} onClose={onClose}>
      <p className="js-lede">{lede}</p>
      <div className="js-close__cta">
        <HoondokButton
          onClick={() => {
            onRecord();
            leave(() => router.push(onboardingHref(returnTo)));
          }}
        >
          {recordLabel}
        </HoondokButton>
        <HoondokButton
          variant="line"
          onClick={() => {
            (onSkip ?? onRecord)();
            onClose();
          }}
        >
          {skipLabel}
        </HoondokButton>
      </div>
    </DialogSheet>
  );
}
