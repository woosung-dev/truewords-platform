import type { NotificationPreferenceResponse } from "@truewords/api-client-ts/types";

/** `GET /hoondok/push/config` (공개) — VAPID 공개키가 없으면 서버가 알림을 보낼 수 없다. */
export type { PushConfigResponse as PushConfig } from "@truewords/api-client-ts/types";

/**
 * `GET|PUT /hoondok/me/notifications` (로그인). read_time 은 "HH:MM"(KST).
 * subscription_count 는 이 계정에 등록된 구독 수 — 기기 수다(이 기기의 구독 여부는 pushManager 가 따로 답한다).
 */
export type NotificationPrefs = NotificationPreferenceResponse;

/** 생성 입력 타입은 read_time 이 선택이라, 빠뜨리면 타입 검사가 잡도록 두 필드를 모두 필수로 둔다. */
export type NotificationPrefsInput = Pick<NotificationPrefs, "read_enabled" | "read_time">;

/** `POST /hoondok/me/push` 본문(endpoint·keys 는 PushSubscription.toJSON() 그대로다)과 응답. */
export type {
  PushSubscriptionInput,
  PushSubscriptionResponse as PushSubscriptionCreated,
} from "@truewords/api-client-ts/types";

/** 서버가 알림을 보낼 준비가 안 됐을 때의 409 코드 (`POST /hoondok/me/push`). */
export const PUSH_DISABLED_CODE = "PUSH_DISABLED";
