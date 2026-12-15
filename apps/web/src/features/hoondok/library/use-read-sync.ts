"use client";

// 읽음 표시·이어 읽기의 로그인/비로그인 갈래 (API-HD-118·119·025). 보내는 순서는 read-sync.ts.
// 로그인: 계정 값 + 아직 못 보낸 outbox 를 합쳐 보인다. 비로그인: 기기 값만 보인다.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReadRanges } from "@truewords/api-client-ts/types";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { READ_RANGES_KEY, READING_POSITIONS_KEY, readRangesKey } from "../query-keys";
import { libraryAPI } from "./api";
import { addRange, markRead, type ReadRange, useDeviceReadRanges } from "./read-ranges";
import {
  flushReading,
  markReadForUser,
  pendingRanges,
  READ_OUTBOX_EVENT,
  READ_RANGES_SAVED_EVENT,
  readOutboxRaw,
  sendReadOutbox,
} from "./read-sync";

const EMPTY: readonly ReadRange[] = [];

function subscribeOutbox(onChange: () => void): () => void {
  window.addEventListener(READ_OUTBOX_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(READ_OUTBOX_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function toRanges(value: readonly (readonly number[])[]): ReadRange[] {
  return value.filter((r): r is [number, number] => r.length === 2).map(([s, e]) => [s, e] as const);
}

/** 이 권에서 끝까지 읽은 범위. userId 가 있으면 계정 값(+못 보낸 범위), 없으면 이 기기 값 */
export function useReadRanges(volume: string, userId: string | null): readonly ReadRange[] {
  const client = useQueryClient();
  const device = useDeviceReadRanges(volume);
  const outboxRaw = useSyncExternalStore(
    subscribeOutbox,
    () => (userId ? readOutboxRaw(userId) : null),
    () => null,
  );
  const query = useQuery({
    queryKey: readRangesKey(userId, volume),
    queryFn: () => libraryAPI.readRanges(volume),
    enabled: Boolean(userId && volume),
    // 다른 화면에서 보낸 뒤(저장 이벤트를 받을 화면이 없을 때) 돌아오면 다시 읽는다 — 30초 기본값이면 방금 읽은 칸이 안 읽음으로 보인다
    staleTime: 0,
    retry: 1,
  });
  // 보낸 뒤 서버가 합친 값으로 캐시를 고친다 — outbox 가 비워져도 표시가 되돌아가지 않게
  useEffect(() => {
    if (!userId) return;
    const onSaved = (event: Event) => {
      const items: unknown = (event as CustomEvent).detail;
      if (!Array.isArray(items)) return;
      for (const item of items as ReadRanges[])
        client.setQueryData<ReadRanges>(readRangesKey(userId, item.volume), item);
    };
    window.addEventListener(READ_RANGES_SAVED_EVENT, onSaved);
    return () => window.removeEventListener(READ_RANGES_SAVED_EVENT, onSaved);
  }, [client, userId]);
  const saved = query.data?.ranges;
  return useMemo(() => {
    if (!userId) return device;
    let ranges: readonly ReadRange[] = saved ? toRanges(saved) : EMPTY;
    for (const [s, e] of pendingRanges(outboxRaw, volume)) ranges = addRange(ranges, s, e);
    return ranges;
  }, [userId, device, saved, outboxRaw, volume]);
}

/** 구간 끝까지 읽음 — 로그인이면 계정으로(모아서 보낸다), 아니면 이 기기에 */
export function recordRead(userId: string | null, volume: string, start: number, end: number): void {
  if (userId) markReadForUser(userId, volume, start, end);
  else markRead(volume, start, end);
}

/**
 * 로그인 사용자의 읽기 기록 맞추기. 들어올 때·연결이 돌아올 때 남은 outbox 와 비로그인 기기 값을 계정으로 보내고,
 * 페이지를 떠날 때(pagehide·숨김·화면 나가기) 모아 둔 읽음 표시를 보낸다.
 */
export function useReadingSync(userId: string | null) {
  const client = useQueryClient();
  useEffect(() => {
    if (!userId) return;
    const flush = () => {
      void flushReading(userId).then((moved) => {
        if (moved === 0) return;
        void client.invalidateQueries({ queryKey: READ_RANGES_KEY });
        void client.invalidateQueries({ queryKey: READING_POSITIONS_KEY });
      });
    };
    const leave = () => void sendReadOutbox(userId, { keepalive: true });
    const onVisibility = () => {
      if (document.visibilityState === "hidden") leave();
    };
    flush();
    window.addEventListener("online", flush);
    window.addEventListener("pagehide", leave);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("online", flush);
      window.removeEventListener("pagehide", leave);
      document.removeEventListener("visibilitychange", onVisibility);
      void sendReadOutbox(userId);
    };
  }, [client, userId]);
}
