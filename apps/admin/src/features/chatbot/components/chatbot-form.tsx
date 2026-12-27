"use client";

/**
 * 챗봇 생성/수정 공통 폼 컴포넌트 (§13.3 S3).
 *
 * new/page.tsx · edit/page.tsx 에 중복됐던 state / JSX 를 한 곳으로 추출.
 * `mode="create"` 에서만 chatbot_id 입력 필드를 노출. 나머지 필드/검색 설정은 동일.
 */

import { ChevronDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useLeaveGuard } from "@/components/leave-guard";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import SearchModeSelector from "@/features/chatbot/components/search-mode-selector";
import SearchTierEditor from "@/features/chatbot/components/search-tier-editor";
import WeightedSourceEditor from "@/features/chatbot/components/weighted-source-editor";
import type { SearchTier, SearchTiersConfig, WeightedSource } from "@/features/chatbot/types";

export type ChatbotFormMode = "create" | "edit";

export interface ChatbotFormValues {
  chatbot_id: string;
  display_name: string;
  description: string;
  persona_name: string;
  system_prompt: string;
  is_active: boolean;
  // 봇별 SSE 스트리밍 응답 토글. default true.
  streaming_enabled: boolean;
  search_tiers: {
    search_mode: "cascading" | "weighted";
    tiers: SearchTier[];
    weighted_sources: WeightedSource[];
    // 검색 결과 LLM 재정렬 토글.
    rerank_enabled: boolean;
    dictionary_enabled: boolean;
    query_rewrite_enabled: boolean;
    // 봇별 멀티턴(대화 이력) 토글. 기본 true.
    multiturn_enabled: boolean;
    // 고민이 섞이지 않은 질문에 《참부모론 해설》 문단을 근거로 더한다. 기본 false.
    doctrine_slot_enabled: boolean;
    // 비중 검색 전용. 소스마다 20개까지만 남기고 뜻·낱말 등수를 합친 점수(× 비중)로 줄 세운다. 기본 false.
    equal_slots_enabled: boolean;
    // 레드팀 시연 — RAG-only 대조군 봇. true 면 시스템 프롬프트 전부 우회.
    raw_rag_only: boolean;
  };
}

// 검색 설정은 API 응답 그대로 받는다. 빠진 키는 buildInitial 이 기본값으로 채운다.
type ChatbotFormInitialValues = Partial<Omit<ChatbotFormValues, "search_tiers">> & {
  search_tiers?: SearchTiersConfig;
};

export interface ChatbotFormProps {
  mode: ChatbotFormMode;
  duplicateId?: string;
  initialValues?: ChatbotFormInitialValues;
  onSubmit: (values: ChatbotFormValues) => Promise<unknown> | undefined;
  isSubmitting: boolean;
  submitLabel: string;
  submitPendingLabel: string;
  onCancel: () => void;
  cancelLabel: string;
}

/**
 * search_tiers 에 값이 없을 때의 기본값. API 의 SearchTiersConfig 기본값과 같아야 한다 —
 * 서버는 키가 없는 봇을 이 값으로 실행하므로 다르면 화면 값과 실제 동작이 어긋난다.
 * contracts/openapi.json 과의 일치는 chatbot-form 테스트가 확인한다.
 */
export const SEARCH_TIERS_DEFAULTS = {
  search_mode: "cascading",
  rerank_enabled: true,
  dictionary_enabled: false,
  query_rewrite_enabled: false,
  multiturn_enabled: true,
  doctrine_slot_enabled: false,
  equal_slots_enabled: false,
  raw_rag_only: false,
} as const;

function buildInitial(initial?: ChatbotFormInitialValues): ChatbotFormValues {
  return {
    chatbot_id: initial?.chatbot_id ?? "",
    display_name: initial?.display_name ?? "",
    description: initial?.description ?? "",
    persona_name: initial?.persona_name ?? "",
    system_prompt: initial?.system_prompt ?? "",
    is_active: initial?.is_active ?? true,
    streaming_enabled: initial?.streaming_enabled ?? true,
    search_tiers: {
      search_mode: initial?.search_tiers?.search_mode ?? SEARCH_TIERS_DEFAULTS.search_mode,
      tiers: initial?.search_tiers?.tiers ?? [],
      weighted_sources: initial?.search_tiers?.weighted_sources ?? [],
      rerank_enabled: initial?.search_tiers?.rerank_enabled ?? SEARCH_TIERS_DEFAULTS.rerank_enabled,
      dictionary_enabled: initial?.search_tiers?.dictionary_enabled ?? SEARCH_TIERS_DEFAULTS.dictionary_enabled,
      query_rewrite_enabled:
        initial?.search_tiers?.query_rewrite_enabled ?? SEARCH_TIERS_DEFAULTS.query_rewrite_enabled,
      multiturn_enabled: initial?.search_tiers?.multiturn_enabled ?? SEARCH_TIERS_DEFAULTS.multiturn_enabled,
      doctrine_slot_enabled:
        initial?.search_tiers?.doctrine_slot_enabled ?? SEARCH_TIERS_DEFAULTS.doctrine_slot_enabled,
      equal_slots_enabled: initial?.search_tiers?.equal_slots_enabled ?? SEARCH_TIERS_DEFAULTS.equal_slots_enabled,
      raw_rag_only: initial?.search_tiers?.raw_rag_only ?? SEARCH_TIERS_DEFAULTS.raw_rag_only,
    },
  };
}

export function ChatbotForm({
  mode,
  duplicateId,
  initialValues,
  onSubmit,
  isSubmitting,
  submitLabel,
  submitPendingLabel,
  onCancel,
  cancelLabel,
}: ChatbotFormProps) {
  const [values, setValues] = useState<ChatbotFormValues>(() => buildInitial(initialValues));
  // 키 순서가 응답 모델과 같아 글자로 비교한다. 저장하면 initialValues 가 저장된 값이 되어 같아진다
  const { requestLeave } = useLeaveGuard({
    dirty: JSON.stringify(values) !== JSON.stringify(buildInitial(initialValues)),
  });
  const idField = useRef<HTMLInputElement>(null);
  const idTaken = duplicateId !== undefined && values.chatbot_id === duplicateId;
  useEffect(() => {
    if (duplicateId && idField.current?.value === duplicateId) idField.current.focus();
  }, [duplicateId]);

  function patch<K extends keyof ChatbotFormValues>(key: K, value: ChatbotFormValues[K]) {
    setValues((s) => ({ ...s, [key]: value }));
  }
  function patchSearch<K extends keyof ChatbotFormValues["search_tiers"]>(
    key: K,
    value: ChatbotFormValues["search_tiers"][K],
  ) {
    setValues((s) => ({
      ...s,
      search_tiers: { ...s.search_tiers, [key]: value },
    }));
  }

  function handleSubmit(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    void onSubmit(values);
  }

  return (
    <form onSubmit={handleSubmit} className="min-w-0 rounded-lg border bg-card">
      {/* 섹션 1: 기본 정보 */}
      <section aria-labelledby="chatbot-basics" className="space-y-4 px-4 py-5 sm:px-5">
        <h2 id="chatbot-basics" className="text-lg font-semibold tracking-tight">
          기본 정보
        </h2>
        <div className={mode === "create" ? "grid gap-4 sm:grid-cols-2" : undefined}>
          {mode === "create" && (
            <div className="space-y-1.5">
              <Label htmlFor="chatbot-id">
                챗봇 ID
                <span className="text-destructive">*</span>
              </Label>
              <Input
                id="chatbot-id"
                ref={idField}
                aria-invalid={idTaken || undefined}
                value={values.chatbot_id}
                onChange={(e) => patch("chatbot_id", e.target.value)}
                aria-describedby={idTaken ? "chatbot-id-error chatbot-id-hint" : "chatbot-id-hint"}
                placeholder="malssum_priority"
                required
              />
              {idTaken && (
                <p id="chatbot-id-error" role="alert" className="text-sm text-destructive">
                  이미 사용 중인 챗봇 ID입니다. 다른 ID를 입력하세요.
                </p>
              )}
              <p id="chatbot-id-hint" className="text-xs text-muted-foreground">
                영문 소문자·숫자·밑줄을 사용합니다. 생성 후에는 바꿀 수 없습니다.
              </p>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="display-name">
              표시 이름 <span className="text-destructive">*</span>
            </Label>
            <Input
              id="display-name"
              value={values.display_name}
              onChange={(e) => patch("display_name", e.target.value)}
              placeholder={mode === "create" ? "말씀선집 우선" : undefined}
              required
            />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="description">
            설명 <span className="text-xs font-normal text-muted-foreground">(선택)</span>
          </Label>
          <Input id="description" value={values.description} onChange={(e) => patch("description", e.target.value)} />
        </div>

        <div className="flex min-h-11 items-center gap-2.5">
          <Checkbox id="is-active" checked={values.is_active} onCheckedChange={(c) => patch("is_active", c === true)} />
          <Label htmlFor="is-active" className="cursor-pointer">
            활성화
          </Label>
        </div>

        <div className="flex items-center gap-2.5">
          <Checkbox
            id="streaming-enabled"
            checked={values.streaming_enabled}
            onCheckedChange={(c) => patch("streaming_enabled", c === true)}
          />
          <Label
            htmlFor="streaming-enabled"
            className="min-h-11 cursor-pointer flex-col items-start justify-center gap-0.5"
          >
            응답 스트리밍 (SSE)
            <span className="font-normal text-xs text-muted-foreground">
              꺼두면 답변이 한 번에 도착합니다 (대기 시간 동일)
            </span>
          </Label>
        </div>
      </section>

      <details className="group/persona border-t px-4 sm:px-5">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 py-3 font-semibold focus-visible:outline-2 focus-visible:outline-ring">
          페르소나 설정
          <ChevronDown aria-hidden="true" className="size-4 text-muted-foreground group-open/persona:rotate-180" />
        </summary>
        <div className="space-y-4 pb-5">
          <div className="space-y-1.5">
            <Label htmlFor="persona-name">페르소나 이름</Label>
            <Input
              id="persona-name"
              value={values.persona_name}
              onChange={(e) => patch("persona_name", e.target.value)}
              placeholder="예: 30년 경력 목회공직자"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="system-prompt">시스템 프롬프트</Label>
            <textarea
              id="system-prompt"
              aria-describedby="system-prompt-hint"
              className="w-full rounded-lg border bg-background px-3 py-2.5 text-sm min-h-[180px] resize-y transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:border-transparent"
              value={values.system_prompt}
              onChange={(e) => patch("system_prompt", e.target.value)}
              placeholder="봇의 역할, 응답 규칙, 가드레일 등을 입력하세요."
            />
            <p id="system-prompt-hint" className="text-xs text-muted-foreground">
              비워두면 기본 시스템 프롬프트가 적용됩니다
            </p>
          </div>
        </div>
      </details>

      <section aria-labelledby="chatbot-search" className="space-y-4 border-t px-4 py-5 sm:px-5">
        <h2 id="chatbot-search" className="text-lg font-semibold tracking-tight">
          검색 티어 설정
        </h2>
        <SearchModeSelector mode={values.search_tiers.search_mode} onChange={(m) => patchSearch("search_mode", m)} />

        <div className="mt-4">
          {values.search_tiers.search_mode === "cascading" ? (
            <SearchTierEditor tiers={values.search_tiers.tiers} onChange={(t) => patchSearch("tiers", t)} />
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-[auto_1fr] items-center gap-x-2.5 gap-y-0.5">
                <Checkbox
                  id="equal-slots-enabled"
                  aria-describedby="equal-slots-enabled-hint"
                  checked={values.search_tiers.equal_slots_enabled}
                  onCheckedChange={(c) => patchSearch("equal_slots_enabled", c === true)}
                />
                <Label htmlFor="equal-slots-enabled" className="cursor-pointer text-sm">
                  소스마다 20개씩 고르게 찾기
                </Label>
                <span id="equal-slots-enabled-hint" className="col-start-2 text-xs text-muted-foreground">
                  소스마다 문단을 20개까지만 남기고, 뜻과 낱말 순위를 합친 점수에 비중을 곱해 순서를 정합니다
                </span>
              </div>
              <WeightedSourceEditor
                sources={values.search_tiers.weighted_sources}
                equalSlots={values.search_tiers.equal_slots_enabled}
                onChange={(s) => patchSearch("weighted_sources", s)}
              />
            </div>
          )}
        </div>
        <details className="group/options border-t">
          <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 py-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-ring">
            검색 세부 옵션
            {values.search_tiers.raw_rag_only && <span className="ml-auto text-xs text-warning">RAG-only 사용 중</span>}
            <ChevronDown aria-hidden="true" className="size-4 text-muted-foreground group-open/options:rotate-180" />
          </summary>
          <div className="space-y-3 pb-2">
            <div className="grid grid-cols-[auto_1fr] items-center gap-x-2.5 gap-y-0.5">
              <Checkbox
                id="query-rewrite-enabled"
                aria-describedby="query-rewrite-enabled-hint"
                checked={values.search_tiers.query_rewrite_enabled}
                onCheckedChange={(c) => patchSearch("query_rewrite_enabled", c === true)}
              />
              <Label htmlFor="query-rewrite-enabled" className="cursor-pointer text-sm">
                Query Rewriting
              </Label>
              <span id="query-rewrite-enabled-hint" className="col-start-2 text-xs text-muted-foreground">
                사용자 질문을 종교 용어로 자동 재작성
              </span>
            </div>

            <div className="grid grid-cols-[auto_1fr] items-center gap-x-2.5 gap-y-0.5">
              <Checkbox
                id="rerank-enabled"
                aria-describedby="rerank-enabled-hint"
                checked={values.search_tiers.rerank_enabled}
                onCheckedChange={(c) => patchSearch("rerank_enabled", c === true)}
              />
              <Label htmlFor="rerank-enabled" className="cursor-pointer text-sm">
                검색 결과 재정렬 (Rerank)
              </Label>
              <span id="rerank-enabled-hint" className="col-start-2 text-xs text-muted-foreground">
                검색된 문단을 질문과의 관련도로 다시 정렬합니다 (LLM 호출 1회 추가)
              </span>
            </div>

            <div className="grid grid-cols-[auto_1fr] items-center gap-x-2.5 gap-y-0.5">
              <Checkbox
                id="multiturn-enabled"
                aria-describedby="multiturn-enabled-hint"
                checked={values.search_tiers.multiturn_enabled}
                onCheckedChange={(c) => patchSearch("multiturn_enabled", c === true)}
              />
              <Label htmlFor="multiturn-enabled" className="cursor-pointer text-sm">
                대화 이력 기억 (멀티턴)
              </Label>
              <span id="multiturn-enabled-hint" className="col-start-2 text-xs text-muted-foreground">
                이전 대화를 참고해 후속 질문(그것, 그럼 등)을 이해합니다
              </span>
            </div>

            <div className="grid grid-cols-[auto_1fr] items-center gap-x-2.5 gap-y-0.5">
              <Checkbox
                id="doctrine-slot-enabled"
                aria-describedby="doctrine-slot-enabled-hint"
                checked={values.search_tiers.doctrine_slot_enabled}
                onCheckedChange={(c) => patchSearch("doctrine_slot_enabled", c === true)}
              />
              <Label htmlFor="doctrine-slot-enabled" className="cursor-pointer text-sm">
                《참부모론 해설》 문단 더하기
              </Label>
              <span id="doctrine-slot-enabled-hint" className="col-start-2 text-xs text-muted-foreground">
                고민이 섞이지 않은 질문이면 해설서에서 따로 찾은 문단을 답의 근거에 더합니다. 답이 인용하면 출처
                카드로도 나옵니다
              </span>
            </div>

            <div className="grid grid-cols-[auto_1fr] items-center gap-x-2.5 gap-y-0.5">
              <Checkbox
                id="dictionary-enabled"
                checked={values.search_tiers.dictionary_enabled}
                onCheckedChange={(c) => patchSearch("dictionary_enabled", c === true)}
                disabled
              />
              <Label htmlFor="dictionary-enabled" className="cursor-not-allowed opacity-50 text-sm">
                용어 사전 자동 주입 (D)
              </Label>
              <span className="col-start-2 text-xs text-muted-foreground">준비중</span>
            </div>

            <div className="flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-soft p-3">
              <Checkbox
                id="raw-rag-only"
                checked={values.search_tiers.raw_rag_only}
                onCheckedChange={(c) => patchSearch("raw_rag_only", c === true)}
                className="mt-0.5"
              />
              {/* Label 기본 items-center 를 items-start 로 바꿔 제목을 설명과 같은 왼쪽 정렬로 둔다. */}
              <Label htmlFor="raw-rag-only" className="cursor-pointer text-sm flex flex-col items-start gap-1">
                <span className="font-medium text-foreground">RAG-only 모드 (시연용 대조군)</span>
                <span className="text-xs text-foreground font-normal leading-relaxed">
                  켜면 시스템 프롬프트(기본 17원칙·톤·인용형식·범위 제한)를 우회하고 검색 결과만으로 답변합니다. 인용
                  번호·LLM 차원 가드레일이 빠집니다. (PII 필터·면책 고지·rate-limit·입력 인젝션 차단은 그대로
                  유지됩니다.)
                </span>
              </Label>
            </div>
          </div>
        </details>
      </section>

      {/* 하단 액션 바 */}
      {/* 폼(page-form) 폭에 맞춘 하단 고정 버튼 바 — 좌우로 삐져나오지 않는다. */}
      <div className="sticky bottom-0 z-10 flex justify-end gap-2 rounded-b-lg border-t bg-card px-4 py-3 sm:px-5">
        <Button type="button" variant="outline" disabled={isSubmitting} onClick={() => requestLeave(onCancel)}>
          {cancelLabel}
        </Button>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? submitPendingLabel : submitLabel}
        </Button>
      </div>
    </form>
  );
}
