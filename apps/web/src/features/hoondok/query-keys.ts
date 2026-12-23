// 훈독 진행 상태 React Query 키 (PLAN-HD-002 W0-W). 요약·정성·기록 화면이 각자 키를 만들지 않고 여기서 가져간다.
// 미션 완료 한 번이 세 캐시를 함께 무효화해야 하므로 PROGRESS_KEYS 로 묶는다.
export const SUMMARY_KEY = ["hoondok", "summary"] as const;
export const JEONGSEONG_KEY = ["hoondok", "jeongseong"] as const;
export const HISTORY_KEY = ["hoondok", "history"] as const;
/** 지금 공식 정성 (API-HD-132). 사용자별 값이 아니다 — 함께하기·그만하기 뒤 다시 읽는다(참여 수). */
export const OFFICIAL_JEONGSEONG_KEY = ["hoondok", "official-jeongseong"] as const;
/** 함께 읽는 사람들 익명 숫자 (PLAN-HD-009). 사용자별 값이 아니며 훈독하기 완료 직후 다시 읽는다. */
export const TOGETHER_KEY = ["hoondok", "together"] as const;

/** 미션 완료 성공(recorded·already) 시 순회 무효화하는 키 — 접두 매칭이다.
 *  together 는 서버 캐시(60초) 때문에 즉시 바뀌지 않을 수 있다 — 화면은 받은 값을 그대로 쓴다(+1 보정 없음). */
export const PROGRESS_KEYS = [SUMMARY_KEY, JEONGSEONG_KEY, HISTORY_KEY, TOGETHER_KEY] as const;

// --- 말씀 서고·읽기 기록 (PLAN-HD-007). 진행 상태와 무효화 주기가 달라 PROGRESS_KEYS 에 넣지 않는다.
export const LIBRARY_KEY = ["hoondok", "library"] as const;
export const READING_POSITIONS_KEY = ["hoondok", "reading-positions"] as const;
/** 읽음 표시 (API-HD-118). 사용자별 값이라 ["hoondok", …] 아래에 두어 로그아웃이 지운다. */
export const READ_RANGES_KEY = ["hoondok", "read-ranges"] as const;
export const readRangesKey = (userId: string | null, volume: string) => [...READ_RANGES_KEY, userId, volume] as const;

/** 최근 검색 (API-HD-122). 사용자별 값이라 ["hoondok", …] 아래에 두어 로그아웃이 지운다. */
export const RECENT_SEARCHES_KEY = ["hoondok", "recent-searches"] as const;
export const recentSearchesKey = (userId: string | null) => [...RECENT_SEARCHES_KEY, userId] as const;

export const seriesKey = (series: string) => ["hoondok", "series", series] as const;
export const sectionsKey = (volume: string) => ["hoondok", "sections", volume] as const;
export const wordsKey = (volume: string, page: number, query: { chunkId?: string; section?: number; at?: number }) =>
  ["hoondok", "words", volume, page, query.chunkId ?? null, query.section ?? null, query.at ?? null] as const;
/** 구절 형광펜·메모 (API-HD-053). 권별 목록과 나의 기록(전체)이 같은 접두라 쓰기 한 번에 함께 무효화된다. */
export const HIGHLIGHTS_KEY = ["hoondok", "highlights"] as const;
export const highlightsKey = (volume?: string) => [...HIGHLIGHTS_KEY, volume ?? "all"] as const;

/** 북마크 (API-HD-155). 권별 목록과 나의 기록(전체)이 같은 접두라 쓰기 한 번에 함께 무효화된다. */
export const PASSAGE_BOOKMARKS_KEY = ["hoondok", "passage-bookmarks"] as const;
export const passageBookmarksKey = (volume?: string) => [...PASSAGE_BOOKMARKS_KEY, volume ?? "all"] as const;

/** AI 낭독 목소리 목록·켜짐·월 상한 (PLAN-HD-011, API-HD-044). 사용자별 값이 아니다. */
export const TTS_VOICES_KEY = ["hoondok", "tts-voices"] as const;

/** 오늘의 책갈피 (API-HD-047)·active 카드 전부 (API-HD-054). 사용자별 값이 아니다 — 맞춤 카드는 기기에서 고른다. */
export const CARDS_TODAY_KEY = ["hoondok", "cards", "today"] as const;
export const CARDS_LIST_KEY = ["hoondok", "cards", "list"] as const;

// --- AI 요약 목록·상세. 목록 키의 { volume } 은 volume 이 없을 때도 객체로 남는다.
export const AI_SUMMARIES_KEY = ["hoondok", "summaries"] as const;
export const aiSummaryListKey = (volume?: string) => [...AI_SUMMARIES_KEY, { volume }] as const;
export const aiSummaryKey = (id: string) => [...AI_SUMMARIES_KEY, id] as const;

// --- 공개 질문. 목록(검색어별)만 PUBLIC_QUESTIONS_KEY 접두 무효화에 잡힌다. 상세 키는 접두가 다르다.
export const PUBLIC_QUESTIONS_KEY = ["hoondok", "public-questions"] as const;
export const publicQuestionsKey = (query: string) => [...PUBLIC_QUESTIONS_KEY, query] as const;
export const publicQuestionKey = (id: string) => ["hoondok", "public-question", id] as const;
/** 내가 저장한 공개 질문. 사용자별 값이라 로그아웃이 지우는 ["hoondok", …] 아래에 두고, 목록 접두와 겹치지 않게 이름을 따로 둔다. */
export const PUBLIC_BOOKMARKS_KEY = ["hoondok", "public-question-bookmarks"] as const;

// --- 네 단계 훈독(AI 훈독). 오늘 공개분, 없으면 null(404)
export const AI_DAILY_TODAY_KEY = ["hoondok", "ai-daily", "today"] as const;

/** 훈독 배경음 목록 (API-HD-083). 모든 훈독이 같은 목록을 쓰고 사용자별 값이 아니다. */
export const BGM_TRACKS_KEY = ["hoondok", "bgm-tracks"] as const;

/** 훈독 나눔 (API-HD-087·088). 내 나눔을 바꾸면 목록 접두를 함께 무효화한다. */
export const MEDITATE_SHARES_KEY = ["hoondok", "meditate-shares"] as const;
export const MEDITATE_SHARE_MINE_KEY = ["hoondok", "meditate-share-mine"] as const;

/** 오늘 편성 글의 내 네 단계 훈독 기록 (API-HD-094). 사용자별 값이라 ["hoondok", …] 아래에 두어 로그아웃이 지운다. */
export const MEDITATE_RECORD_KEY = ["hoondok", "meditate-record"] as const;
export const meditateRecordKey = (userId: string | null) => [...MEDITATE_RECORD_KEY, userId] as const;
/** 지난 네 단계 훈독 목록·하루 (API-HD-095·096). 사용자별 값이라 ["hoondok", …] 아래에 두고, 훈독을 마치면 접두로 다시 읽는다. */
export const MEDITATE_PAST_KEY = ["hoondok", "meditate-past"] as const;
export const meditatePastListKey = (userId: string | null) => [...MEDITATE_PAST_KEY, "list", userId] as const;
export const meditatePastDayKey = (userId: string | null, openDate: string) =>
  [...MEDITATE_PAST_KEY, "day", userId, openDate] as const;

/** 마친 정성 목록·한 건 (API-HD-098·099). 사용자별 값이라 ["hoondok", …] 아래에 두고, 마치면 접두로 다시 읽는다.
 *  JEONGSEONG_KEY 와 첫 두 칸이 달라 정성 무효화에 섞이지 않는다. */
export const JEONGSEONG_CLOSINGS_KEY = ["hoondok", "jeongseong-closings"] as const;
export const jeongseongClosingsKey = (userId: string | null) => [...JEONGSEONG_CLOSINGS_KEY, "list", userId] as const;
export const jeongseongClosingKey = (userId: string | null, periodId: string) =>
  [...JEONGSEONG_CLOSINGS_KEY, "one", userId, periodId] as const;

/** 나만의 모음 목록·한 모음 (API-HD-100·102). 사용자별 값이라 ["hoondok", …] 아래에 두고, 모음·담기를 바꾸면 접두로 다시 읽는다. */
export const COLLECTIONS_KEY = ["hoondok", "collections"] as const;
export const collectionsKey = (userId: string | null) => [...COLLECTIONS_KEY, "list", userId] as const;
export const collectionKey = (userId: string | null, collectionId: string) =>
  [...COLLECTIONS_KEY, "one", userId, collectionId] as const;

/** 훈독을 마치고 남긴 카드 목록 (API-HD-108). 남기기·빼기·보내기·모음 담기 뒤 접두로 다시 읽는다. */
export const MEDITATION_CARDS_KEY = ["hoondok", "meditation-cards"] as const;
export const meditationCardsKey = (userId: string | null) => [...MEDITATION_CARDS_KEY, userId] as const;

/** 이번 주 말씀 카드·정원 지난 주들 (API-HD-134·137). 사용자별 값이라 ["hoondok", …] 아래에 두고, 훈독을 마치면 접두로 다시 읽는다(엮인 줄). */
export const WEEKLY_BOOKMARK_KEY = ["hoondok", "weekly-bookmark"] as const;
/** 엮인 줄이 날마다 늘어 서비스 날짜(today)도 키에 넣는다 — 05시를 넘기면 새로 읽는다 */
export const weeklyBookmarkKey = (userId: string | null, today: string) =>
  [...WEEKLY_BOOKMARK_KEY, "week", userId, today] as const;
export const weeklyHistoryKey = (userId: string | null) => [...WEEKLY_BOOKMARK_KEY, "history", userId] as const;

/** 오늘의 한 줄·마음 한 장 한 줄 (API-HD-113~117). 사용자별 값이라 ["hoondok", …] 아래에 두고, 올리기 뒤 접두로 다시 읽는다. */
export const NOTES_KEY = ["hoondok", "notes"] as const;
export const weekDailyNotesKey = (userId: string, start: string) => [...NOTES_KEY, "week", userId, start] as const;
export const dailyNoteKey = (userId: string | null, date: string) => [...NOTES_KEY, "day", userId, date] as const;
export const notesListKey = (userId: string | null, kind: "daily" | "pray") =>
  [...NOTES_KEY, "list", userId, kind] as const;
/** 묵상 카드 답(API-HD-147) — 요약 하나의 질문별 답 */
export const meditateNotesKey = (userId: string | null, summaryId: string) =>
  [...NOTES_KEY, "meditate", userId, summaryId] as const;
/** 묵상 답 묶음 목록(API-HD-147) — 권 하나(읽기 노트)·전체(나의 한 줄). 답을 저장하면 이 접두로 다시 읽는다 */
export const meditateListsKey = (userId: string | null) => [...NOTES_KEY, "meditate-lists", userId] as const;
export const meditateVolumeKey = (userId: string | null, volume: string) =>
  [...meditateListsKey(userId), "volume", volume] as const;
export const meditateAllKey = (userId: string | null) => [...meditateListsKey(userId), "all"] as const;
