"use client";

import { Download, Ellipsis, EllipsisVertical, Menu, Share, Smartphone, SquarePlus } from "lucide-react";
import type { ReactNode } from "react";
import { HoondokButton, HoondokMascot } from "@/components/hoondok";
import { type InstallVariant, useInstallCard } from "../use-install-card";

// 설치 문구는 이 파일 한 곳에서만 고친다 — 설정 카드·하단 안내 자리·알림 제안(iOS 미설치)이 같이 쓴다.
export const INSTALL_CARD_TITLE = "홈 화면에 추가하면 앱처럼 바로 열려요";
// 훈독 완료 직후 — 방금 마친 사람에게 "내일" 을 약속하는 자리라 문장도 내일을 말한다.
export const INSTALL_AFTER_READ_TITLE = "오늘 훈독을 마쳤어요";
export const INSTALL_AFTER_READ_SUB = "홈 화면에 두면 내일 아침 바로 이어 읽어요";
export const INSTALL_HOWTO_LABEL = "방법 보기";
export const INSTALL_HOWTO_TITLE = "홈 화면에 추가하는 방법";
// 안드로이드 Chrome 이 설치 창(beforeinstallprompt)을 내줬을 때 모든 자리의 버튼 이름 — 누르면 바로 설치 창이 뜬다.
export const INSTALL_PROMPT_LABEL = "앱 설치";

export const INSTALL_CARD_BODY: Record<Exclude<InstallVariant, "hidden">, string> = {
  // iOS 26+ Safari 기본 배치는 공유 버튼이 숨어 있다 — 주소창 메뉴(≡/⋯)에서 공유 → 더 보기로 들어간다.
  ios: "주소창의 메뉴(≡ 또는 ⋯)나 공유 버튼을 누르고, 공유 → 더 보기에서 '홈 화면에 추가'를 고르세요.",
  prompt: "앱처럼 설치해 두면 주소창 없이 바로 훈독할 수 있어요.",
  manual: "Chrome 이나 Safari 에서 이 주소를 열고, 브라우저 메뉴의 '홈 화면에 추가'(또는 '앱 설치')를 고르세요.",
};

// iPhone 은 버튼 하나로 설치할 수 없다. 웹은 Safari 버튼을 가리킬 수 없고 메뉴 아이콘도 탭 배치마다 달라서
// (iOS 27 기본 배치는 주소창 왼쪽 ≡) 화살표 없이 단계만 하단 안내 자리에 펼쳐 둔다.
// 마지막 단계("추가"로 끝)를 적어 둔다 — 시트가 한 번 더 뜨는 데서 멈추는 사람이 많다.
export const IOS_INSTALL_STEPS = [
  "주소창의 메뉴(≡ 또는 ⋯)나 공유 버튼 누르기",
  "공유 → 아래쪽 '더 보기'",
  "'홈 화면에 추가' 누르기",
  "오른쪽 위 '추가'를 누르면 끝",
];

// 안드로이드는 설치 버튼(beforeinstallprompt)이 안 뜬 경우의 수동 단계. Chrome·삼성 인터넷 모두 메뉴 이름이 둘 중 하나다.
export const ANDROID_INSTALL_STEPS = [
  "오른쪽 위 메뉴(⋮) 누르기",
  "'홈 화면에 추가' 또는 '앱 설치' 고르기",
  "'설치'나 '추가'를 누르면 끝",
];

// 단계마다 화면에서 찾을 모양을 옆에 그린다 — 글보다 아이콘을 먼저 찾는 사람이 많다. 순서는 위 단계 문구와 같다.
const IOS_STEP_ICONS: ReactNode[] = [
  <>
    <Menu size={18} />
    <Ellipsis size={18} />
    <Share size={18} />
  </>,
  <Share key="share" size={18} />,
  <SquarePlus key="add" size={18} />,
  <span key="done" className="install-steps__word">
    추가
  </span>,
];
const ANDROID_STEP_ICONS: ReactNode[] = [
  <EllipsisVertical key="menu" size={18} />,
  <>
    <SquarePlus size={18} />
    <Download size={18} />
  </>,
  <span key="done" className="install-steps__word">
    설치
  </span>,
];

/** 설치 단계 목록 — 번호 · 문구 · 찾을 모양. ?install 안내와 하단 안내 자리가 같이 쓴다. */
export function InstallSteps({ platform, isCompact = false }: { platform: "ios" | "android"; isCompact?: boolean }) {
  const steps = platform === "ios" ? IOS_INSTALL_STEPS : ANDROID_INSTALL_STEPS;
  const icons = platform === "ios" ? IOS_STEP_ICONS : ANDROID_STEP_ICONS;
  return (
    <ol className={isCompact ? "install-steps install-steps--compact" : "install-steps"}>
      {steps.map((step, index) => (
        <li key={step} className="install-steps__item">
          <span className="install-steps__num" aria-hidden="true">
            {index + 1}
          </span>
          <span className="install-steps__text">{step}</span>
          <span className="install-steps__ic" aria-hidden="true">
            {icons[index]}
          </span>
        </li>
      ))}
    </ol>
  );
}

// 왜 설치하는지 한 줄. iPhone 은 홈 화면 앱에서만 웹 푸시를 받는다 — 사실 그대로 알림을 이유로 든다.
export const INSTALL_WHY = "홈 화면에서 열어야 아침 훈독 알림을 받을 수 있어요";

/**
 * 설정 화면(SCR-PWA-015)의 설치 안내. 사용자가 스스로 찾아온 자리라 자격·"나중에" 숨김·설치 기록과 무관하게 보인다.
 * standalone 이면 null — 호출자가 "이미 홈 화면에서 열었어요" 한 줄로 바꾼다. 다른 화면의 권유는 하단 안내 자리가 맡는다.
 */
export function InstallCard() {
  const { variant, promptInstall } = useInstallCard({ isAlwaysVisible: true });
  if (variant === "hidden") return null;

  return (
    <section className="card install" aria-labelledby="hoondok-install-title">
      <div className="install__hd">
        <span className="install__ic" aria-hidden="true">
          {/* 부엉이(인사 포즈)는 장식이다 — 플래그가 꺼져 있으면 기존 폰 아이콘 */}
          <HoondokMascot pose="welcome" size={48} fallback={<Smartphone size={24} />} />
        </span>
        <div className="install__bd">
          <h2 className="install__title" id="hoondok-install-title">
            {INSTALL_CARD_TITLE}
          </h2>
          <p className="install__body">{INSTALL_CARD_BODY[variant]}</p>
        </div>
      </div>
      {variant === "prompt" && (
        <div className="install__actions">
          <HoondokButton isSmall onClick={() => void promptInstall()}>
            {INSTALL_PROMPT_LABEL}
          </HoondokButton>
        </div>
      )}
    </section>
  );
}
