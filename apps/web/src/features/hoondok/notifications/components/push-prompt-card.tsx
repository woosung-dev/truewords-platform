"use client";

import { BellRing, Smartphone } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useState, useSyncExternalStore } from "react";
import { HoondokButton } from "@/components/hoondok";
import { INSTALL_HOWTO_LABEL, InstallSteps } from "@/features/hoondok/install/components/install-card";
import { inAppBrowser } from "@/features/hoondok/install/platform";
import { NoticeFrame } from "@/features/hoondok/notice/components/notice-frame";
import { collapseNotice, expandNotice } from "@/features/hoondok/notice/notice-store";
import { useKstDate } from "@/features/hoondok/use-kst-date";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { formatKoreanTime } from "../format";
import { kstMinutesNow, nearestPreset } from "../presets";
import { type PushPromptPlacement, pushPromptVariant } from "../push-prompt-policy";
import {
  readPushPromptDeclines,
  readPushPromptLastDeclinedOn,
  recordPushPromptDecline,
  subscribePushPrompt,
} from "../push-prompt-storage";
import { usePushNotifications } from "../use-push-notifications";
import { ReadTimeList } from "./read-time-picker";

// 알림 받기 제안 — 하단 안내 자리(HoondokNoticeSlot)가 설치 안내가 없을 때만 그린다. 노출 조건은 push-prompt-policy 한 곳이다.
// 접힌 한 줄 → "시각 고르기" 로 같은 자리에서 펼쳐 추천 4칸 중 하나를 고른다(지금 KST 와 가장 가까운 칸을 미리 고름).
// 켜기는 설정 토글과 같은 usePushNotifications().enable — 권한 요청이 클릭 핸들러 안에서 시작된다.
// 알림 제안을 할 수 없으면(비로그인·인앱·이미 켬·지원 안 함·두 번 거절) fallback 이 같은 자리를 받는다 — 하단 안내 자리가
// 설치 안내·로그인 제안을 넘긴다. 판정이 끝나기 전에는 둘 다 그리지 않아 서로 번쩍이지 않는다.
// 겉(PushPromptNotice)은 계정·인앱만 보고, 속(PushPromptBody)만 알림 훅을 부른다 — 비로그인·인앱 방문은 알림 요청을 만들지 않는다.
export const PUSH_PROMPT_TITLE = "매일 언제 훈독을 알려 드릴까요?";
export const PUSH_PROMPT_SUB = "브라우저 그대로 알림을 받을 수 있어요";
export const PUSH_PROMPT_IOS_TITLE = "iPhone·iPad 는 홈 화면에 추가해야 알림을 받을 수 있어요";
const SETTINGS_PATH = "/settings";
// 발송기(push_sender.TITLE_TEXT)가 보내는 제목과 같다 — 말씀 본문·신앙 맥락이 잠금 화면에 드러나지 않는다.
const PUSH_TITLE_PREVIEW = "오늘 읽을 말씀이 있어요";

const subscribeNever = () => () => {};
const isInAppSnapshot = () => inAppBrowser() !== null;

type Phase = "idle" | "requested" | "dismissed";

/** 카드가 처음 그려질 때의 KST 시각에 가장 가까운 칸 — 열어 둔 사이에 칸이 저절로 바뀌지 않는다. */
const initialReadTime = () => nearestPreset(kstMinutesNow()).time;

/** 알림 제안을 하지 않을 때 같은 자리에 그릴 안내. isReadEnabled = 이 계정이 이미 알림을 켰다 */
export type PushPromptFallback = (state: { isReadEnabled: boolean }) => ReactNode;
type PushPromptProps = {
  placement: PushPromptPlacement;
  isReadDone?: boolean;
  isExpanded?: boolean;
  fallback?: PushPromptFallback;
};
export const PUSH_PROMPT_PICK_LABEL = "시각 고르기";

/**
 * 겉: 로그인 확인 중·비로그인·인앱 브라우저면 아무것도 그리지 않고 알림 훅도 부르지 않는다.
 * `/hoondok/push/config`·`/hoondok/me/notifications` 는 로그인한 일반 브라우저 방문에서만 나간다.
 */
export function PushPromptNotice(props: PushPromptProps) {
  const { user, isLoading } = useCurrentUser();
  const isInAppBrowser = useSyncExternalStore(subscribeNever, isInAppSnapshot, () => false);
  if (!user && isLoading) return null;
  if (!user || isInAppBrowser) return props.fallback?.({ isReadEnabled: false }) ?? null;
  return <PushPromptBody {...props} />;
}

function PushPromptBody({ placement, isReadDone = false, isExpanded = false, fallback }: PushPromptProps) {
  const push = usePushNotifications();
  // 서버·hydration 첫 렌더는 null(숨김) — 클라이언트가 저장소를 읽은 뒤에 그린다.
  const declines = useSyncExternalStore(subscribePushPrompt, readPushPromptDeclines, () => null);
  const lastDeclinedOn = useSyncExternalStore(subscribePushPrompt, readPushPromptLastDeclinedOn, () => null);
  const today = useKstDate();
  const [phase, setPhase] = useState<Phase>("idle");
  const [readTime, setReadTime] = useState(initialReadTime);

  const variant = pushPromptVariant({
    placement,
    isSignedIn: push.isSignedIn,
    isPrefsReady: push.isPrefsReady,
    isReadEnabled: push.prefs.read_enabled,
    support: push.support,
    declines,
    isDeclinedToday: lastDeclinedOn === today,
    isReadDone,
  });

  // "알림 받기" 를 누른 뒤에는 정책이 숨김으로 바뀌어도(켜짐·권한 거절) 결과를 이 자리에서 알려야 한다.
  // 나중에·닫기 뒤에는 같은 자리를 fallback(설치 안내)에 넘긴다 — 알림을 켠 뒤라면 "끊기지 않게" 문구가 된다.
  if (phase === "dismissed") return fallback?.({ isReadEnabled: push.isPrefsReady && push.prefs.read_enabled }) ?? null;
  if (phase === "idle" && variant === "hidden") {
    // 판정 재료(서버 설정·저장소·알림 설정)를 다 읽기 전에는 아무것도 그리지 않는다 — 알림 제안 자리에 설치 안내가 번쩍이지 않게.
    const canAsk = push.support === "ready" || push.support === "ios-not-installed";
    if (push.support === null || declines === null || (canAsk && !push.isPrefsSettled)) return null;
    return fallback?.({ isReadEnabled: push.isPrefsReady && push.prefs.read_enabled }) ?? null;
  }

  function later() {
    recordPushPromptDecline();
    collapseNotice();
    setPhase("dismissed");
  }
  function close() {
    collapseNotice();
    setPhase("dismissed");
  }

  if (phase === "requested" && push.prefs.read_enabled) {
    // 오늘 이미 읽었으면 발송기가 오늘은 건너뛴다 — 그때만 "내일" 이 정확하다.
    const when = `${isReadDone ? "내일" : "매일"} ${formatKoreanTime(push.prefs.read_time)}`;
    return (
      <NoticeFrame
        tone="done"
        isStatus
        lead={<BellRing size={18} />}
        title={`${when}에 알려 드릴게요`}
        sub={
          <Link className="push-prompt__link" href={SETTINGS_PATH} onClick={close}>
            시각은 설정에서 바꿀 수 있어요
          </Link>
        }
        closeLabel="닫기"
        onClose={close}
      />
    );
  }

  // 정책이 보여 준 자리라면 ios 변형 ⇔ ios-not-installed 다 (권한을 물을 수 없어 "알림 받기" 가 없다).
  const isIos = push.support === "ios-not-installed";
  const lead = isIos ? <Smartphone size={20} /> : <BellRing size={20} />;
  const title = isIos ? PUSH_PROMPT_IOS_TITLE : PUSH_PROMPT_TITLE;
  // 접힌 한 줄은 "설치 없이도 된다" 를, 펼친 뒤에는 잠금 화면에 보일 문구를 알려 준다.
  const sub = isIos ? undefined : PUSH_PROMPT_SUB;
  const expandedSub = isIos ? undefined : `잠금 화면에는 '${PUSH_TITLE_PREVIEW}' 처럼 보여요`;
  // 권한 거절 등 결과 안내는 접혀 있어도 보여야 한다.
  const message = push.message && (
    <p className="st-note" role="alert">
      {push.message}
    </p>
  );

  if (!isExpanded) {
    return (
      <NoticeFrame
        lead={lead}
        title={title}
        sub={sub}
        action={
          (isIos || push.support === "ready") && (
            <HoondokButton isSmall onClick={() => expandNotice("push")}>
              {isIos ? INSTALL_HOWTO_LABEL : PUSH_PROMPT_PICK_LABEL}
            </HoondokButton>
          )
        }
        closeLabel="나중에"
        onClose={later}
      >
        {message || undefined}
      </NoticeFrame>
    );
  }

  return (
    <NoticeFrame lead={lead} title={title} sub={expandedSub} closeLabel="접기" onClose={collapseNotice}>
      {isIos && <InstallSteps platform="ios" isCompact />}
      {!isIos && push.support === "ready" && (
        <>
          <fieldset className="st-time__fs" aria-label="알림 받을 시각">
            <ReadTimeList value={readTime} onChange={setReadTime} disabled={push.isSaving} />
          </fieldset>
          <HoondokButton
            isLoading={push.isSaving}
            onClick={() => {
              setPhase("requested");
              // 권한 요청이 이 클릭 안에서 동기적으로 시작된다 (usePushNotifications.enable)
              push.enable(readTime);
            }}
          >
            {formatKoreanTime(readTime)}에 알림 받기
          </HoondokButton>
        </>
      )}
      {message}
      <button className="push-prompt__later" type="button" onClick={later} disabled={push.isSaving}>
        나중에
      </button>
    </NoticeFrame>
  );
}
