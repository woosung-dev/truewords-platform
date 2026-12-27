"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { use } from "react";
import { toast } from "sonner";
import { AdminPageHeader } from "@/components/admin-page-header";
import { QueryErrorNotice } from "@/components/query-error-notice";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { chatbotAPI } from "@/features/chatbot/api";
import { ChatbotForm, type ChatbotFormValues } from "@/features/chatbot/components/chatbot-form";

export default function EditChatbotPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const queryClient = useQueryClient();

  const {
    data: config,
    isLoading,
    isError,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ["chatbot", id],
    queryFn: () => chatbotAPI.get(id),
  });

  const mutation = useMutation({
    mutationFn: (values: ChatbotFormValues) =>
      chatbotAPI.update(id, {
        display_name: values.display_name,
        description: values.description,
        persona_name: values.persona_name,
        system_prompt: values.system_prompt,
        search_tiers: values.search_tiers,
        is_active: values.is_active,
        streaming_enabled: values.streaming_enabled,
      }),
    onSuccess: (saved) => {
      toast.success("저장되었습니다");
      // 다시 받기 전에도 저장된 값이 처음 값이어야 떠날 때 묻지 않는다
      queryClient.setQueryData(["chatbot", id], saved);
      queryClient.invalidateQueries({ queryKey: ["chatbot", id] });
      queryClient.invalidateQueries({ queryKey: ["chatbots"] });
    },
    onError: (err: Error) => {
      // 메시지에는 "연결" 같은 문구가 없다. fetch 자체가 실패하면(네트워크) TypeError 가 온다.
      toast.error(err instanceof TypeError ? "서버에 연결할 수 없습니다" : "저장에 실패했습니다");
    },
  });

  if (isLoading) {
    return (
      <div className="page-form space-y-4">
        <Skeleton className="h-5 w-32" />
        <Skeleton className="h-9 w-56" />
        <div className="rounded-xl border p-5 space-y-4">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
        </div>
        <div className="rounded-xl border p-5 space-y-4">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
      </div>
    );
  }

  if (!config) {
    return (
      <div className="page-form space-y-4">
        <AdminPageHeader title="챗봇 편집" />
        <QueryErrorNotice message="설정을 불러올 수 없습니다." isRetrying={isFetching} onRetry={() => void refetch()} />
        <Link href="/chatbots" className={buttonVariants({ variant: "outline", size: "sm" })}>
          목록으로 돌아가기
        </Link>
      </div>
    );
  }

  return (
    <div className="page-form space-y-5">
      <AdminPageHeader
        title={config.display_name}
        description={<span className="font-mono">{config.chatbot_id}</span>}
        actions={
          <Link
            href="/chatbots"
            className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-primary"
          >
            <ChevronLeft aria-hidden="true" className="size-4" /> 챗봇 목록
          </Link>
        }
      />
      {isError && (
        <QueryErrorNotice
          message="설정을 갱신하지 못했습니다."
          hasPreviousData
          isRetrying={isFetching}
          onRetry={() => void refetch()}
        />
      )}
      <ChatbotForm
        mode="edit"
        initialValues={{
          display_name: config.display_name,
          description: config.description,
          persona_name: config.persona_name ?? "",
          system_prompt: config.system_prompt ?? "",
          is_active: config.is_active,
          streaming_enabled: config.streaming_enabled,
          // 비어 있는 값은 폼이 서버 기본값으로 채운다.
          search_tiers: config.search_tiers,
        }}
        isSubmitting={mutation.isPending}
        submitLabel="저장"
        submitPendingLabel="저장 중..."
        onCancel={() => router.push("/chatbots")}
        cancelLabel="목록으로"
        onSubmit={(values) => mutation.mutateAsync(values).catch(() => undefined)}
      />
    </div>
  );
}
