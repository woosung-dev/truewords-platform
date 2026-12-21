import Script from "next/script";

// 방문 통계(Google Analytics 4)와 화면 이용 분석(Microsoft Clarity). 둘 다 협회 구글 계정(ffwpukorea.apps@gmail.com) 소유다.
// ID 는 브라우저에 공개되는 값이라 infra/oracle-vm/build-args.env 에 커밋하고 빌드 때 굽는다. 비우면 해당 태그 없이 빌드된다
// (로컬 개발·테스트는 값이 없어 아무것도 싣지 않는다). 개인정보 처리방침(features/hoondok/privacy)의 위탁·쿠키 항목과 함께 바꾼다.
const GA_ID = process.env.NEXT_PUBLIC_GA_ID ?? "";
const CLARITY_ID = process.env.NEXT_PUBLIC_CLARITY_ID ?? "";

// 빌드 인자 검사(release.yml)와 같은 모양만 받는다 — 스크립트 문자열에 그대로 들어가기 때문이다.
const SAFE_ID = /^[A-Za-z0-9-]+$/;

export default function SiteAnalytics() {
  const ga = SAFE_ID.test(GA_ID) ? GA_ID : "";
  const clarity = SAFE_ID.test(CLARITY_ID) ? CLARITY_ID : "";

  return (
    <>
      {ga && (
        <>
          <Script src={`https://www.googletagmanager.com/gtag/js?id=${ga}`} strategy="afterInteractive" />
          <Script id="ga-init" strategy="afterInteractive">
            {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${ga}');`}
          </Script>
        </>
      )}
      {clarity && (
        <Script id="clarity-init" strategy="afterInteractive">
          {`(function(c,l,a,r,i,t,y){c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);})(window,document,"clarity","script","${clarity}");`}
        </Script>
      )}
    </>
  );
}
