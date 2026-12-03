"use client";

// SCR-PWA-001 온보딩 — 로그인은 구글로 계속하기(가입·로그인 공통) 하나뿐이다.
// 비밀번호 가입은 서버가 닫았고(410), 예전 이메일 계정은 리셋하기로 해 화면의 비밀번호 로그인도 없앴다.
// 교회 선택·약관 동의 체크는 비범위(DEC-PWA-001 확정 전). 초대 코드 입력은 두지 않는다(운영 게이트 OFF).
import { AlertCircle } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState, useSyncExternalStore } from "react";
import { HoondokButton } from "@/components/hoondok";
import { safeReturnTo } from "@/features/identity/gate";
import { isInAppBrowser, oauthErrorMessage, oauthStartErrorMessage, startOAuth } from "@/features/identity/oauth";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { useLogout } from "@/features/identity/use-logout";

const subscribeNever = () => () => {};
// 서버·hydration 첫 렌더는 false(일반 안내)이고 클라이언트에서 UA 를 읽는다.
const inAppSnapshot = () => isInAppBrowser(navigator.userAgent);

// 구글 브랜드 가이드의 4색 G 로고. 브랜드 색이라 훈독 토큰이 아니라 SVG 안에 둔다.
function GoogleLogo() {
  return (
    <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}

// 카카오 말풍선 심볼. 글자색(--kakao-ink)으로 채운다.
function KakaoLogo() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M12 3C6.48 3 2 6.54 2 10.9c0 2.8 1.86 5.27 4.66 6.67l-.95 3.5a.4.4 0 0 0 .6.44l4.13-2.73c.51.06 1.03.1 1.56.1 5.52 0 10-3.54 10-7.98S17.52 3 12 3z"
      />
    </svg>
  );
}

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
  return (
    <div className="card" role="status">
      <p className="greet">다른 브라우저(Chrome·Safari)로 열어 주세요</p>
      <p className="field__help">
        이 앱 안의 브라우저에서는 구글 로그인을 쓸 수 없어요. 주소를 복사해 기본 브라우저에서 열어 주세요.
      </p>
      <div className="onb-cta">
        <HoondokButton variant="ghost" onClick={handleCopy}>
          주소 복사
        </HoondokButton>
      </div>
      {copyState === "done" && <p className="field__help">주소를 복사했어요</p>}
      {copyState === "failed" && <p className="field__help">복사하지 못했어요. 주소창의 주소를 직접 복사해 주세요</p>}
    </div>
  );
}

function OnboardingBody() {
  const params = useSearchParams();
  const returnTo = safeReturnTo(params.get("returnTo"));
  const errorMessage = oauthErrorMessage(params.get("error"));
  const { user, isLoading } = useCurrentUser();
  const isInApp = useSyncExternalStore(subscribeNever, inAppSnapshot, () => false);
  const [oauthMessage, setOauthMessage] = useState("");
  const [isStarting, setIsStarting] = useState(false);
  const [message, setMessage] = useState("");
  const logout = useLogout();

  async function handleGoogle() {
    setOauthMessage("");
    setIsStarting(true);
    try {
      await startOAuth({ intent: "login", returnTo });
    } catch (error) {
      setOauthMessage(oauthStartErrorMessage(error, "login"));
      setIsStarting(false);
    }
  }

  function handleLogout() {
    // 공용 기기에서 다음 사람이 앞 사람의 질문·읽던 위치를 보지 않게 기기 기록도 함께 지운다.
    logout.mutate(
      { clearDevice: true },
      { onError: () => setMessage("로그아웃하지 못했어요. 연결을 확인하고 다시 시도해 주세요.") },
    );
  }

  if (!isLoading && user) {
    return (
      <div className="card" role="status">
        <p className="greet">{user.display_name}님, 이미 로그인돼 있어요.</p>
        {message && <p role="status">{message}</p>}
        <div className="onb-cta">
          <Link className="btn btn-primary" href={returnTo}>
            계속하기
          </Link>
          <HoondokButton variant="ghost" onClick={handleLogout}>
            로그아웃
          </HoondokButton>
        </div>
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
          <div className="onb-cta">
            <HoondokButton variant="line" onClick={handleGoogle} isLoading={isStarting}>
              {!isStarting && <GoogleLogo />}
              Google로 계속하기
            </HoondokButton>
            {/* 카카오 로그인은 아직 제공하지 않아 준비 중 표시만 한다 */}
            <HoondokButton variant="kakao" disabled>
              <KakaoLogo />
              카카오로 계속하기
              <span className="btn-kakao__soon">준비 중</span>
            </HoondokButton>
          </div>
          {oauthMessage && <ErrorHint message={oauthMessage} />}
        </>
      )}
      <div className="onb-cta">
        <Link className="btn btn-ghost" href="/">
          둘러보기 (로그인 없이)
        </Link>
      </div>
    </div>
  );
}

export default function HoondokOnboardingPage() {
  return (
    // `col--onb` = 첫 화면만 거터 24px (DES-PWA-003 §5 001 행). 다른 화면의 --gutter 20px 와 의도적으로 다르다.
    <section className="col col--onb">
      {/* 첫 화면 사진 히어로 (DES-PWA-003 §5 001 · 2026-09-22 DES-PWA-003-Q2 되돌림).
          글자를 올리지 않는 장식 사진이라 veil 위 텍스트는 없고 alt 는 장면만 말한다. */}
      <div className="shot onb-hero">
        {/* biome-ignore lint/performance/noImgElement: 크기를 맞춘 public 정적 자산. /_next/image 는 SW 오프라인 대체·CSS 크기를 바꾼다 */}
        <img src="/hoondok/photos/onboarding-sunlit-field.webp" alt="아침 햇살 속 들판" />
      </div>
      <p className="onb-eyebrow">독립 운영 베타</p>
      <h2 className="onb-title">
        아침 3분 훈독으로
        <br />
        오늘을 시작해요
      </h2>
      <p className="onb-lede">
        매일 말씀 한 편을 읽고, 완료를 기록하면 연속일이 쌓여요. 구글 계정으로 간단히 시작할 수 있어요.
      </p>
      <div className="sect">
        <Suspense fallback={null}>
          <OnboardingBody />
        </Suspense>
      </div>
      <p className="notice">
        구글 계정에서는 이름·이메일·식별번호만 받고 다른 곳에 쓰지 않아요. 자세한 내용은{" "}
        <Link className="pv-inline-link" href="/privacy">
          개인정보 처리방침
        </Link>
        에 있어요. 이용약관은 정식 안내 전이에요.
      </p>
    </section>
  );
}
