"use client";

import { Bell, Check, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { isIos, isStandalone } from "@/features/hoondok/install/platform";
import { onboardingHref } from "@/features/identity/gate";
import { formatKoreanTime } from "../format";
import { PUSH_MESSAGES, type usePushNotifications } from "../use-push-notifications";
import { ReadTimeList } from "./read-time-picker";

// 훈독하기 알림 카드 (SCR-PWA-015, PLAN-HD-006). 실제로 켜고 끄는 알림은 이 한 종류뿐이다.
// 시각은 추천 4칸을 누르면 바로, 다른 시각은 시트의 "이 시각으로 정하기" 로 PUT 한 번 저장한다.
export type PushState = ReturnType<typeof usePushNotifications>;

const SETTINGS_PATH = "/settings";
const SOON = "준비 중";
export const READ_TITLE = "훈독하기 알림";
export const READ_DESCRIPTION = "정한 시간에 하루 한 번 알려드려요";
export const READ_TIME_QUESTION = "언제 알려 드릴까요?";
export const SAVED_TEXT = "저장했어요";

/** 켤 수 없는 이유를 글자로 밝힌다 — 꺼진 토글만으로는 왜인지 알 수 없다 (DES §3.3). */
export const SUPPORT_HINTS = {
  unsupported: "이 브라우저는 알림을 지원하지 않아요",
  "ios-not-installed": "홈 화면에 추가한 뒤 켤 수 있어요",
  // 어디를 눌러야 하는지까지 적는다. 홈 화면 앱이면 브라우저 주소창이 없어 기기 설정 경로가 다르다 — deniedHint 가 고른다.
  denied: "주소창 왼쪽 아이콘 → 권한(사이트 설정) → 알림을 허용해 주세요",
} as const;

export const DENIED_HINT_APP = {
  ios: "설정 앱 → 알림 → 훈독에서 알림 허용을 켜 주세요",
  android: "기기 설정 → 애플리케이션 → 훈독 → 알림을 켜 주세요",
} as const;

/** 켤 수 없는 이유 한 줄. 차단(denied)은 지금 열린 곳(브라우저 탭 / 홈 화면 앱)에 맞는 설정 경로를 고른다. */
export function supportHint(support: keyof typeof SUPPORT_HINTS): string {
  if (support === "denied" && isStandalone()) return isIos() ? DENIED_HINT_APP.ios : DENIED_HINT_APP.android;
  return SUPPORT_HINTS[support];
}

export function ReadNotificationCard({ push }: { push: PushState }) {
  const isReady = push.support === "ready";
  const hasPrefsError = isReady && push.isSignedIn && push.isPrefsSettled && !push.isPrefsReady;
  const isActive = isReady && push.isSignedIn && push.isPrefsReady;
  const isPending = push.support === "disabled";
  const hint =
    push.support && push.support in SUPPORT_HINTS ? supportHint(push.support as keyof typeof SUPPORT_HINTS) : null;
  const isOn = isActive && push.prefs.read_enabled;

  // 이 화면에서 마지막으로 누른 것과 고른 시각. 저장 중에는 고른 칸을 먼저 보여 주고(되튀지 않게),
  // 저장이 끝나면 서버 값이 기준이다 — 실패하면 원래 칸으로 돌아간다.
  const [lastAction, setLastAction] = useState<"toggle" | "time" | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const isTimeSaving = push.isSaving && lastAction === "time";
  const readTime = isTimeSaving && picked ? picked : push.prefs.read_time;
  const isSaved = lastAction === "time" && !push.isSaving && !push.message && picked === push.prefs.read_time;

  function saveTime(time: string) {
    setLastAction("time");
    setPicked(time);
    push.setReadTime(time);
  }

  if (push.isUserLoading || !push.support)
    return <div className="skeleton ra-row" role="status" aria-busy="true" aria-label="알림 확인 중" />;

  if (!push.isSignedIn) {
    if (!isReady) {
      return (
        <div className="ra-row">
          <Bell size={20} aria-hidden="true" />
          <div className="ra-row__bd">
            <b className="ra-row__t">{READ_TITLE}</b>
            <span className="ra-row__d">{hint ?? SOON}</span>
          </div>
        </div>
      );
    }
    return (
      <Link className="ra-option" href={onboardingHref(SETTINGS_PATH)}>
        <Bell size={20} aria-hidden="true" />
        <b>로그인하고 알림 설정하기</b>
        <ChevronRight size={18} aria-hidden="true" />
      </Link>
    );
  }

  return (
    <>
      <div className="ra-row">
        <Bell size={20} aria-hidden="true" />
        <div className="ra-row__bd">
          <b className="ra-row__t">
            {READ_TITLE}
            {isOn && <span className="ra-clock">{formatKoreanTime(readTime)}</span>}
          </b>
          <span className="ra-row__d">{isOn ? "마친 날에는 알리지 않아요" : READ_DESCRIPTION}</span>
        </div>
        <span className="ra-row__side">
          {isPending && <span className="ra-soon">{SOON}</span>}
          <button
            className="toggle"
            type="button"
            disabled={!isActive || push.isSaving}
            aria-disabled={!isActive || push.isSaving}
            aria-pressed={isOn}
            aria-label={READ_TITLE}
            onClick={() => {
              setLastAction("toggle");
              push.toggle(!push.prefs.read_enabled);
            }}
          />
        </span>
      </div>

      <div className="ra-sub">
        {isActive ? (
          <>
            {/* 꺼져 있거나 켜고 끄는 중이면 칸 전체가 비활성이다. 시각 저장 중에는 막지 않는다 —
                막으면 화살표 키로 옮기던 포커스가 사라진다(저장은 훅이 한 줄로 세운다). */}
            <fieldset className="st-time__fs" disabled={!isOn || (push.isSaving && lastAction === "toggle")}>
              <legend className="sr-only">{READ_TIME_QUESTION}</legend>
              <ReadTimeList
                compact
                value={readTime}
                onChange={(time) => {
                  if (time !== readTime) saveTime(time);
                }}
              />
            </fieldset>

            {isOn && (
              <p className="st-sum" role="status">
                <span className="sr-only">매일 {formatKoreanTime(readTime)}에 알려드려요</span>
                {isSaved && (
                  <span className="st-sum__saved">
                    <Check size={15} aria-hidden="true" />
                    {SAVED_TEXT}
                  </span>
                )}
              </p>
            )}
          </>
        ) : hasPrefsError ? (
          <p className="st-note" role="alert">
            알림 설정을 불러오지 못했어요.{" "}
            <button className="ra-hint" type="button" onClick={push.retryPrefs}>
              다시 시도
            </button>
          </p>
        ) : (
          <button className="st-sub" type="button" disabled aria-disabled="true">
            <span className="st-sub__k">시간</span>
            <span className="st-sub__v">{formatKoreanTime(push.prefs.read_time)}</span>
          </button>
        )}

        {hint && (
          <p className="st-note" role="status">
            {hint}
          </p>
        )}
        {isActive && push.isDeviceMissing && (
          <div className="ra-device">
            <span role="status">{PUSH_MESSAGES.otherDevice}</span>
            <button
              type="button"
              className="ra-hint"
              disabled={push.isSaving}
              onClick={() => {
                setLastAction("toggle");
                push.enable();
              }}
            >
              여기서 받기
            </button>
          </div>
        )}
        {push.message && (
          <p className="st-note" role="alert">
            {push.message}
          </p>
        )}
      </div>
    </>
  );
}
