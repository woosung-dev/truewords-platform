// 개인정보 처리방침(/privacy)과 업체 현황(/privacy/vendors)의 바뀔 수 있는 값.
// 본문은 실제 코드 동작(저장 테이블·계정 삭제 범위·백업 보관)과 맞춰 쓴다. 저장 항목·외부 서비스·보관 기간이
// 바뀌면 이 파일과 화면 본문을 함께 고치고 시행일을 올린다. 법적 운영 주체는 아직 정해지지 않았다(docs/TODO.md) — 정해지면 바꾼다.

/** 화면에 보이는 시행일. 내용을 바꾸면 새 날짜로 올리고 PRIVACY_HISTORY 에 이전 날짜를 남긴다. */
export const PRIVACY_EFFECTIVE_DATE = "2026년 12월 30일";

/** 처리방침 버전. 문구·형식만 바꿔도 올린다. */
export const PRIVACY_VERSION = "3.1";

/** 이전 시행일 (최신이 앞). 화면에는 싣지 않고 기록으로만 남긴다. */
export const PRIVACY_HISTORY: readonly string[] = [
  "2026년 12월 29일",
  "2026년 12월 26일",
  "2026년 12월 22일",
  "2026년 12월 21일",
  "2026년 12월 24일",
  "2026년 12월 15일",
  "2026년 12월 13일",
  "2026년 11월 19일",
];

/**
 * 개인정보 문의·열람·삭제 요청을 받는 곳. 개인정보 보호법 제30조 제1항 제6호는 "보호책임자의 성명 또는
 * 고충 처리 부서의 명칭과 연락처"를 요구하므로 개인 이름 대신 부서 이름과 실제로 답하는 연락처를 쓴다.
 */
// 협회 공용 구글 계정(신한국협회). 훈독의 구글 로그인·GA·Clarity 소유 계정과 같은 메일함이다(2026-12-21 사용자 확인)
export const PRIVACY_CONTACT = {
  department: "훈독 운영팀",
  email: "ffwpukorea.apps@gmail.com",
} as const;

/** 처리 목적과 항목. 기간을 따로 적지 않은 것은 계정을 삭제할 때까지 보관한다 */
export const PRIVACY_ITEMS: readonly { purpose: string; items: string }[] = [
  {
    purpose: "로그인",
    items: "이름(카카오는 닉네임), 이메일, 구글·카카오 계정 식별번호 (예전 이메일 가입자는 암호화한 비밀번호)",
  },
  {
    purpose: "훈독 기록과 맞춤 말씀",
    items:
      "읽은 위치와 완료 기록, 정성, 말씀 카드와 사진, 북마크·형광펜·노트, 검색어, 화면 설정, 관심 주제·마음·읽는 시간과 길이",
  },
  { purpose: "AI 질문, 훈독 나눔", items: "질문과 답, 나눈 글" },
  { purpose: "알림", items: "알림 시각, 브라우저 정보, 알림 주소 (알림을 끌 때까지)" },
  { purpose: "문의", items: "문의 내용, 첨부한 화면 (처리를 마칠 때까지)" },
  {
    purpose: "오류 확인과 방문 통계",
    items: "접속·기기 정보, 대략적 지역, 이용 기록, 검색어 (마지막 방문 후 최대 14개월), 오류 기록 (최대 90일)",
  },
];

/**
 * 처리를 맡기거나 해외로 옮겨 보관하는 곳 (개인정보 보호법 제26조 위탁 · 제28조의8 국외 이전 고지).
 * 업체 이름·나라·연락처·항목·기간은 법정 기재사항이라 빼지 않는다. 본문에는 싣지 않고 /privacy/vendors 에만 둔다.
 */
export type PrivacyVendor = {
  task: string;
  name: string;
  country: string;
  /** 그 회사가 개인정보 문의처로 공개한 주소 */
  contact: string;
  items: string;
  period: string;
};

const PUSH = {
  task: "알림 전달 (켠 경우, 쓰는 브라우저의 회사)",
  country: "미국",
  items: "알림 주소, 알림 문구",
  period: "알림을 끄거나 계정 삭제까지",
};

export const PRIVACY_VENDORS: readonly PrivacyVendor[] = [
  {
    task: "서버와 백업 보관",
    name: "Oracle Corporation",
    country: "일본",
    contact: "privacy_kr_grp@oracle.com",
    items: "계정 정보와 기록 전체",
    period: "계정 삭제까지, 백업은 최대 90일",
  },
  {
    task: "구글 로그인",
    name: "Google LLC",
    country: "미국",
    contact: "googlekrsupport@google.com",
    items: "구글 계정 확인 정보",
    period: "요청을 처리하는 동안",
  },
  {
    // 운영 키가 Gemini API 무료 등급이라 Google 이 질문·답을 제품 개선에 쓸 수 있다(Gemini API 추가 서비스 약관 "무료 서비스").
    // 결제를 연결해 유료 서비스가 되면 이 줄과 본문의 AI 질문 문장을 함께 고친다.
    task: "AI 답변",
    name: "Google LLC (Gemini)",
    country: "미국",
    contact: "googlekrsupport@google.com",
    items: "질문과 답 (이름·이메일 제외)",
    period: "Google 약관에 따름. Google이 서비스 개선에 쓸 수 있음",
  },
  {
    task: "접속 연결",
    name: "Cloudflare, Inc.",
    country: "미국 등",
    contact: "dpo@cloudflare.com",
    items: "IP 주소, 브라우저 정보",
    period: "연결을 전달하는 동안",
  },
  {
    task: "오류 확인",
    name: "Functional Software, Inc. (Sentry)",
    country: "미국",
    contact: "compliance@sentry.io",
    items: "오류 종류와 위치, 화면 주소, 브라우저 정보",
    period: "최대 90일",
  },
  {
    // GA "사이트 검색"은 주소의 q 값을 검색어로 남긴다. /search 뿐 아니라 /ask/new?q= 로 넘긴 문장도 해당된다(데이터 수정의 q 가리기는 주소에만 적용).
    // 보관 기간은 GA 사용자 데이터 14개월 + "새 사용자 활동 발생 시 재설정" 켬 기준이다(이벤트 데이터는 2개월).
    task: "방문 통계",
    name: "Google LLC (애널리틱스)",
    country: "미국",
    contact: "googlekrsupport@google.com",
    items: "기기·브라우저, 대략적 지역, 화면 주소, 검색어 (새 질문 화면으로 넘긴 문장 포함)",
    period: "마지막 방문 후 최대 14개월",
  },
  {
    task: "화면 이용 분석",
    name: "Microsoft Corporation (Clarity)",
    country: "미국",
    contact: "ms-korea@microsoft.com",
    items: "기기·브라우저, 대략적 지역, 화면 주소, 누름·스크롤 기록 (화면 글자는 가림)",
    period: "최대 9개월",
  },
  { ...PUSH, name: "Google LLC", contact: "googlekrsupport@google.com" },
  { ...PUSH, name: "Apple Inc.", contact: "privacyoffice_korea@apple.com" },
  { ...PUSH, name: "Mozilla Corporation", contact: "compliance@mozilla.com" },
  { ...PUSH, name: "Microsoft Corporation", contact: "ms-korea@microsoft.com" },
];
