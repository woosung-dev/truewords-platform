import { queryOptions } from "@tanstack/react-query";
import { LIBRARY_KEY } from "../query-keys";
import { libraryAPI } from "./api";

/** 서고 목록 쿼리의 키·함수. staleTime 은 호출처마다 다르게 두므로 여기서 정하지 않는다. */
export const libraryQueryOptions = queryOptions({ queryKey: LIBRARY_KEY, queryFn: () => libraryAPI.list() });
