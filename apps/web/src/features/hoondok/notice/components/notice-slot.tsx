"use client";

import { LogIn, Smartphone } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useRef, useState, useSyncExternalStore } from "react";
import { DialogSheet, HoondokButton, HoondokMascot } from "@/components/hoondok";
import {
  INSTALL_CARD_BODY,
  INSTALL_CARD_TITLE,
  INSTALL_DESKTOP_HOWTO_TITLE,
  INSTALL_DESKTOP_WHY,
  INSTALL_HOWTO_LABEL,
  INSTALL_HOWTO_TITLE,
  INSTALL_IOS_NOTICE_TITLE,
  INSTALL_KEEP_PUSH_TITLE,
  INSTALL_PROMPT_LABEL,
  INSTALL_WHY,
  InstallSteps,
  installStepsPlatform,
  isDesktopManual,
} from "@/features/hoondok/install/components/install-card";
import { isStandalone } from "@/features/hoondok/install/platform";
import { dismissInstallCard } from "@/features/hoondok/install/storage";
import { type InstallVariant, useInstallCard } from "@/features/hoondok/install/use-install-card";
import { PushPromptNotice } from "@/features/hoondok/notifications/components/push-prompt-card";
import { screenFor } from "@/features/hoondok/screens";
import { useKstDate } from "@/features/hoondok/use-kst-date";
import { onboardingHref } from "@/features/identity/gate";
import { useCurrentUser } from "@/features/identity/use-current-user";
import {
  LOGIN_PROMPT_MAX_DECLINES,
  readLoginPromptDeclines,
  readLoginPromptLastDeclinedOn,
  recordLoginPromptDecline,
  subscribeLoginPrompt,
} from "../login-prompt-storage";
import { collapseNotice, expandNotice, useNoticeState } from "../notice-store";
import { NoticeFrame } from "./notice-frame";

// 하단 안내 자리 (hoondok layout 에만 마운트). 설치 권유·알림 제안·로그인 제안은 모두 여기서만 그린다 — 화면은 useNoticeSignal 로
// 지금이 어떤 순간인지만 알린다. 한 번에 하나만 보인다. 첫 방문에는 아무것도 띄우지 않고, 오늘 훈독을 마친 뒤의 홈 한 곳에
// 설치·알림 안내를 묶는다(비로그인이면 마칠 때 간직하기 시트가 먼저 한 번 뜬다 — meditate-flow.tsx).
// - iPhone·iPad: 홈 화면에 둬야 알림을 받으므로 설치가 먼저다. 설치하면(standalone) 같은 자리에 알림 제안 → 비로그인이면 로그인 제안.
// - 안드로이드·PC: 브라우저 그대로 알림을 받을 수 있어 알림 제안이 먼저고(신호가 있는 화면), 켜거나 거절한 뒤에 설치를 권한다.
// 관리(자기 설치 카드가 있음)·알림센터(자기 알림 켜기 버튼이 있음)·질문 흐름·로그인·오프라인·탭 바 없는 화면에는 싣지 않는다.
// 받은 책갈피(/c/)는 처음 온 사람이 한 장과 "나도 한 장 꺼내기"만 보게 하는 화면이라 설치 권유를 얹지 않는다.
const SKIP_MATCHES = new Set(["/settings", "/settings/guide", "/notifications", "/onboarding", "/offline", "/c/"]);

export const INSTALL_NOTICE_SUB: Record<Exclude<InstallVariant, "hidden">, string> = {
  ios: "한 번만 해 두면 돼요",
  prompt: "버튼 한 번이면 설치돼요",
  manual: "한 번만 해 두면 돼요",
};

function isSlotScreen(pathname: string): boolean {
  const screen = screenFor(pathname);
  return !screen.hideNav && screen.variant !== "onb" && !SKIP_MATCHES.has(screen.match);
}

export function HoondokNoticeSlot() {
  const pathname = usePathname();
  const { signal, expanded } = useNoticeState();
  const install = useInstallCard();

  if (!isSlotScreen(pathname) || !signal?.isReadDone) return null;

  const variant = install.variant;
  const installNotice =
    variant !== "hidden"
      ? (isReadEnabled: boolean) => (
          <InstallNotice
            variant={variant}
            isReadEnabled={isReadEnabled}
            isExpanded={expanded === "install"}
            onInstall={() => void install.promptInstall()}
          />
        )
      : null;

  // iOS 는 홈 화면에 둬야 알림을 받으므로 설치 안내가 먼저다.
  if (installNotice && variant === "ios") return installNotice(false);
  // 알림을 물을 수 없으면 설치 안내(안드로이드·PC) 또는 로그인 제안(홈 화면 앱)이 같은 자리를 받는다.
  return (
    <PushPromptNotice
      isReadDone={signal.isReadDone}
      isExpanded={expanded === "push"}
      fallback={({ isReadEnabled }) =>
        installNotice ? installNotice(isReadEnabled) : <LoginPromptNotice returnTo={pathname} />
      }
    />
  );
}

const subscribeNever = () => () => {};
export const LOGIN_PROMPT_TITLE = "로그인하면 매일 말씀 알림을 받을 수 있어요";

/**
 * 홈 화면 앱(standalone)으로 연 비로그인 사람에게만 — 알림은 계정에 묶여 있어 로그인 없이는 켤 수 없다.
 * "나중에" 첫 번째 다음 날 한 번 더 묻고, 두 번이면 더 묻지 않는다(알림 제안과 같은 규칙).
 */
function LoginPromptNotice({ returnTo }: { returnTo: string }) {
  const router = useRouter();
  const { user, isLoading, isError } = useCurrentUser();
  const isApp = useSyncExternalStore(subscribeNever, isStandalone, () => false);
  const declines = useSyncExternalStore(subscribeLoginPrompt, readLoginPromptDeclines, () => null);
  const lastDeclinedOn = useSyncExternalStore(subscribeLoginPrompt, readLoginPromptLastDeclinedOn, () => null);
  const today = useKstDate();

  if (!isApp || user || isLoading || isError || declines === null) return null;
  if (declines >= LOGIN_PROMPT_MAX_DECLINES || (declines > 0 && lastDeclinedOn === today)) return null;

  return (
    <NoticeFrame
      lead={<LogIn size={20} />}
      title={LOGIN_PROMPT_TITLE}
      sub="기록도 계정에 남아 다른 기기에서 이어 볼 수 있어요"
      action={
        <HoondokButton isSmall onClick={() => router.push(onboardingHref(returnTo))}>
          로그인
        </HoondokButton>
      }
      closeLabel="나중에"
      onClose={recordLoginPromptDecline}
    />
  );
}

export const INSTALL_LATER_TITLE = "언제 다시 알려 드릴까요?";
const INSTALL_LATER_CHOICES = [
  { days: 3, label: "3일 뒤에" },
  { days: 7, label: "7일 뒤에" },
  { days: 30, label: "한 달 뒤에" },
] as const;

/**
 * 설치 안내 "나중에" — 다시 보일 때를 고른다. 고르지 않고 닫으면(배경막·Esc) 누른 횟수대로 3일 → 7일 → 30일.
 * "영영 보지 않기" 는 두지 않는다. "지금 설치 방법 보기" 는 숨기지 않고 설치 창 또는 방법 펼침으로 간다.
 */
function InstallLaterSheet({ onInstallNow, onDone }: { onInstallNow: () => void; onDone: () => void }) {
  // 고른 뒤 dialog 가 닫히며 onClose 가 한 번 더 와도 숨김을 두 번 기록하지 않게 한다.
  const isSettledRef = useRef(false);
  function settle(days?: number) {
    if (isSettledRef.current) return;
    isSettledRef.current = true;
    collapseNotice();
    dismissInstallCard(days);
    onDone();
  }
  return (
    <DialogSheet title={INSTALL_LATER_TITLE} onClose={() => settle()}>
      <p className="js-lede">설치해 두면 홈 화면에서 바로 열리고, 매일 말씀 알림도 받을 수 있어요</p>
      <div className="js-close__cta">
        {INSTALL_LATER_CHOICES.map((choice) => (
          <HoondokButton key={choice.days} variant="line" onClick={() => settle(choice.days)}>
            {choice.label}
          </HoondokButton>
        ))}
        <HoondokButton
          onClick={() => {
            isSettledRef.current = true;
            onInstallNow();
            onDone();
          }}
        >
          지금 설치 방법 보기
        </HoondokButton>
      </div>
    </DialogSheet>
  );
}

function InstallNotice({
  variant,
  isReadEnabled,
  isExpanded,
  onInstall,
}: {
  variant: Exclude<InstallVariant, "hidden">;
  isReadEnabled: boolean;
  isExpanded: boolean;
  onInstall: () => void;
}) {
  const [isLaterOpen, setIsLaterOpen] = useState(false);
  const owl = <HoondokMascot pose="welcome" size={40} fallback={<Smartphone size={20} />} />;

  if (isExpanded && variant !== "prompt") {
    // 펼침은 클릭 뒤에만 그려지므로 UA 를 바로 읽어도 hydration 과 어긋나지 않는다.
    const platform = installStepsPlatform(variant);
    const isDesktop = isDesktopManual(variant);
    return (
      <NoticeFrame
        lead={owl}
        title={isDesktop ? INSTALL_DESKTOP_HOWTO_TITLE : INSTALL_HOWTO_TITLE}
        sub={
          variant === "ios"
            ? "Safari 메뉴를 열었다 닫아도 여기 그대로 있어요"
            : isDesktop
              ? INSTALL_DESKTOP_WHY
              : INSTALL_WHY
        }
        closeLabel="접기"
        onClose={collapseNotice}
      >
        {variant === "ios" && <p className="notice-slot__text">{INSTALL_WHY}</p>}
        {platform ? (
          <InstallSteps platform={platform} isCompact />
        ) : (
          <p className="notice-slot__text">{INSTALL_CARD_BODY.manual}</p>
        )}
      </NoticeFrame>
    );
  }

  const isIos = variant === "ios";
  const title = isIos ? INSTALL_IOS_NOTICE_TITLE : isReadEnabled ? INSTALL_KEEP_PUSH_TITLE : INSTALL_CARD_TITLE;
  const sub = INSTALL_NOTICE_SUB[variant];

  return (
    <>
      <NoticeFrame
        lead={owl}
        title={title}
        sub={sub}
        action={
          variant === "prompt" ? (
            <HoondokButton isSmall onClick={onInstall}>
              {INSTALL_PROMPT_LABEL}
            </HoondokButton>
          ) : (
            <HoondokButton isSmall onClick={() => expandNotice("install")}>
              {INSTALL_HOWTO_LABEL}
            </HoondokButton>
          )
        }
        closeLabel="나중에"
        onClose={() => setIsLaterOpen(true)}
      />
      {isLaterOpen && (
        <InstallLaterSheet
          // 설치 창(beforeinstallprompt)은 이 클릭 안에서 바로 불러야 뜬다.
          onInstallNow={variant === "prompt" ? onInstall : () => expandNotice("install")}
          onDone={() => setIsLaterOpen(false)}
        />
      )}
    </>
  );
}
