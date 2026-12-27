// 개인정보 처리방침(/privacy)의 바뀔 수 있는 값. 구글 OAuth 동의 화면의 "개인정보처리방침 링크"가 이 화면을 가리킨다.
// 본문은 실제 코드 동작(저장 테이블·계정 삭제 범위·기기 저장소·백업 보관)과 맞춰 쓴다. 저장 항목·외부 서비스·보관 기간이
// 바뀌면 이 파일과 화면 본문을 함께 고치고 시행일을 올린다. 법적 운영 주체는 아직 정해지지 않았다(docs/TODO.md) — 정해지면 바꾼다.

/** 화면에 보이는 시행일. 내용을 바꾸면 새 날짜로 올리고 PRIVACY_HISTORY 에 이전 날짜를 남긴다. */
export const PRIVACY_EFFECTIVE_DATE = "2026년 12월 26일";

/** 처리방침 버전. 문구·형식만 바꿔도 올린다. */
export const PRIVACY_VERSION = "2.3";

/** 이전 시행일 (최신이 앞). 화면에는 싣지 않고 기록으로만 남긴다. */
export const PRIVACY_HISTORY: readonly string[] = [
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

/** 처리 목적·항목·보유 기간 (제1조 표) */
export type PrivacyItem = { purpose: string; items: string; period: string };

export const PRIVACY_ITEMS: readonly PrivacyItem[] = [
  { purpose: "회원 관리", items: "이름, 이메일 주소, 구글 계정 식별번호", period: "계정 삭제 시까지" },
  {
    purpose: "훈독 기록 저장·이어 읽기",
    items:
      "읽은 위치·읽음 표시, 훈독 완료·연속일, 정성 기록, 말씀 카드·북마크·형광펜·노트, 남긴 카드와 한 줄, 최근 검색어, 화면 설정, 맞춤 답(관심 주제 등)",
    period: "계정 삭제 시까지",
  },
  {
    purpose: "AI 질문 답변",
    items: "질문과 답",
    period: "계정 삭제 시까지 (공개를 고른 질문은 이름 없이 공개되며 본인이 내릴 때까지)",
  },
  { purpose: "훈독 알림", items: "알림 받을 주소 (알림을 켠 경우)", period: "알림 해제 또는 계정 삭제 시까지" },
  {
    purpose: "도우미 문의 처리",
    items: "문의 내용, 직접 첨부한 화면 (계정과 연결하지 않음)",
    period: "확인과 조치를 마칠 때까지",
  },
  {
    purpose: "오류 확인·방문 통계",
    items: "접속 정보(기기·브라우저, 대략적 지역), 이용 기록, 검색어, 오류 기록 — 이름·이메일 제외",
    period: "제3조에 적은 기간",
  },
];

/**
 * 처리를 맡기거나 해외로 옮겨 보관하는 곳 (개인정보 보호법 제26조 위탁 · 제28조의8 국외 이전 고지).
 * 하는 일로 묶어 설명하고 업체는 작은 글씨로 단다. 업체 이름·나라·연락처·항목·기간은 법정 기재사항이라 빼지 않는다.
 */
export type PrivacyProcessor = {
  name: string;
  country: string;
  /** 그 회사가 개인정보 문의처로 공개한 주소 */
  contact: string;
  /** 한 묶음 안에서 업체마다 항목·기간이 다를 때만 쓴다 */
  detail?: string;
};

export type PrivacyProcessorGroup = {
  task: string;
  /** 항목과 보유 기간 */
  description: string;
  processors: readonly PrivacyProcessor[];
};

export const PRIVACY_PROCESSOR_GROUPS: readonly PrivacyProcessorGroup[] = [
  {
    task: "서버와 백업 보관",
    description: "계정 정보와 훈독 기록 전체를 계정 삭제 시까지 보관합니다. 백업은 최대 90일입니다.",
    processors: [{ name: "Oracle Corporation (Oracle Cloud)", country: "일본", contact: "privacy_kr_grp@oracle.com" }],
  },
  {
    task: "구글 로그인, AI 질문 답변",
    description:
      "구글 계정 확인 정보와 AI 질문 내용을 요청을 처리하는 동안만 보냅니다. 질문에 이름·이메일은 붙이지 않습니다.",
    processors: [{ name: "Google LLC", country: "미국", contact: "googlekrsupport@google.com" }],
  },
  {
    task: "안전한 접속 연결",
    description: "IP 주소와 브라우저 정보를 연결을 전달하는 동안만 씁니다.",
    processors: [{ name: "Cloudflare, Inc.", country: "미국 등", contact: "dpo@cloudflare.com" }],
  },
  {
    task: "훈독 알림 전달",
    description:
      "알림을 켠 경우에만 알림 받을 주소와 알림 문구를 보냅니다. 받는 곳은 사용 중인 브라우저의 회사입니다. 보유 기간은 알림을 끄거나 계정을 삭제할 때까지입니다.",
    processors: [
      { name: "Google LLC", country: "미국", contact: "googlekrsupport@google.com" },
      { name: "Apple Inc.", country: "미국", contact: "privacyoffice_korea@apple.com" },
      { name: "Mozilla Corporation", country: "미국", contact: "compliance@mozilla.com" },
      { name: "Microsoft Corporation", country: "미국", contact: "ms-korea@microsoft.com" },
    ],
  },
  {
    task: "오류 확인과 방문 통계",
    description: "서비스를 고치고 개선하려고 이용 기록을 봅니다. 이름과 이메일은 보내지 않습니다.",
    // GA "사이트 검색"은 주소의 q 값을 검색어로 남긴다. /search 뿐 아니라 /ask/new?q= 로 넘긴 문장도 해당된다(데이터 수정의 q 가리기는 주소에만 적용).
    // 보관 기간은 GA 사용자 데이터 14개월 + "새 사용자 활동 발생 시 재설정" 켬 기준이다(이벤트 데이터는 2개월).
    processors: [
      {
        name: "Functional Software, Inc. (Sentry)",
        country: "미국",
        contact: "compliance@sentry.io",
        detail: "오류 확인: 오류 종류·위치, 화면 주소, 브라우저 정보(질문 내용 제외). 최대 90일 보관합니다.",
      },
      {
        name: "Google LLC (Google 애널리틱스)",
        country: "미국",
        contact: "googlekrsupport@google.com",
        detail:
          "방문 통계: 기기·브라우저 정보, 대략적 지역, 본 화면 주소, 검색어(새 질문 화면으로 넘긴 문장 포함). 마지막 방문 후 최대 14개월 보관합니다.",
      },
      {
        name: "Microsoft Corporation (Clarity)",
        country: "미국",
        contact: "ms-korea@microsoft.com",
        detail:
          "화면 이용 분석: 기기·브라우저 정보, 대략적 지역, 본 화면 주소, 누름·스크롤 기록(화면 글자는 가림). 최대 9개월 보관합니다.",
      },
    ],
  },
];
