import { HoondokButton } from "@/components/hoondok";

// 계정 확인이 실패한 경우 로그인 상태를 추측하지 않는다.
export function AccountLoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="empty" role="alert">
      <p className="empty__body">계정 정보를 불러오지 못했어요. 연결을 확인해 주세요.</p>
      <HoondokButton variant="line" isSmall onClick={onRetry}>
        계정 다시 확인
      </HoondokButton>
    </div>
  );
}
