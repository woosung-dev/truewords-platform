"use client";

import { Check } from "lucide-react";
import { useEffect, useState } from "react";
import { HoondokButton, HoondokMascot } from "@/components/hoondok";
import { inAppBrowser } from "../platform";
import { markInstalled } from "../storage";
import { useInstallCard } from "../use-install-card";
import {
  INSTALL_CARD_BODY,
  INSTALL_DESKTOP_HOWTO_TITLE,
  INSTALL_DESKTOP_WHY,
  INSTALL_HOWTO_TITLE,
  INSTALL_PROMPT_LABEL,
  INSTALL_WHY,
  InstallSteps,
  installStepsPlatform,
  isDesktopManual,
} from "./install-card";

// `?install` 로 연 링크 전용 설치 안내 (hoondok layout 에 마운트). 공지·단톡방에 "설치 링크" 를 돌릴 때,
// 하단 작은 안내(두 번째 방문부터)를 기다리지 않고 첫 화면에서 바로 단계를 보여 준다. 다 하면 완료 화면으로 끝낸다 —
// 브라우저 탭에 남은 사람이 "이제 홈 화면 아이콘으로 열면 된다" 는 걸 알고 떠나게 한다.
// 이미 홈 화면 앱이거나 인앱이면 그리지 않는다(useInstallCard 가 hidden) — 인앱은 상단 배너가 먼저 브라우저를 바꾸게 한다.
export const INSTALL_GUIDE_PARAM = "install";
export const INSTALL_GUIDE_DONE_LABEL = "추가했어요";
export const INSTALL_GUIDE_LATER_LABEL = "나중에";
export const INSTALL_DONE_TITLE = "홈 화면에 추가했어요";
export const INSTALL_DONE_BODY = "이제 홈 화면의 훈독 아이콘으로 열어 주세요. 이 창은 닫아도 돼요.";

/** 주소에서 ?install 을 지운다 — 새로고침·공유 때 안내가 다시 뜨지 않게. */
function dropParam(): void {
  const url = new URL(window.location.href);
  url.searchParams.delete(INSTALL_GUIDE_PARAM);
  window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
}

export function HoondokInstallGuide() {
  const { variant, promptInstall } = useInstallCard({ isAlwaysVisible: true });
  const [stage, setStage] = useState<"closed" | "steps" | "done">("closed");

  // 검색 파라미터는 마운트 뒤에 읽는다 — 서버 렌더와 어긋나지 않게. 한 번 열면 주소에서 지운다.
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has(INSTALL_GUIDE_PARAM)) return;
    // 인앱에서는 지우지 않는다 — 배너의 Chrome·외부 브라우저 열기가 이 주소를 그대로 넘겨 거기서 안내가 뜨게.
    if (inAppBrowser()) return;
    dropParam();
    // biome-ignore lint/nursery/useReactCompiler: window.location 을 마운트 뒤에 읽어 맞추는 외부 상태 동기화(렌더 중에 읽으면 hydration 불일치)
    setStage("steps");
  }, []);

  if (stage === "closed") return null;
  // 완료 화면은 standalone 판정과 무관하게 남긴다(설치 직후 이 탭에 머무는 사람용).
  if (stage === "steps" && variant === "hidden") return null;

  function finish() {
    markInstalled();
    setStage("done");
  }

  async function installNow() {
    // 거절하면 variant 가 manual 로 내려가 같은 화면에 단계가 보인다.
    if (await promptInstall()) setStage("done");
  }

  if (stage === "done") {
    return (
      <div className="install-guide" role="dialog" aria-modal="true" aria-labelledby="install-guide-title">
        <div className="install-guide__card">
          <span className="install-guide__done-ic" aria-hidden="true">
            <Check size={28} />
          </span>
          <h2 className="install-guide__title" id="install-guide-title">
            {INSTALL_DONE_TITLE}
          </h2>
          <p className="install-guide__body">{INSTALL_DONE_BODY}</p>
          <div className="install-guide__actions">
            <HoondokButton onClick={() => setStage("closed")}>확인</HoondokButton>
          </div>
        </div>
      </div>
    );
  }

  // 안드로이드는 Chrome 이 설치 창을 내주면(prompt) 버튼 하나로 끝난다. 아직 안 내줬으면 수동 단계를 보이다가,
  // 몇 초 뒤 beforeinstallprompt 가 오면 같은 화면이 버튼으로 바뀐다(useInstallCard 구독).
  const platform = installStepsPlatform(variant);
  const isDesktop = isDesktopManual(variant);
  return (
    <div className="install-guide" role="dialog" aria-modal="true" aria-labelledby="install-guide-title">
      <div className="install-guide__card">
        <span className="install-guide__owl" aria-hidden="true">
          <HoondokMascot pose="welcome" size={72} fallback={null} />
        </span>
        <h2 className="install-guide__title" id="install-guide-title">
          {isDesktop ? INSTALL_DESKTOP_HOWTO_TITLE : INSTALL_HOWTO_TITLE}
        </h2>
        <p className="install-guide__body">{isDesktop ? INSTALL_DESKTOP_WHY : INSTALL_WHY}</p>
        {variant === "prompt" ? null : platform ? (
          <InstallSteps platform={platform} />
        ) : (
          <p className="install-guide__body">{INSTALL_CARD_BODY.manual}</p>
        )}
        <div className="install-guide__actions">
          {variant === "prompt" ? (
            <HoondokButton onClick={() => void installNow()}>{INSTALL_PROMPT_LABEL}</HoondokButton>
          ) : (
            <HoondokButton onClick={finish}>{INSTALL_GUIDE_DONE_LABEL}</HoondokButton>
          )}
          <HoondokButton variant="ghost" onClick={() => setStage("closed")}>
            {INSTALL_GUIDE_LATER_LABEL}
          </HoondokButton>
        </div>
      </div>
    </div>
  );
}
