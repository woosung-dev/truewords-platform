"use client";

// SCR-PWA-001 온보딩 — 로그인은 구글로 계속하기(가입·로그인 공통) 하나뿐이고, 카카오는 준비 중 비활성 버튼으로만 보인다.
// 비밀번호 가입은 서버가 닫았고(410), 예전 이메일 계정은 리셋하기로 해 화면의 비밀번호 로그인도 없앴다.
// 교회 선택·약관 동의 체크는 비범위(DEC-PWA-001 확정 전). 초대 코드 입력 칸은 두지 않는다(서버 HOONDOK_INVITE_CODE 게이트를 켜면 다시 필요하다).
import { AlertCircle } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState, useSyncExternalStore } from "react";
import { HoondokButton } from "@/components/hoondok";
import { safeReturnTo } from "@/features/identity/gate";
import { isInAppBrowser, oauthErrorMessage, oauthStartErrorMessage, startOAuth } from "@/features/identity/oauth";
import { SocialLoginButtons } from "@/features/identity/social-login-buttons";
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
          <SocialLoginButtons onGoogle={handleGoogle} isGoogleLoading={isStarting} />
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
        <img src="/hoondok/photos/onboarding-sunlit-field.webp" alt="아침 햇살 속 들판" fetchPriority="high" />
      </div>
      <p className="onb-eyebrow">독립 운영 베타</p>
      <h2 className="onb-title">
        아침 3분 훈독으로
        <br />
        오늘을 시작해요
      </h2>
      <p className="onb-lede">
        매일 말씀 한 편을 읽고, 읽은 날을 나의 정원에 남겨요. 구글 계정으로 간단히 시작할 수 있어요.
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
