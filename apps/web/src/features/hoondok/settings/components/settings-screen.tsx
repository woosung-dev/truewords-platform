"use client";

import { BookOpen, ChevronRight, ShieldCheck, Smartphone } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { DialogSheet, useLeaveGuard } from "@/components/hoondok";
import { isHoondokCardsEnabled } from "@/features/hoondok/flag";
import { InstallCard } from "@/features/hoondok/install/components/install-card";
import { inAppBrowser } from "@/features/hoondok/install/platform";
import { useInstallCard } from "@/features/hoondok/install/use-install-card";
import { ReadNotificationCard } from "@/features/hoondok/notifications/components/read-notification-card";
import { usePushNotifications } from "@/features/hoondok/notifications/use-push-notifications";
import { PersonalSettingsRow } from "@/features/hoondok/personal/components/garden-entry";
import { MoodSettingsCard } from "@/features/hoondok/personal/components/mood-settings";
import { AccountLoadError } from "@/features/identity/account-load-error";
import type { HoondokUser } from "@/features/identity/types";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { useLogout } from "@/features/identity/use-logout";
import { GuestHero } from "./account-hero";
import { AccountSection } from "./account-section";
import { DisplayNameCard } from "./display-name-card";
import { LoginMethodsCard } from "./login-methods-card";

function AccountSummary({ user, logout }: { user: HoondokUser; logout: ReturnType<typeof useLogout> }) {
  const [isOpen, setOpen] = useState(false);
  const [isNameDirty, setIsNameDirty] = useState(false);
  const [isNameSaving, setIsNameSaving] = useState(false);
  const guard = useLeaveGuard({
    isDirty: isNameDirty,
    isBusy: isNameSaving,
    title: "쓰던 이름을 지우고 나갈까요?",
    body: "아직 저장하지 않은 이름이 사라져요. 지금 이름은 그대로예요.",
    onBack: () => setOpen(false),
  });
  const close = () => guard.requestLeave(() => setOpen(false));
  return (
    <>
      <button type="button" className="ra-profile" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <span className="ra-profile__initial" aria-hidden="true">
          {Array.from(user.display_name.trim())[0]}
        </span>
        <span className="ra-profile__user">
          <b>{user.display_name}</b>
          <span>{user.email}</span>
        </span>
        <span className="ra-profile__action">
          계정 관리 <ChevronRight size={18} aria-hidden="true" />
        </span>
      </button>
      {isOpen && (
        <DialogSheet title="계정 관리" showCloseButton onClose={close}>
          <div className="ra-account">
            <DisplayNameCard
              onDirtyChange={setIsNameDirty}
              onSavingChange={setIsNameSaving}
              requestLeave={guard.requestLeave}
            />
            <LoginMethodsCard />
            <AccountSection user={user} logout={logout} />
          </div>
        </DialogSheet>
      )}
      {guard.confirm}
    </>
  );
}

const subscribeNever = () => () => {};
const isInAppSnapshot = () => inAppBrowser() !== null;

function InstallSection() {
  const [isOpen, setOpen] = useState(false);
  const { variant } = useInstallCard({ isAlwaysVisible: true });
  // 카카오톡 등 인앱 브라우저에서는 설치 단계보다 기본 브라우저로 안내하는 것이 먼저다.
  const isInAppBrowser = useSyncExternalStore(subscribeNever, isInAppSnapshot, () => false);
  if (isInAppBrowser || variant === "hidden") {
    return (
      <p className="ra-option" role="status">
        <Smartphone size={20} aria-hidden="true" />
        <span>
          {isInAppBrowser ? "기본 브라우저에서 열면 홈 화면에 추가할 수 있어요" : "이미 홈 화면에서 열었어요"}
        </span>
      </p>
    );
  }
  return (
    <>
      <button type="button" className="ra-option" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <Smartphone size={20} aria-hidden="true" />
        <b>홈 화면에 추가</b>
        <ChevronRight size={18} aria-hidden="true" />
      </button>
      {isOpen && (
        <DialogSheet title="홈 화면에 추가" showCloseButton onClose={() => setOpen(false)}>
          <InstallCard />
        </DialogSheet>
      )}
    </>
  );
}

// SCR-PWA-015 로그인 수단과 로그아웃은 계정 관리 안에, 알림과 개인화는 첫 화면에 둔다.
export function SettingsScreen() {
  const push = usePushNotifications();
  const { user, isLoading: isUserLoading, isError, refetch } = useCurrentUser();
  const logout = useLogout();
  const guestTitleRef = useRef<HTMLHeadingElement>(null);
  const guestNotice = logout.isSuccess && !user ? "loggedOut" : null;

  // 로그아웃하면 계정 관리 시트와 연 버튼이 같이 사라진다. 결과 안내로 초점을 옮긴다.
  useEffect(() => {
    if (guestNotice) guestTitleRef.current?.focus();
  }, [guestNotice]);

  return (
    <section className="col ra-settings">
      {isUserLoading ? (
        <div className="skeleton ra-profile" role="status" aria-busy="true" aria-label="계정을 불러오는 중" />
      ) : user ? (
        <AccountSummary key={user.id} user={user} logout={logout} />
      ) : isError ? (
        <AccountLoadError onRetry={() => void refetch()} />
      ) : (
        <GuestHero notice={guestNotice} titleRef={guestTitleRef} />
      )}

      <div className="ra-preferences">
        {(user || !isError) && (
          <section className="ra-alarm" aria-labelledby="ra-grp-alert">
            <h2 className="ra-grp__t" id="ra-grp-alert">
              매일 훈독하기
            </h2>
            <ReadNotificationCard push={push} />
          </section>
        )}

        {isHoondokCardsEnabled() && (
          <section aria-labelledby="ra-grp-personal">
            <h2 className="ra-grp__t" id="ra-grp-personal">
              나에게 맞추기
            </h2>
            <MoodSettingsCard key={user?.id ?? "guest"} />
            <PersonalSettingsRow />
          </section>
        )}

        <section className="ra-support" aria-labelledby="ra-grp-info">
          <h2 className="ra-grp__t" id="ra-grp-info">
            설치와 안내
          </h2>
          <InstallSection />
          <Link className="ra-option" href="/settings/guide">
            <BookOpen size={20} aria-hidden="true" />
            <b>훈독 사용법</b>
            <ChevronRight size={18} aria-hidden="true" />
          </Link>
          <Link className="ra-option" href="/privacy">
            <ShieldCheck size={20} aria-hidden="true" />
            <b>개인정보 처리방침</b>
            <ChevronRight size={18} aria-hidden="true" />
          </Link>
        </section>
      </div>
    </section>
  );
}
