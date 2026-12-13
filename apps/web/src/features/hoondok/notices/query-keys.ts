// 공지 목록 React Query 키. 분류마다 따로 캐시한다(null = 전체).
export const NOTICES_KEY = ["hoondok", "notices"] as const;
export const noticesKey = (category: string | null) => [...NOTICES_KEY, category ?? "all"] as const;
