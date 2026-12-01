import type { AnswerTermRuleResponse, AnswerTermRuleWrite } from "@truewords/api-client-ts/types";
import { fetchAPI } from "@/lib/api";

const BASE = "/admin/answer-term-rules";

export const answerTermKey = ["answer-term-rules"] as const;

export const answerTermAPI = {
  list: () => fetchAPI<AnswerTermRuleResponse[]>(BASE),
  create: (data: AnswerTermRuleWrite) =>
    fetchAPI<AnswerTermRuleResponse>(BASE, { method: "POST", body: JSON.stringify(data) }),
  // 고치기는 전체 교체다 — 켜기 스위치도 나머지 값을 함께 보낸다.
  update: (id: string, data: AnswerTermRuleWrite) =>
    fetchAPI<AnswerTermRuleResponse>(`${BASE}/${id}`, { method: "PUT", body: JSON.stringify(data) }),
  remove: (id: string) => fetchAPI<void>(`${BASE}/${id}`, { method: "DELETE" }),
};
