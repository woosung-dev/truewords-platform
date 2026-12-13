// 훈독 기능 플래그 (PLAN-HD-001 결정 10). 빌드 시 고정되며 OFF(기본) 이면 훈독 화면(웹 루트 전체)은 404 다.
// 운영 이미지는 deploy-web 의 HOONDOK_ENABLED 를 넘겨야만 켜진다.
export function isHoondokEnabled(): boolean {
  return process.env.NEXT_PUBLIC_HOONDOK_ENABLED === "1";
}

// 오늘의 책갈피 (PLAN-HD-012 결정 5). 빌드 시 고정, 미설정 = OFF. 협회가 외부 공유를 허락하지 않으면 이 플래그를 끈다.
// OFF 면 홈 책갈피 카드가 없고 /bookmarks · /c/** 는 404 다. /bookmark 는 알림 url 이라
// 404 대신 홈으로 보낸다(계획 §4 — 알림을 누른 사용자가 빈 화면을 보지 않게).
export function isHoondokCardsEnabled(): boolean {
  return process.env.NEXT_PUBLIC_HOONDOK_CARDS === "1";
}

// 부엉이 마스코트 (조용한 곁 — 빈 상태·오프라인·편성 없는 날에만). 빌드 시 고정, 미설정 = OFF.
// OFF 면 지금 아이콘 그대로이고, ON 이면 그 자리에 부엉이 그림이 들어가고 정원 연속일의 불꽃 아이콘이 빠진다.
export function isHoondokMascotEnabled(): boolean {
  return process.env.NEXT_PUBLIC_HOONDOK_MASCOT === "1";
}

// 7일 정성 (읽기 정성 1a). 빌드 시 고정, 미설정 = OFF. OFF 면 홈 시작 카드·정성 홈이 없고 /path* 는 404 다.
// API 쪽 HOONDOK_PATHS_ENABLED 와 함께 켠다(웹만 켜면 목록이 비어 시작할 정성이 없다고 나온다).
export function isHoondokPathsEnabled(): boolean {
  return process.env.NEXT_PUBLIC_HOONDOK_PATHS === "1";
}

// 정성 = 책갈피의 기간 (방향 C). 빌드 시 고정, 미설정·0 = OFF(지금 홈 그대로). ON 이면 홈이 "요즘 마음 → 나의 책갈피 → 오늘의 훈독 →
// 정성 한 줄" 구도가 되고, 정성은 주제(맞춤 선택지 두 개까지)로 책갈피를 고르는 기간이 된다. /jeongseong* 는 ON 일 때만 있다.
export function isHoondokJeongseongThemeEnabled(): boolean {
  return process.env.NEXT_PUBLIC_HOONDOK_JEONGSEONG_THEME === "1";
}
