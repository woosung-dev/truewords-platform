"use client";

import { LogOut } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { HoondokButton } from "@/components/hoondok";
import type { useLogout } from "./use-logout";

type LogoutConfirmationProps = {
  logout: ReturnType<typeof useLogout>;
  onCancel: () => void;
};

export function LogoutConfirmation({ logout, onCancel }: LogoutConfirmationProps) {
  const [shouldClearDevice, setShouldClearDevice] = useState(false);
  const descriptionId = useId();
  const cardRef = useRef<HTMLFieldSetElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  // 하단 탭 위로 설명과 선택지를 함께 올리고, 실수로 로그아웃하지 않도록 취소에 초점을 둔다.
  useEffect(() => {
    cardRef.current?.scrollIntoView({ block: "nearest" });
    cancelRef.current?.focus({ preventScroll: true });
  }, []);

  return (
    <fieldset className="gd-logout" aria-label="로그아웃 확인" ref={cardRef}>
      <p className="st-danger__lead">
        <span className="st-danger__ic" aria-hidden="true">
          <LogOut size={20} />
        </span>
        <span>
          <b className="gd-logout__t">로그아웃할까요?</b>
          계정에 저장된 기록은 그대로 남아요. 이 기기의 훈독 알림은 꺼져요.
        </span>
      </p>
      <div className="gd-logout__device">
        <div id={descriptionId}>
          <b className="gd-logout__t">이 브라우저에 남을 수 있는 정보</b>
          <ul>
            <li>배경음 설정, 낭독 목소리·듣는 시간·속도, 설치·알림 안내를 미룬 기록</li>
            <li>계정에 아직 보내지 못한 훈독 진행, 한 줄 메모, 읽은 위치 등</li>
          </ul>
          <p>이 기기에만 있는 기록은 지우면 복구할 수 없어요. 원문 글꼴과 글자 크기 등 읽기 설정은 남아요.</p>
        </div>
        <label className="gd-logout__opt">
          <input
            type="checkbox"
            checked={shouldClearDevice}
            onChange={(event) => setShouldClearDevice(event.target.checked)}
            aria-describedby={`${descriptionId} ${descriptionId}-hint`}
            disabled={logout.isPending}
          />
          <b>이 기기에 남은 기록도 지우기</b>
        </label>
        <p id={`${descriptionId}-hint`} className="gd-logout__hint">
          여럿이 쓰는 기기라면 선택해 주세요.
        </p>
      </div>
      <div className="st-danger__cta">
        <HoondokButton
          isSmall
          onClick={() => logout.mutate({ clearDevice: shouldClearDevice })}
          isLoading={logout.isPending}
        >
          {logout.isPending ? "로그아웃 중…" : "로그아웃"}
        </HoondokButton>
        <HoondokButton
          variant="ghost"
          isSmall
          ref={cancelRef}
          onClick={() => {
            logout.reset();
            onCancel();
          }}
          disabled={logout.isPending}
        >
          취소
        </HoondokButton>
      </div>
      {logout.isError && (
        <p className="hint" role="alert">
          로그아웃하지 못했어요. 연결을 확인하고 다시 시도해 주세요.
        </p>
      )}
    </fieldset>
  );
}
