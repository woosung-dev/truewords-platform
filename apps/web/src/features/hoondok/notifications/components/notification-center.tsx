"use client";

import { Sprout } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { type ReactNode, useRef } from "react";
import { HoondokMascot, type MascotPose } from "@/components/hoondok";
import { NoticesPanel } from "@/features/hoondok/notices/components/notices-panel";
import { handleSegmentKeyDown } from "@/features/hoondok/segmented-keyboard";
import { AccountLoadError } from "@/features/identity/account-load-error";
import { onboardingHref } from "@/features/identity/gate";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { formatKoreanTime } from "../format";
import { usePushNotifications } from "../use-push-notifications";
import { supportHint } from "./read-notification-card";

// 알림센터 = 알림 / 공지 두 탭. 보낸 알림 기록은 아직 서버에 없다 — 가짜 목록이나 안 읽음 숫자를 만들지 않고,
// 빈 상태에서 할 수 있는 일(알림 켜기·시간 변경)만 보인다. 공지는 게시판(API-HD-078)이다.
// 모양은 확정 시안(minimalist v2): 카드 상자 없이 상태 한 줄 + 열린 빈 상태, 설정은 상태 줄의 "변경" 하나로 간다.
// 탭·분류는 주소(?tab=notices&category=)에 남겨, 공지 상세에서 뒤로 오면 보던 공지 목록이 열린다.

const TABS = [
  { id: "alerts", label: "알림" },
  { id: "notices", label: "공지" },
] as const;
export type NotificationTabId = (typeof TABS)[number]["id"];

/** 주소의 tab 값 → 탭. 모르는 값은 알림 탭이다. */
export function parseNotificationTab(value: string | undefined): NotificationTabId {
  return value === "notices" ? "notices" : "alerts";
}

function centerHref(tab: NotificationTabId, category: string | null): string {
  if (tab === "alerts") return "/notifications";
  const params = new URLSearchParams({ tab });
  if (category) params.set("category", category);
  return `/notifications?${params}`;
}

export function NotificationCenter() {
  // 같은 화면에서 전체 메뉴로 이동해도 주소에 맞는 탭·분류가 열린다.
  const searchParams = useSearchParams();
  const tab = parseNotificationTab(searchParams.get("tab") ?? undefined);
  const category = tab === "notices" ? searchParams.get("category") || null : null;
  const lastCategory = useRef<string | null>(null);

  function go(nextTab: NotificationTabId, nextCategory: string | null) {
    if (nextTab === "alerts") lastCategory.current = category;
    // Next 가 history.replaceState 를 라우터와 맞춰 준다 — 서버 왕복·스크롤 이동 없이 주소만 바꾼다.
    // 뒤로 오면 이 주소로 돌아오므로 보던 탭·분류가 다시 열린다
    window.history.replaceState(null, "", centerHref(nextTab, nextCategory));
  }

  return (
    <section className="col ra-page ra-nc">
      <div className="pill-seg nc-tabs" role="tablist" onKeyDown={handleSegmentKeyDown} aria-label="알림 종류">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={`nc-tab-${item.id}`}
            aria-selected={tab === item.id}
            tabIndex={tab === item.id ? 0 : -1}
            aria-controls="nc-panel"
            className={tab === item.id ? "is-on" : undefined}
            onClick={() => {
              if (item.id !== tab) go(item.id, lastCategory.current);
            }}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div id="nc-panel" className="ra-page" role="tabpanel" aria-labelledby={`nc-tab-${tab}`}>
        {tab === "alerts" ? (
          <AlertsPanel />
        ) : (
          <NoticesPanel
            category={category}
            onCategoryChange={(next) => go("notices", next)}
            empty={
              <EmptyState
                pose="reading"
                title="아직 공지가 없어요"
                body="업데이트·점검 소식이 생기면 여기에 모아 둘게요."
              />
            }
          />
        )}
      </div>
    </section>
  );
}

function EmptyState({
  pose,
  title,
  body,
  children,
}: {
  pose: MascotPose;
  title: string;
  body: string;
  children?: ReactNode;
}) {
  return (
    <div className="nc-empty">
      <HoondokMascot
        pose={pose}
        size={88}
        fallback={
          <span className="ra-empty__ic" aria-hidden="true">
            <Sprout size={28} />
          </span>
        }
      />
      <h2 className="nc-empty__t">{title}</h2>
      <p className="nc-empty__b">{body}</p>
      {children}
    </div>
  );
}

/** 상태 한 줄 — 왼쪽 글, 오른쪽 링크(있을 때만). 아래 얇은 선으로 목록·빈 상태와 나눈다 */
function StatusLine({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="nc-line">
      <p className="nc-line__t">{children}</p>
      {action}
    </div>
  );
}

function AlertsPanel() {
  const { user, isLoading, isError, refetch } = useCurrentUser();
  if (isLoading)
    return <span className="skeleton ac-skel--hero" role="status" aria-busy="true" aria-label="불러오는 중" />;
  if (!user && isError) return <AccountLoadError onRetry={() => void refetch()} />;
  if (!user) {
    return (
      <EmptyState
        pose="welcome"
        title="로그인하면 훈독하기 알림을 받을 수 있어요"
        body="정한 시간에 하루 한 번 알려드려요."
      >
        <Link className="btn btn-primary ac-chunky nc-empty__btn" href={onboardingHref("/notifications")}>
          로그인하고 알림 설정하기
        </Link>
      </EmptyState>
    );
  }
  return <SignedInAlerts />;
}

// 로그인한 뒤에만 그린다 — 알림 수신 설정 조회가 로그인 전 방문에서 나가지 않게 한다
function SignedInAlerts() {
  const push = usePushNotifications();

  // 설정 카드(ReadNotificationCard)와 같은 안내
  if (push.support === "ready" && push.isPrefsSettled && !push.isPrefsReady) {
    return (
      <p className="st-note" role="alert">
        알림 설정을 불러오지 못했어요.{" "}
        <button className="ra-hint" type="button" onClick={push.retryPrefs}>
          다시 시도
        </button>
      </p>
    );
  }

  // 설정 판정 전, 또는 켤 수 있는데 서버 수신 설정을 아직 못 읽었으면 "꺼짐" 이라 단정하지 않는다
  if (push.support === null || (push.support === "ready" && !push.isPrefsReady)) {
    return <span className="skeleton ac-skel--hero" role="status" aria-busy="true" aria-label="불러오는 중" />;
  }

  if (push.prefs.read_enabled) {
    return (
      <StatusLine
        action={
          <Link className="nc-line__link" href="/settings">
            변경
          </Link>
        }
      >
        매일 <b>{formatKoreanTime(push.prefs.read_time)}</b>에 알려드려요
      </StatusLine>
    );
  }

  return (
    <>
      <StatusLine>
        훈독하기 알림이 <b>꺼져 있어요</b>
      </StatusLine>
      <EmptyState pose="rest" title="켜 두면 아침마다 알려드려요" body="정한 시간에 하루 한 번 알려드려요.">
        {push.support === "ready" ? (
          <>
            <button
              type="button"
              className="btn btn-primary ac-chunky nc-empty__btn"
              disabled={push.isSaving}
              // 권한 요청은 이 클릭 안에서 바로 시작된다(iOS 제스처 요건) — enable 앞에 await 를 두지 않는다
              onClick={() => push.enable()}
            >
              훈독하기 알림 켜기
            </button>
            {push.message && (
              <p className="nc-empty__b" role="status">
                {push.message}
              </p>
            )}
          </>
        ) : (
          <p className="nc-empty__b">
            {push.support === "disabled" ? "알림 준비가 아직 끝나지 않았어요." : supportHint(push.support)}
          </p>
        )}
      </EmptyState>
    </>
  );
}
