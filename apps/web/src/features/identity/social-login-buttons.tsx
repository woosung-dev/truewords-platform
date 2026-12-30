// 온보딩 소셜 로그인 버튼 — 구글 + 카카오. 누른 뒤 이동할 때까지 두 버튼을 함께 잠근다.
// 브랜드 아이콘은 장식이라 aria-hidden 이고, 버튼 이름은 글자("Google로 계속하기")만으로 정해진다.

function KakaoSymbol() {
  return (
    <svg className="btn-social__icon" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d="M12 3C6.48 3 2 6.46 2 10.73c0 2.76 1.87 5.18 4.68 6.55-.2.74-.74 2.7-.85 3.12-.13.52.19.51.4.37.17-.11 2.65-1.8 3.72-2.53.67.1 1.35.15 2.05.15 5.52 0 10-3.46 10-7.66C22 6.46 17.52 3 12 3Z"
      />
    </svg>
  );
}

function GoogleG() {
  return (
    <svg className="btn-social__icon" viewBox="0 0 48 48" width="22" height="22" aria-hidden="true" focusable="false">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65Z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19Z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48Z"
      />
    </svg>
  );
}

export type SocialProvider = "google" | "kakao";

const BUTTONS = [
  { provider: "google", label: "Google로 계속하기", Icon: GoogleG },
  { provider: "kakao", label: "카카오로 계속하기", Icon: KakaoSymbol },
] as const;

export function SocialLoginButtons({
  onSelect,
  pending,
}: {
  onSelect: (provider: SocialProvider) => void;
  pending: SocialProvider | null;
}) {
  return (
    <div className="onb-cta onb-social">
      {BUTTONS.map(({ provider, label, Icon }) => (
        <button
          key={provider}
          type="button"
          className={`btn btn-social btn-social--${provider}`}
          onClick={() => onSelect(provider)}
          disabled={pending !== null}
          aria-busy={pending === provider || undefined}
        >
          {pending === provider ? <span className="btn__spinner" aria-hidden="true" /> : <Icon />}
          {label}
        </button>
      ))}
    </div>
  );
}
