// PLAN-HD-011 AI 낭독 목소리 API 어댑터. 목록(API-HD-044)은 생성 SDK, 문장 mp3(API-HD-072·165)는 바이너리라
// SDK 대신 같은 origin 프록시를 직접 fetch 한다. 텍스트는 보내지 않는다 — 서버가 식별자로 본문을 찾는다.
import type { TtsVoice, TtsVoicesResponse } from "@truewords/api-client-ts/types";
import { HOONDOK_API_BASE as BASE, hoondokRequest as request } from "../../api-client";
import { errorCode } from "../../api-errors";
import { hoondokFetch } from "../../observability/report";
import type { SpeechParagraph } from "./use-speech-reader";

export type AiVoiceId = TtsVoice["id"];
/** 브라우저 음성(Web Speech). AI 목소리를 쓸 수 없을 때의 대체 경로다. */
export const DEVICE_VOICE = "device" as const;
export type VoiceChoice = AiVoiceId | typeof DEVICE_VOICE;

/** AI 목소리를 쓰지 못하는 이유. null 이면 쓸 수 있다.
 * daily = 내 최근 24시간 한도, busy = 요청 빈도 제한(짧게 재시도한 뒤에도). busy·error 는 일시적이다. */
export type AiUnavailable = "loading" | "login" | "disabled" | "quota" | "daily" | "busy" | "error";

export class VoiceAudioError extends Error {
  constructor(readonly reason: Exclude<AiUnavailable, "loading">) {
    super(reason);
  }
}

export const voiceAPI = {
  voices: () => request<TtsVoicesResponse>("/hoondok/tts/voices", { cache: "no-store" }),
};

/** 단락의 sentence 번째 문장 mp3 경로. 원문 뷰 청크(API-HD-072)나 오늘 훈독 단락(API-HD-165)이다. 문장 자르기는 서버가 한다. */
export function sentenceAudioUrl(paragraph: SpeechParagraph, sentence: number, voice: AiVoiceId): string {
  const path = paragraph.audioPath ?? `chunks/${encodeURIComponent(paragraph.id)}`;
  return `${BASE}/hoondok/tts/${path}/sentences/${sentence}?voice=${voice}`;
}

/** 오늘 훈독 원문 단락(source_paragraphs 순번)의 음성 자리 */
export function dailyAudioPath(contentId: string, paragraph: number): string {
  return `ai-daily/${encodeURIComponent(contentId)}/paragraphs/${paragraph}`;
}

export type VoiceAudio = {
  blob: Blob;
  /** 이 단락의 문장 수(X-Tts-Sentence-Count). 헤더가 없거나 이상하면 null. */
  sentenceCount: number | null;
};

function sentenceCount(response: Response): number | null {
  const value = Number(response.headers.get("X-Tts-Sentence-Count"));
  return Number.isInteger(value) && value > 0 ? value : null;
}

/** 요청 빈도 제한(429 RATE_LIMIT_EXCEEDED)에 걸리면 이만큼 기다렸다가 다시 받는다. 모임에서 한 IP 를 함께 쓸 때 잠깐 걸린다. */
export const RATE_LIMIT_RETRY_MS = [600, 1500] as const;

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 문장 mp3 를 받는다. 실패는 VoiceAudioError 로 이유를 구분한다 — 호출자가 브라우저 음성으로 돌아간다. */
export async function fetchVoiceAudio(url: string): Promise<VoiceAudio> {
  for (let attempt = 0; ; attempt += 1) {
    let response: Response;
    try {
      // 서버는 이 헤더가 없는 요청을 다른 사이트 요청으로 보고 막는다(한도 보호).
      response = await hoondokFetch(url, {
        credentials: "include",
        headers: { "X-Requested-With": "XMLHttpRequest" },
      });
    } catch {
      throw new VoiceAudioError("error");
    }
    if (response.ok) return { blob: await response.blob(), sentenceCount: sentenceCount(response) };
    if (response.status === 401) throw new VoiceAudioError("login");
    const code = await errorCode(response);
    if (code === "RATE_LIMIT_EXCEEDED") {
      // 일시적이다 — 잠깐 기다렸다 다시 받는다. 그래도 안 되면 이번만 기기 음성으로 읽는다(고정하지 않는다).
      const delay = RATE_LIMIT_RETRY_MS[attempt];
      if (delay === undefined) throw new VoiceAudioError("busy");
      await wait(delay);
      continue;
    }
    if (code === "TTS_QUOTA_EXCEEDED") throw new VoiceAudioError("quota");
    if (code === "TTS_USER_LIMIT_EXCEEDED") throw new VoiceAudioError("daily");
    if (code === "TTS_DISABLED") throw new VoiceAudioError("disabled");
    throw new VoiceAudioError("error");
  }
}

/** 목소리 견본(정적 파일, 5초). 줄을 누르면 4초만 들려준다. */
export function voiceSampleUrl(voice: AiVoiceId): string {
  return `/hoondok/voices/${voice}.mp3`;
}
