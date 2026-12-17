import type { Breadcrumb, ErrorEvent } from "@sentry/nextjs";

// Sentry 오류 추적 공통 옵션 — 이 앱의 클라이언트·서버(노드)·edge 가 같이 쓴다.
// DSN(NEXT_PUBLIC_SENTRY_DSN)은 빌드 때 구워지는 공개 값이다. 비어 있으면 init 하지 않는다(로컬·CI·테스트는 늘 꺼짐).
// 오류만 보낸다: tracesSampleRate 를 두지 않아 성능 추적이 아예 켜지지 않고(0 을 넣으면 추적 기능은 켜진 채 표본만 0 이다),
// Session Replay·로그(enableLogs)·프로파일링은 넣지 않는다.
export const SENTRY_DSN = (process.env.NEXT_PUBLIC_SENTRY_DSN ?? "").trim();

const FILTERED = "[Filtered]";
// extra·contexts·tags·breadcrumb data 안에서 값을 지우는 키(소문자 비교). 사용자 입력·식별 정보가 담길 수 있는 이름이다.
const SENSITIVE_KEYS = new Set([
  "question",
  "content",
  "note",
  // 네 단계 훈독 기록(밑줄·고른 답·실천). 본인만 읽는 내용이다
  "underlines",
  "marks",
  "headline",
  "practice",
  "choice_label",
  // 정성 처음 정한 마음(마치기 한 줄은 위 note). 본인만 읽는 내용이다
  "resolution",
  "lines",
  // 한 줄 outbox(note-sync)의 묶음 — 날짜별 오늘의 한 줄·마음 한 장 한 줄 글을 담는다
  "daily",
  "pray",
  // 맞춤 첫 말씀 답(account-personal·API-HD-127). 신앙·마음이라 담지 않는다(소문자 비교라 readingTime 도 여기서 걸린다)
  "answers",
  "interests",
  "moods",
  "mood",
  "reading_time",
  "readingtime",
  "reading_length",
  "readinglength",
  "body",
  "text",
  "answer",
  "email",
  "name",
  "display_name",
  "phone",
  "query",
  "queries",
  "q",
  "password",
  "token",
  "cookie",
  "cookies",
  "authorization",
]);
const HTTP_CATEGORIES = new Set(["fetch", "xhr", "http"]);
const BODY_KEYS = ["body", "request_body", "response_body"];

/** 쿼리·해시를 뗀다. 검색어·OAuth code 가 주소에 실린다. */
export function stripQuery(url: unknown): unknown {
  if (typeof url !== "string") return url;
  const end = url.search(/[?#]/);
  return end === -1 ? url : url.slice(0, end);
}

function scrub(value: unknown, depth = 0): unknown {
  if (depth > 8) return FILTERED;
  if (Array.isArray(value)) return value.map((item) => scrub(item, depth + 1));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        SENSITIVE_KEYS.has(key.toLowerCase()) ? FILTERED : scrub(item, depth + 1),
      ]),
    );
  }
  return value;
}

/** console breadcrumb 은 버리고(사용자 입력이 섞일 수 있다), 요청·이동 breadcrumb 은 주소의 쿼리와 본문을 지운다. */
export function scrubBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb | null {
  if (breadcrumb.category === "console") return null;
  if (!breadcrumb.data) return breadcrumb;
  const data = scrub(breadcrumb.data) as Record<string, unknown>;
  if (HTTP_CATEGORIES.has(breadcrumb.category ?? "") || breadcrumb.type === "http") {
    for (const key of BODY_KEYS) delete data[key];
    delete data["http.query"];
    delete data["http.fragment"];
  }
  for (const key of ["url", "from", "to"]) if (key in data) data[key] = stripQuery(data[key]);
  return { ...breadcrumb, data };
}

/** 보내기 직전 개인정보를 지운다. 요청은 method·url(쿼리 제외)만, 사용자 정보는 통째로 뺀다. */
export function scrubEvent(event: ErrorEvent): ErrorEvent {
  if (event.request) {
    event.request = { method: event.request.method, url: stripQuery(event.request.url) as string | undefined };
  }
  delete event.user;
  if (event.extra) event.extra = scrub(event.extra) as ErrorEvent["extra"];
  if (event.contexts) event.contexts = scrub(event.contexts) as ErrorEvent["contexts"];
  if (event.tags) event.tags = scrub(event.tags) as ErrorEvent["tags"];
  if (event.breadcrumbs) {
    event.breadcrumbs = event.breadcrumbs
      .map((breadcrumb) => scrubBreadcrumb(breadcrumb))
      .filter((breadcrumb): breadcrumb is Breadcrumb => breadcrumb !== null);
  }
  return event;
}

export const sentryBaseOptions = {
  dsn: SENTRY_DSN,
  enabled: SENTRY_DSN.length > 0,
  environment: process.env.NODE_ENV === "production" ? "production" : "development",
  // SDK 11 은 sendDefaultPii 대신 dataCollection 으로 정한다(기본값은 모두 수집). 사용자 정보(IP 추정 포함)·쿠키·헤더·
  // 본문·쿼리·지역 변수를 모두 끈다 — sendDefaultPii: false 보다 좁다. beforeSend 가 한 번 더 지운다.
  dataCollection: {
    userInfo: false,
    cookies: false,
    httpHeaders: false,
    httpBodies: [],
    urlQueryParams: false,
    graphQL: { document: false, variables: false },
    genAI: { inputs: false, outputs: false },
    mcp: { inputs: false, outputs: false },
    databaseQueryData: false,
    queues: false,
    stackFrameVariables: false,
  },
  enableLogs: false,
  beforeSend: scrubEvent,
  beforeBreadcrumb: scrubBreadcrumb,
};
