// 훈독 날짜(open_date·pinned_on 등)는 KST 날짜 문자열이다. `new Date("YYYY-MM-DD")` 로 로컬 시간대에 얹으면
// UTC+9 서쪽 브라우저에서 하루 전으로 밀리므로, 여기서는 문자열만 다룬다.
// web 의 formatKstDate 와 같은 방식이지만 앱 간 import 금지라 admin 이 따로 소유한다.

// 포매터는 호출마다 만들지 않고 모듈에서 한 번만 만든다(요청 상태가 없는 불변 객체)
const KST_DATE_PARTS = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** KST 오늘 `YYYY-MM-DD`. 서버 `today_kst()` 와 같은 날짜를 낸다. */
export function kstTodayIso(now: Date = new Date()): string {
  const parts = KST_DATE_PARTS.formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}
