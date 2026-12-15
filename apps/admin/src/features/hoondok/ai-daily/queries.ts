import { queryOptions } from "@tanstack/react-query";
import { aiDailyAPI } from "./api";

// AI 훈독 목차·목록 쿼리. 테스트가 api 모듈의 aiDailyAPI 를 바꿔 끼우므로 api.ts 와 따로 둔다.
// 경전 목차는 거의 바뀌지 않아 한 번 받으면 다시 받지 않는다.
export const tocQuery = queryOptions({
  queryKey: ["ai-daily", "toc"],
  queryFn: () => aiDailyAPI.toc(),
  staleTime: Infinity,
});

export const listQuery = queryOptions({
  queryKey: ["ai-daily", "list"],
  queryFn: () => aiDailyAPI.list(),
});
