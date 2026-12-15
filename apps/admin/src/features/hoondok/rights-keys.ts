// 원문 권리 쿼리 키. 권리를 바꾸면 이 접두사로 목록·시리즈 요약을 함께 무효화한다.
// 테스트가 rights-api 모듈을 통째로 바꿔 끼우므로 키는 따로 둔다.
export const contentRightsKey = ["hoondok", "content-rights"] as const;
export const contentRightsSeriesKey = [...contentRightsKey, "series"] as const;
