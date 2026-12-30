"use client";

import { ChevronRight, LogOut, Mail } from "lucide-react";
import { useState } from "react";
import { LogoutConfirmation } from "@/features/identity/logout-confirmation";
import type { HoondokUser } from "@/features/identity/types";
import type { useLogout } from "@/features/identity/use-logout";

type AccountSectionProps = {
  user: HoondokUser;
  /** 화면이 들고 있는 로그아웃 상태. 로그아웃하면 이 묶음이 사라지므로 성공 안내는 화면이 그린다 */
  logout: ReturnType<typeof useLogout>;
};

export function AccountSection({ user, logout }: AccountSectionProps) {
  // 구글·카카오가 연결돼 있으면 로그인 수단의 그 줄이 이메일을 함께 보인다 — 같은 이메일을 두 번 쓰지 않는다
  const hasSocialRow = (user.login_methods ?? []).some((method) => method.provider !== "password");
  const [isConfirming, setIsConfirming] = useState(false);

  return (
    <>
      {isConfirming ? (
        <div className="ra-sub ra-sub--wide">
          <LogoutConfirmation logout={logout} onCancel={() => setIsConfirming(false)} />
        </div>
      ) : (
        <>
          {!hasSocialRow && (
            <div className="ra-row">
              <span className="ra-chip" aria-hidden="true">
                <Mail size={20} />
              </span>
              <span className="ra-row__bd">
                <b className="ra-row__t gd-account__email">{user.email}</b>
                <span className="ra-row__d">지금 로그인된 계정</span>
              </span>
            </div>
          )}
          <button className="ra-row" type="button" onClick={() => setIsConfirming(true)}>
            <span className="ra-chip" aria-hidden="true">
              <LogOut size={20} />
            </span>
            <span className="ra-row__bd">
              <b className="ra-row__t">로그아웃</b>
            </span>
            <span className="ra-go" aria-hidden="true">
              <ChevronRight size={20} />
            </span>
          </button>
        </>
      )}
    </>
  );
}
