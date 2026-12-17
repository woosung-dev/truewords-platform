"use client";

import { BookOpen, ChevronRight, ShieldCheck, Smartphone } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { isHoondokCardsEnabled } from "@/features/hoondok/flag";
import { InstallCard } from "@/features/hoondok/install/components/install-card";
import { inAppBrowser } from "@/features/hoondok/install/platform";
import { useInstallCard } from "@/features/hoondok/install/use-install-card";
import { ReadNotificationCard } from "@/features/hoondok/notifications/components/read-notification-card";
import { usePushNotifications } from "@/features/hoondok/notifications/use-push-notifications";
import { PersonalSettingsRow } from "@/features/hoondok/personal/components/garden-entry";
import { MoodSettingsCard } from "@/features/hoondok/personal/components/mood-settings";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { useLogout } from "@/features/identity/use-logout";
import { GuestHero } from "./account-hero";
import { AccountSection } from "./account-section";
import { DisplayNameCard } from "./display-name-card";
import { LoginMethodsCard } from "./login-methods-card";

// SCR-PWA-015 설정 — 헤더 사람 아이콘이 여는 계정·설정 화면. 위에서부터 계정 · 알림 · 요즘 마음 · 나에게 맞추기 · 화면 · 안내.
// 기록 숫자는 나의 정원에만 둔다 — 정원은 기록을 보는 곳, 설정은 계정·기기를 다루는 곳이다. 비로그인이면 맨 위에 로그인 카드를 둔다.
// 알림은 실제로 켜고 끄는 "훈독하기" 한 종류만 둔다 — 아직 없는 알림·조용한 시간을 "준비 중" 줄로 미리 보이지 않는다.

const subscribeNever = () => () => {};
const isInAppSnapshot = () => inAppBrowser() !== null;

function InstallSection() {
  // 설정에서는 자격·숨김과 무관하게 안내가 보인다. hidden 은 곧 standalone 이므로 한 줄로 바꾼다.
  const { variant } = useInstallCard({ isAlwaysVisible: true });
  // 인앱 브라우저(카카오톡 등)는 홈 화면 추가가 안 된다 — iOS 공유 버튼 안내를 그대로 두면 상단 배너
  // ("앱 설치·알림이 안 돼요")와 모순된다. 서버·hydration 첫 렌더는 false(일반 안내)이고 클라이언트에서 UA 를 읽는다.
  const isInAppBrowser = useSyncExternalStore(subscribeNever, isInAppSnapshot, () => false);
  if (isInAppBrowser) {
    return (
      <p className="card st-installed" role="status">
        <span className="st-installed__ic" aria-hidden="true">
          <Smartphone size={20} />
        </span>
        <span>기본 브라우저에서 열면 홈 화면에 추가할 수 있어요</span>
      </p>
    );
  }
  if (variant === "hidden") {
    return (
      <p className="card st-installed" role="status">
        <span className="st-installed__ic" aria-hidden="true">
          <Smartphone size={20} />
        </span>
        <span>이미 홈 화면에서 열었어요</span>
      </p>
    );
  }
  return <InstallCard />;
}

export function SettingsScreen() {
  const push = usePushNotifications();
  const { user, isLoading: isUserLoading } = useCurrentUser();
  // 로그아웃하면 계정 묶음이 사라지므로 상태는 화면이 든다 — 성공이면 맨 위 로그인 카드 제목이 "로그아웃했어요" 가 된다
  const logout = useLogout();
  const guestTitleRef = useRef<HTMLHeadingElement>(null);
  const hasLoggedOut = logout.isSuccess && !user;
  const guestNotice = hasLoggedOut ? "loggedOut" : null;

  // 누른 버튼이 사라져 초점이 body 로 떨어진다 — 결과를 알리는 제목으로 옮긴다
  useEffect(() => {
    if (guestNotice) guestTitleRef.current?.focus();
  }, [guestNotice]);

  return (
    <section className="col ra-page">
      {!isUserLoading && !user && <GuestHero notice={guestNotice} titleRef={guestTitleRef} />}

      <div className="ra-main">
        {user && (
          <section className="ra-grp" aria-labelledby="ra-grp-account">
            <h2 className="ra-grp__t" id="ra-grp-account">
              계정
            </h2>
            <div className="ra-list">
              <DisplayNameCard />
              <LoginMethodsCard />
              <AccountSection user={user} logout={logout} />
            </div>
          </section>
        )}

        <section className="ra-grp" aria-labelledby="ra-grp-alert">
          <h2 className="ra-grp__t" id="ra-grp-alert">
            알림
          </h2>
          <div className="ra-list">
            <ReadNotificationCard push={push} />
          </div>
        </section>

        {/* 요즘 마음은 먼저 묻지 않고 여기서만 고른다(DEC-PWA-035 D11). 책갈피 플래그가 꺼지면 마음을 쓸 곳이 없어 두지 않는다 */}
        {isHoondokCardsEnabled() && (
          <section className="ra-grp" aria-labelledby="ra-grp-mood">
            <h2 className="ra-grp__t" id="ra-grp-mood">
              요즘 마음
            </h2>
            <div className="ra-list">
              <MoodSettingsCard />
            </div>
          </section>
        )}

        {/* 관심사와 마음은 비로그인이면 이 기기에 두므로 로그인과 상관없이 보인다. 맞춘 카드가 없으면(책갈피 플래그 꺼짐) 두지 않는다 */}
        {isHoondokCardsEnabled() && (
          <section className="ra-grp" aria-labelledby="ra-grp-personal">
            <h2 className="ra-grp__t" id="ra-grp-personal">
              나에게 맞추기
            </h2>
            <div className="ra-list">
              <PersonalSettingsRow />
            </div>
          </section>
        )}

        <section className="ra-grp" aria-labelledby="ra-grp-screen">
          <h2 className="ra-grp__t" id="ra-grp-screen">
            화면
          </h2>
          <InstallSection />
        </section>

        <section className="ra-grp" aria-labelledby="ra-grp-info">
          <h2 className="ra-grp__t" id="ra-grp-info">
            안내
          </h2>
          <div className="ra-list">
            <Link className="ra-row" href="/settings/guide">
              <span className="ra-chip" aria-hidden="true">
                <BookOpen size={20} />
              </span>
              <span className="ra-row__bd">
                <b className="ra-row__t">훈독 사용법</b>
                <span className="ra-row__d">하루가 바뀌는 새벽 5시, 네 단계, 책갈피를 한 장에 모았어요</span>
              </span>
              <span className="ra-go" aria-hidden="true">
                <ChevronRight size={20} />
              </span>
            </Link>
            <Link className="ra-row" href="/privacy">
              <span className="ra-chip" aria-hidden="true">
                <ShieldCheck size={20} />
              </span>
              <span className="ra-row__bd">
                <b className="ra-row__t">개인정보 처리방침</b>
                <span className="ra-row__d">어떤 정보를 저장하고 어떻게 지우는지 알려드려요</span>
              </span>
              <span className="ra-go" aria-hidden="true">
                <ChevronRight size={20} />
              </span>
            </Link>
          </div>
        </section>

        <p className="ra-foot">독립 운영 베타</p>
      </div>
    </section>
  );
}
