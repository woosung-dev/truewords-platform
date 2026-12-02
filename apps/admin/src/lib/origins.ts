// 앱 간 이동만 공개 origin을 사용한다. 로그인 복귀 URL은 외부 입력을 받지 않는다.
// 운영 빌드에서 NEXT_PUBLIC_WEB_URL 이 빠져도 링크가 localhost 로 새지 않게, 기본값은 현재 서비스 중인 사용자 웹 주소다
// (infra/oracle-vm/build-args.env 와 같은 값). 로컬 개발은 .env 의 http://localhost:3000 을 쓴다.
const PRODUCTION_WEB_ORIGIN = "https://truewords.woosung.dev";

function resolveWebOrigin(): string {
  const configured = process.env.NEXT_PUBLIC_WEB_URL?.trim().replace(/\/+$/, "");
  if (configured) return configured;
  return process.env.NODE_ENV === "production" ? PRODUCTION_WEB_ORIGIN : "http://localhost:3000";
}

export const WEB_ORIGIN = resolveWebOrigin();
