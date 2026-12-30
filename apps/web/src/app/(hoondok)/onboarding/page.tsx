"use client";

// SCR-PWA-001 온보딩 — 로그인은 구글·카카오로 계속하기(가입·로그인 공통) 둘이다. 두 계정을 하나로 합치지 않는다.
// 비밀번호 가입은 서버가 닫았고(410), 예전 이메일 계정은 리셋하기로 해 화면의 비밀번호 로그인도 없앴다.
// 교회 선택·약관 동의 체크는 비범위(DEC-PWA-001 확정 전).
import { AlertCircle } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState, useSyncExternalStore } from "react";
import { HoondokButton } from "@/components/hoondok";
import { KAKAO_OPEN_LABEL } from "@/features/hoondok/install/components/in-app-browser-banner";
import { externalNavigation, inAppBrowser, kakaoOpenExternalUrl } from "@/features/hoondok/install/platform";
import { clearKeepIntent } from "@/features/hoondok/meditate/guest-draft";
import { ReadingScene } from "@/features/hoondok/personal/components/reading-scene";
import { safeReturnTo } from "@/features/identity/gate";
import { LogoutConfirmation } from "@/features/identity/logout-confirmation";
import { isInAppBrowser, oauthErrorMessage, oauthStartErrorMessage, startOAuth } from "@/features/identity/oauth";
import { SocialLoginButtons, type SocialProvider } from "@/features/identity/social-login-buttons";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { useLogout } from "@/features/identity/use-logout";

const subscribeNever = () => () => {};
// 서버·hydration 첫 렌더는 false(일반 안내)이고 클라이언트에서 UA 를 읽는다.
const inAppSnapshot = () => isInAppBrowser(navigator.userAgent);

function ErrorHint({ message }: { message: string }) {
  // 오류는 색만으로 알리지 않는다(DES §3.3) — 아이콘 + 문장. 입력값은 state 에 남아 있어 그대로 다시 낼 수 있다(REQ-PWA-013).
  return (
    <p className="hint hint--alert" role="alert">
      <AlertCircle size={14} aria-hidden="true" />
      {message}
    </p>
  );
}

function InAppBrowserNotice() {
  const [copyState, setCopyState] = useState<"idle" | "done" | "failed">("idle");
  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopyState("done");
    } catch {
      setCopyState("failed");
    }
  }
  // 카카오톡만 기본 브라우저로 넘기는 스킴이 있다. 위쪽 띠는 화면을 내리면 안 보이고 닫을 수도 있어, 같은 이동을 카드 안에도 둔다.
  const isKakao = inAppBrowser() === "kakaotalk";
  return (
    <div className="card" role="status">
      <p className="greet">
        {isKakao ? "기본 브라우저에서 로그인할 수 있어요" : "다른 브라우저(Chrome·Safari)로 열어 주세요"}
      </p>
      <p className="field__help">
        {isKakao
          ? "카카오톡 안에서는 구글 로그인을 쓸 수 없어요."
          : "이 앱 안의 브라우저에서는 구글 로그인을 쓸 수 없어요. 주소를 복사해 기본 브라우저에서 열어 주세요."}
      </p>
      <div className="onb-cta">
        {isKakao && (
          <HoondokButton onClick={() => externalNavigation.go(kakaoOpenExternalUrl(window.location.href))}>
            {KAKAO_OPEN_LABEL}
          </HoondokButton>
        )}
        <HoondokButton variant="ghost" onClick={handleCopy}>
          주소 복사
        </HoondokButton>
      </div>
      {copyState === "done" && <p className="field__help">주소를 복사했어요. 브라우저 주소창에 붙여 넣어 주세요</p>}
      {copyState === "failed" && <p className="field__help">복사하지 못했어요. 주소창의 주소를 직접 복사해 주세요</p>}
    </div>
  );
}

// 로그인 취소로 보호된 동작을 다시 실행하지 않도록, 바로 둘러볼 수 있는 화면만 복원한다.
const GUEST_DESTINATIONS = new Set([
  "/settings",
  "/garden",
  "/bookmarks",
  "/bookmarks?filter=shared",
  "/bookmarks?filter=collections",
  "/notifications",
  "/notifications?tab=notices",
  "/library",
  "/ask",
]);

function OnboardingBody() {
  const params = useSearchParams();
  const returnTo = safeReturnTo(params.get("returnTo"));
  const errorMessage = oauthErrorMessage(params.get("error"));
  const { user, isLoading } = useCurrentUser();
  const isInApp = useSyncExternalStore(subscribeNever, inAppSnapshot, () => false);
  const [oauthMessage, setOauthMessage] = useState("");
  const [pending, setPending] = useState<SocialProvider | null>(null);
  const [isConfirmingLogout, setIsConfirmingLogout] = useState(false);
  const logout = useLogout();

  async function handleSelect(provider: SocialProvider) {
    setOauthMessage("");
    setPending(provider);
    // 간직하기는 늘 /meditate 로 돌아온다. 다른 곳에서 시작한 로그인이면 앞서 그만둔 간직 표시를 지운다(다른 사람일 수 있다)
    if (returnTo !== "/meditate") clearKeepIntent();
    try {
      await startOAuth({ provider, intent: "login", returnTo });
    } catch (error) {
      setOauthMessage(oauthStartErrorMessage(error, "login"));
      setPending(null);
    }
  }

  if (!isLoading && user) {
    return (
      <div className="card">
        <p className="greet" role="status">
          {user.display_name}님, 이미 로그인돼 있어요.
        </p>
        {isConfirmingLogout ? (
          <LogoutConfirmation logout={logout} onCancel={() => setIsConfirmingLogout(false)} />
        ) : (
          <div className="onb-cta">
            <Link className="btn btn-primary" href={returnTo}>
              계속하기
            </Link>
            <HoondokButton variant="ghost" onClick={() => setIsConfirmingLogout(true)}>
              로그아웃
            </HoondokButton>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="form">
      {errorMessage && <ErrorHint message={errorMessage} />}
      {isInApp ? (
        <InAppBrowserNotice />
      ) : (
        <>
          <p className="onb-why">처음이시면 선택한 계정으로 가입해요.</p>
          <SocialLoginButtons onSelect={handleSelect} pending={pending} />
          {oauthMessage && <ErrorHint message={oauthMessage} />}
        </>
      )}
      <div className="onb-cta">
        <Link className="btn btn-ghost" href={GUEST_DESTINATIONS.has(returnTo) ? returnTo : "/"}>
          로그인 없이 돌아가기
        </Link>
      </div>
    </div>
  );
}

export default function HoondokOnboardingPage() {
  return (
    <section className="col col--onb entry-screen" data-clarity-mask="true">
      <ReadingScene />
      <div className="entry-content">
        <h2 className="onb-title">
          아침 3분 훈독으로
          <br />
          오늘을 시작해요
        </h2>
        <p className="onb-lede">매일 말씀 한 편을 읽고, 읽은 날을 나의 정원에 남겨요.</p>
        <div className="sect">
          <Suspense fallback={null}>
            <OnboardingBody />
          </Suspense>
        </div>
        <p className="notice">
          <strong>독립 운영 베타</strong>
          <br />
          구글·카카오 계정에서는 이름(카카오는 닉네임)·이메일·식별번호만 받고 다른 곳에 쓰지 않아요. 자세한 내용은{" "}
          <Link className="pv-inline-link" href="/privacy">
            개인정보 처리방침
          </Link>
          에 있어요. 이용약관은 정식 안내 전이에요.
        </p>
      </div>
    </section>
  );
}
