"use client";

// 마친 정성 읽기·저장 (API-HD-097~099). 로그인한 사람만 부르고(키에 사용자 id), 한 건 보기의 404 는 "없는 정성(null)"이다.
// 목록을 읽을 때 이 기기에만 남은 예전 마치기가 있으면 한 번 계정으로 올린다(closings.ts uploadDeviceClosings).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@truewords/api-client-ts";
import type { HoondokUser } from "@/features/identity/types";
import {
  type JeongseongClosingDetail,
  type JeongseongClosingInput,
  type JeongseongClosingItem,
  jeongseongAPI,
} from "../jeongseong-api";
import { JEONGSEONG_CLOSINGS_KEY, JEONGSEONG_KEY, jeongseongClosingKey, jeongseongClosingsKey } from "../query-keys";
import { parseClosings, readClosingsRaw, uploadDeviceClosings, writeDeviceClosings } from "./closings";

// 같은 기기에서 올리기가 겹치지 않게 — 화면 여러 곳이 동시에 목록을 읽어도 한 번만 올린다
let uploading: Promise<number> | null = null;

function uploadOnce(serverIds: ReadonlySet<string>): Promise<number> {
  uploading ??= (async () => {
    const { kept, saved } = await uploadDeviceClosings(
      parseClosings(readClosingsRaw()),
      serverIds,
      jeongseongAPI.closings.save,
    );
    writeDeviceClosings(kept);
    return saved;
  })().finally(() => {
    uploading = null;
  });
  return uploading;
}

async function fetchClosings(): Promise<JeongseongClosingItem[]> {
  const { items } = await jeongseongAPI.closings.list();
  if (parseClosings(readClosingsRaw()).length === 0) return items;
  const saved = await uploadOnce(new Set(items.map((item) => item.period_id)));
  return saved > 0 ? (await jeongseongAPI.closings.list()).items : items;
}

/** 마친 정성 전부(최근 마친 순). */
export function useJeongseongClosings(user: HoondokUser | null) {
  return useQuery({
    queryKey: jeongseongClosingsKey(user?.id ?? null),
    queryFn: fetchClosings,
    enabled: Boolean(user),
    // 실패가 길게 재시도되면 홈·정원의 정성 자리가 그동안 비므로 한 번만 다시 시도한다
    retry: 1,
  });
}

async function fetchClosing(periodId: string): Promise<JeongseongClosingDetail | null> {
  try {
    return await jeongseongAPI.closings.get(periodId);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

/** isEnabled 가 거짓이면(로그인 전·형식이 틀린 id) 부르지 않는다 */
export function useJeongseongClosing(user: HoondokUser | null, periodId: string, isEnabled: boolean) {
  return useQuery({
    queryKey: jeongseongClosingKey(user?.id ?? null, periodId),
    queryFn: () => fetchClosing(periodId),
    enabled: Boolean(user) && isEnabled,
  });
}

/** 마치기 저장(덮어쓰기). 성공하면 마친 목록과 정성 상태를 다시 읽는다. */
export function useSaveJeongseongClosing() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ periodId, body }: { periodId: string; body: JeongseongClosingInput }) =>
      jeongseongAPI.closings.save(periodId, body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: JEONGSEONG_CLOSINGS_KEY });
      void queryClient.invalidateQueries({ queryKey: JEONGSEONG_KEY });
    },
  });
}
