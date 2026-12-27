"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AdminPageHeader } from "@/components/admin-page-header";
import { useLeaveGuard } from "@/components/leave-guard";
import { chatbotAPI } from "@/features/chatbot/api";
import { ChatbotForm, type ChatbotFormValues } from "@/features/chatbot/components/chatbot-form";
import { ApiError } from "@/lib/api";

export default function NewChatbotPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { leave } = useLeaveGuard();

  const mutation = useMutation({
    mutationFn: (values: ChatbotFormValues) => chatbotAPI.create(values),
    onSuccess: (data) => {
      toast.success("챗봇이 생성되었습니다");
      // 목록·대시보드 캐시에 새 챗봇이 빠지지 않도록 접두 ["chatbots"] 전체를 무효화한다.
      queryClient.invalidateQueries({ queryKey: ["chatbots"] });
      leave(() => router.push(`/chatbots/${data.id}/edit`));
    },
    onError: (err: Error) => {
      // 오류 메시지 문자열에는 HTTP 상태가 들어 있지 않으므로 status 로 분기한다.
      // fetch 자체가 실패하면(네트워크) ApiError 가 아니라 TypeError 가 온다.
      const msg =
        err instanceof ApiError && err.status === 409
          ? "이미 존재하는 chatbot_id입니다"
          : err instanceof TypeError
            ? "서버에 연결할 수 없습니다"
            : "챗봇 생성에 실패했습니다";
      toast.error(msg);
    },
  });

  return (
    <div className="page-form space-y-5">
      <AdminPageHeader
        title="새 챗봇 만들기"
        actions={
          <Link
            href="/chatbots"
            className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-primary"
          >
            <ChevronLeft aria-hidden="true" className="size-4" /> 챗봇 목록
          </Link>
        }
      />

      <ChatbotForm
        mode="create"
        duplicateId={
          mutation.error instanceof ApiError && mutation.error.status === 409
            ? mutation.variables?.chatbot_id
            : undefined
        }
        isSubmitting={mutation.isPending}
        submitLabel="생성"
        submitPendingLabel="생성 중..."
        onCancel={() => router.push("/chatbots")}
        cancelLabel="취소"
        onSubmit={(values) => mutation.mutateAsync(values).catch(() => undefined)}
      />
    </div>
  );
}
