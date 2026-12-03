import type { ContentRightResponse } from "@truewords/api-client-ts/types";

// 훈독 화면 모델 = 생성 SDK 타입. 직접 정의하지 않는다.
export type {
  BulkRightsInput,
  BulkRightsResponse,
  ContentRightInput,
  ContentRightResponse as ContentRight,
  SeriesSummaryItem,
} from "@truewords/api-client-ts/types";

export type AuthorityGrade = NonNullable<ContentRightResponse["authority_grade"]>;
