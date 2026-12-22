"use client";

import Script from "next/script";
import { useEffect, useState } from "react";

// 방문 통계(Google Analytics 4)와 화면 이용 분석(Microsoft Clarity). 둘 다 협회 구글 계정(ffwpukorea.apps@gmail.com) 소유다.
// ID 는 브라우저에 공개되는 값이라 infra/oracle-vm/build-args.env 에 커밋하고 빌드 때 굽는다. 비우면 해당 태그 없이 빌드된다
// (로컬 개발·테스트는 값이 없어 아무것도 싣지 않는다). 개인정보 처리방침(features/hoondok/privacy)의 위탁·쿠키 항목과 함께 바꾼다.
const GA_ID = process.env.NEXT_PUBLIC_GA_ID ?? "";
const CLARITY_ID = process.env.NEXT_PUBLIC_CLARITY_ID ?? "";

// 빌드 인자 검사(release.yml)와 같은 모양만 받는다 — 스크립트 문자열에 그대로 들어가기 때문이다.
const SAFE_ID = /^[A-Za-z0-9-]+$/;

// 개발·운영 담당자의 방문이 통계에 섞이지 않게 하는 브라우저별 제외 표시. 주소에 ?notrack=1 을 붙여 한 번 열면 켜지고 ?notrack=0 으로 끈다.
// 사무실처럼 여러 사람이 같은 IP 를 쓰는 곳은 IP 로 거를 수 없어 브라우저에 남긴다.
// 로그아웃의 "이 기기 기록 지우기"(hoondok: 접두 키 삭제)에 풀리지 않도록 다른 접두를 쓴다.
const OPT_OUT_KEY = "truewords:analytics-opt-out";

function isOptedOut(): boolean {
  const param = new URLSearchParams(window.location.search).get("notrack");
  try {
    if (param === "1") window.localStorage.setItem(OPT_OUT_KEY, "1");
    if (param === "0") window.localStorage.removeItem(OPT_OUT_KEY);
    return window.localStorage.getItem(OPT_OUT_KEY) === "1";
  } catch {
    // 저장소를 못 쓰는 브라우저에서는 주소에 붙인 이번 방문만 뺀다.
    return param === "1";
  }
}

export default function SiteAnalytics() {
  // 저장소를 읽기 전에는 아무것도 싣지 않는다 — 제외한 브라우저에서 태그가 먼저 나가면 안 된다.
  const [enabled, setEnabled] = useState(false);
  useEffect(() => setEnabled(!isOptedOut()), []);
  const ga = SAFE_ID.test(GA_ID) ? GA_ID : "";
  const clarity = SAFE_ID.test(CLARITY_ID) ? CLARITY_ID : "";

  if (!enabled) return null;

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
