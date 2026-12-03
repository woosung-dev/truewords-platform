"use client";

// 비로그인으로 오늘 기록(훈독 완료·말씀 읽음·네 단계 마침)을 남기는 순간에만 묻는 시트. 모바일은 바텀시트, 1024px 이상은 가운데 창(sheet.css).
// 두 버튼 모두 이 기기에 오늘 완료를 남긴다 — 로그인하면 돌아온 화면의 완료 훅이 그 기록을 계정에 올린다(use-missions 소급).
// 배경막·Esc 로 닫으면 아무것도 남기지 않는다.
import { useRouter } from "next/navigation";
import { HoondokButton } from "@/components/hoondok";
import { PathSheet } from "@/features/hoondok/path/components/path-sheet";
import { onboardingHref } from "@/features/identity/gate";

export function RecordLoginSheet({
  returnTo,
  onRecord,
  onClose,
}: {
  returnTo: string;
  onRecord: () => void;
  onClose: () => void;
}) {
  const router = useRouter();
  return (
    <PathSheet title="오늘 기록을 남길까요?" onClose={onClose}>
      <p className="js-lede">로그인하면 이번 주 별에 오늘이 채워져요.</p>
      <div className="js-close__cta">
        <HoondokButton
          onClick={() => {
            onRecord();
            router.push(onboardingHref(returnTo));
          }}
        >
          로그인하고 기록
        </HoondokButton>
        <HoondokButton
          variant="line"
          onClick={() => {
            onRecord();
            onClose();
          }}
        >
          이번엔 그냥 마칠게요
        </HoondokButton>
      </div>
    </PathSheet>
  );
}
