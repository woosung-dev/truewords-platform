"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AnswerTermRuleResponse } from "@truewords/api-client-ts/types";
import { useState } from "react";
import { toast } from "sonner";
import { AdminPageHeader } from "@/components/admin-page-header";
import { QueryErrorNotice } from "@/components/query-error-notice";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { answerTermAPI, answerTermKey } from "@/features/answer-terms/api";
import RuleDialog, { type BotOption } from "@/features/answer-terms/rule-dialog";
import { substituteSegments } from "@/features/answer-terms/substitute";
import { chatbotAPI, chatbotListKey } from "@/features/chatbot/api";

// 미리보기 예시 — 인용(따옴표·인용문)까지 바뀌고 출처 원문은 그대로임을 보여 준다.
const SAMPLE_ANSWER = `기도를 마칠 때는 아멘으로 끝맺습니다. 하나님께서는 우리를 자녀로 부르셨고, 하나님의 사랑은 조건이 없습니다.

참아버님께서는 “하나님은 사랑의 근원이시다”라고 말씀하셨습니다.
> 하나님이 바라시는 것은 참사랑입니다.

오늘도 하나님과 함께하는 하루 되시길 바랍니다. 아멘.`;
const SAMPLE_SOURCE = "하나님은 사랑의 근원이시다. 하나님이 바라시는 것은 참사랑입니다.";

const appliesTo = (rule: AnswerTermRuleResponse, botId: string) =>
  rule.enabled && (rule.chatbot_ids === null || rule.chatbot_ids.includes(botId));

export default function AnswerTermsPage() {
  const queryClient = useQueryClient();
  const rules = useQuery({ queryKey: answerTermKey, queryFn: answerTermAPI.list });
  // 서버 최대 100개. 적용 챗봇 고르기와 이름 표시에 쓴다.
  const bots = useQuery({ queryKey: chatbotListKey(100, 0), queryFn: () => chatbotAPI.list(100, 0) });
  const botOptions: BotOption[] = (bots.data?.items ?? []).map((b) => ({
    id: b.chatbot_id,
    name: b.display_name || b.chatbot_id,
  }));
  const botName = (id: string) => botOptions.find((b) => b.id === id)?.name ?? id;

  const [editing, setEditing] = useState<AnswerTermRuleResponse | "new" | null>(null);
  const [previewBot, setPreviewBot] = useState("");
  const activeBot = previewBot || botOptions[0]?.id || "";

  const toggle = useMutation({
    mutationFn: (rule: AnswerTermRuleResponse) =>
      answerTermAPI.update(rule.id, {
        source_term: rule.source_term,
        target_term: rule.target_term,
        enabled: !rule.enabled,
        chatbot_ids: rule.chatbot_ids,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: answerTermKey }),
    onError: () => toast.error("켜기·끄기를 저장하지 못했습니다."),
  });

  const previewRules = (rules.data ?? [])
    .filter((r) => appliesTo(r, activeBot))
    .map((r) => ({ source: r.source_term, target: r.target_term }));
  const segments = substituteSegments(SAMPLE_ANSWER, previewRules);
  const changed = segments.filter((s) => s.from !== undefined).length;

  return (
    <div className="page-wide space-y-6">
      <AdminPageHeader
        title="답변 용어 관리"
        description="챗봇 답변에 나온 표현을 정해 둔 말로 바꿉니다. 출처 원문은 그대로 유지합니다."
        actions={<Button onClick={() => setEditing("new")}>규칙 추가</Button>}
      />
      {bots.isError && (
        <QueryErrorNotice
          message="적용 챗봇 목록을 불러오지 못했습니다."
          hasPreviousData={bots.data !== undefined}
          isRetrying={bots.isFetching}
          onRetry={() => void bots.refetch()}
        />
      )}
      <div className="grid min-w-0 grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section aria-labelledby="rule-list-title" className="min-w-0 overflow-hidden rounded-lg border bg-card">
          <div className="flex items-baseline gap-2 border-b px-4 py-3">
            <h2 id="rule-list-title" className="text-lg font-semibold tracking-tight">
              표현 규칙
            </h2>
            {rules.data && <span className="text-sm tabular-nums text-muted-foreground">{rules.data.length}개</span>}
          </div>
          {rules.isPending ? (
            <p role="status" className="p-5 text-sm text-muted-foreground">
              불러오는 중…
            </p>
          ) : rules.isError ? (
            <div role="alert" className="flex items-center gap-3 p-5 text-sm">
              <span className="text-destructive">규칙을 불러오지 못했습니다.</span>
              <Button variant="outline" size="sm" onClick={() => rules.refetch()}>
                다시 시도
              </Button>
            </div>
          ) : rules.data.length === 0 ? (
            <p className="p-5 text-sm text-muted-foreground">아직 규칙이 없습니다.</p>
          ) : (
            <table className="w-full table-fixed text-sm" aria-label="표현 규칙">
              <thead className="border-b bg-muted/60 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-2 py-3 sm:px-4 font-medium">표현</th>
                  <th className="px-2 py-3 sm:px-4 font-medium">적용 챗봇</th>
                  <th className="w-14 px-1 py-3 text-center font-medium sm:w-20">사용</th>
                </tr>
              </thead>
              <tbody>
                {rules.data.map((rule) => (
                  <tr key={rule.id} className="border-b last:border-0 hover:bg-muted/50">
                    <td className="px-2 py-3 sm:px-4">
                      <button
                        type="button"
                        className="min-h-11 text-left font-medium [overflow-wrap:anywhere] hover:underline focus-visible:underline"
                        onClick={() => setEditing(rule)}
                      >
                        {rule.source_term} <span className="text-muted-foreground">→</span> {rule.target_term}
                      </button>
                    </td>
                    <td className="px-2 py-3 sm:px-4 [overflow-wrap:anywhere] text-muted-foreground">
                      {rule.chatbot_ids === null ? "모든 챗봇" : rule.chatbot_ids.map(botName).join(", ")}
                    </td>
                    <td className="px-1 text-center">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={rule.enabled}
                        aria-label={`${rule.source_term} 규칙 사용`}
                        disabled={toggle.isPending}
                        onClick={() => toggle.mutate(rule)}
                        className="group/switch inline-flex size-11 items-center justify-center rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                      >
                        <span
                          aria-hidden
                          className="flex h-5 w-9 items-center rounded-full bg-input group-aria-checked/switch:bg-primary"
                        >
                          <span className="ml-0.5 size-4 rounded-full bg-white transition-transform group-aria-checked/switch:translate-x-4 motion-reduce:transition-none" />
                        </span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section className="min-w-0 overflow-hidden rounded-lg border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
            <h2 className="text-lg font-semibold tracking-tight">답변 미리보기</h2>
            {botOptions.length > 0 ? (
              <div className="w-full min-w-0 sm:w-auto sm:max-w-56">
                <NativeSelect
                  aria-label="미리볼 챗봇"
                  value={activeBot}
                  onChange={(e) => setPreviewBot(e.target.value)}
                >
                  {botOptions.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            ) : null}
          </div>
          {!rules.data || (!bots.data && (bots.isLoading || bots.isError)) ? (
            <p role="status" className="p-4 text-sm text-muted-foreground">
              {rules.isError || bots.isError
                ? "규칙과 적용 챗봇을 확인한 뒤 미리볼 수 있습니다."
                : "미리보기 불러오는 중…"}
            </p>
          ) : (
            <div className="space-y-4 p-4">
              <div className="space-y-2">
                <p className="text-sm font-medium">
                  챗봇 답변 <span className="ml-1 font-normal text-muted-foreground">{changed}곳 바뀜</span>
                </p>
                <p className="whitespace-pre-wrap text-sm leading-relaxed">
                  {segments.map((s, i) =>
                    s.from === undefined ? (
                      // biome-ignore lint/suspicious/noArrayIndexKey: 고정 순서의 글 조각
                      <span key={i}>{s.text}</span>
                    ) : (
                      // biome-ignore lint/suspicious/noArrayIndexKey: 고정 순서의 글 조각
                      <ins key={i} title={`${s.from} → ${s.text}`} className="decoration-primary underline-offset-4">
                        {s.text}
                      </ins>
                    ),
                  )}
                </p>
              </div>
              <div className="space-y-2 border-t pt-4">
                <p className="text-sm font-medium">
                  출처 원문 <span className="ml-1 font-normal text-muted-foreground">· 바꾸지 않음</span>
                </p>
                <p className="text-sm leading-relaxed text-muted-foreground">{SAMPLE_SOURCE}</p>
              </div>
            </div>
          )}
        </section>
      </div>
      {editing ? (
        <RuleDialog
          key={editing === "new" ? "new" : editing.id}
          rule={editing === "new" ? null : editing}
          bots={botOptions}
          onClose={() => setEditing(null)}
          onSaved={async (message) => {
            setEditing(null);
            toast.success(message);
            await queryClient.invalidateQueries({ queryKey: answerTermKey });
          }}
        />
      ) : null}
    </div>
  );
}
