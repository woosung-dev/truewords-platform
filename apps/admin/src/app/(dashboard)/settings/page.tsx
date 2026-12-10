"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AdminUserResponse } from "@truewords/api-client-ts/types";
import { Ban, CheckCircle2, Loader2, UserCheck, UserPlus, UserX, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { AdminPageHeader } from "@/components/admin-page-header";
import { QueryErrorNotice } from "@/components/query-error-notice";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useMe } from "@/features/auth/hooks";
import { ApiError, fetchAPI } from "@/lib/api";
import DeactivateConfirmDialog from "./deactivate-confirm-dialog";

type StatusFilter = "all" | "active" | "inactive";

const FILTERS: { key: StatusFilter; label: string }[] = [
  { key: "all", label: "전체" },
  { key: "active", label: "활성" },
  { key: "inactive", label: "비활성" },
];

export default function SettingsPage() {
  const [showCreate, setShowCreate] = useState(false);
  const createButtonRef = useRef<HTMLButtonElement>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [validateConfirmation, setValidateConfirmation] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const confirmationRef = useRef<HTMLInputElement>(null);
  const passwordMismatch = validateConfirmation && password !== confirmPassword;
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  // 비활성화 확인 대상. null 이면 다이얼로그 닫힘.
  const [pendingTarget, setPendingTarget] = useState<AdminUserResponse | null>(null);
  const queryClient = useQueryClient();

  const {
    data: admins,
    isLoading,
    isError,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ["admin-users"],
    queryFn: () => fetchAPI<AdminUserResponse[]>("/admin/users"),
  });

  // 본인 계정 식별용 — 자기 자신은 비활성화할 수 없다(백엔드도 400 으로 거부).
  const { data: me, isError: meError, isFetching: meFetching, refetch: refetchMe } = useMe();

  const createMutation = useMutation({
    mutationFn: () =>
      fetchAPI<AdminUserResponse>("/admin/users", {
        method: "POST",
        body: JSON.stringify({ email, password, role: "admin" }),
      }),
    onSuccess: (data) => {
      toast.success(`관리자 계정이 생성되었습니다: ${data.email}`);
      setEmail("");
      setPassword("");
      setConfirmPassword("");
      setValidateConfirmation(false);
      setShowCreate(false);
      queryClient.invalidateQueries({ queryKey: ["admin-users"] });
    },
    onError: (err: Error) => {
      if (err instanceof ApiError && err.status === 409) emailRef.current?.focus();
    },
  });
  const emailTaken = createMutation.error instanceof ApiError && createMutation.error.status === 409;

  useEffect(() => {
    if (showCreate) emailRef.current?.focus();
    else if (createMutation.isSuccess) createButtonRef.current?.focus();
  }, [showCreate, createMutation.isSuccess]);

  const statusMutation = useMutation({
    mutationFn: (vars: { id: string; email: string; isActive: boolean }) =>
      fetchAPI<AdminUserResponse>(`/admin/users/${vars.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ is_active: vars.isActive }),
      }),
    onSuccess: (_data, vars) => {
      // success-feedback — 무엇이 어떻게 됐는지 대상까지 밝힌다.
      toast.success(
        vars.isActive ? `활성화되었습니다: ${vars.email}` : `비활성화되었습니다: ${vars.email} (새 로그인 차단)`,
      );
      setPendingTarget(null);
      queryClient.invalidateQueries({ queryKey: ["admin-users"] });
    },
    onError: (err: Error) => {
      // error-clarity — 원인 + 다음 행동을 함께 제시.
      // status 로 분기한다. backend 의 HTTPException 은 전용 handler 가 없어
      // `{"detail": ...}` 로 내려오고 ApiError.message 는 일반 문구로 대체되므로,
      // 메시지 문자열 매칭은 신뢰할 수 없다.
      const status = err instanceof ApiError ? err.status : 0;
      const msg =
        status === 400
          ? "본인 계정은 비활성화할 수 없습니다. 다른 관리자 계정으로 진행하세요."
          : status === 404
            ? "계정을 찾을 수 없습니다. 목록을 새로고침해 주세요."
            : status === 403
              ? "권한이 없습니다. 관리자 계정으로 다시 로그인해 주세요."
              : status >= 500
                ? "서버 오류로 실패했습니다. 잠시 후 다시 시도해 주세요."
                : "상태 변경에 실패했습니다. 잠시 후 다시 시도해 주세요.";
      toast.error(msg);
    },
  });

  const counts = useMemo(() => {
    const active = admins?.filter((a) => a.is_active).length ?? 0;
    return { all: admins?.length ?? 0, active, inactive: (admins?.length ?? 0) - active };
  }, [admins]);

  const visibleAdmins = useMemo(() => {
    if (!admins) return [];
    if (statusFilter === "active") return admins.filter((a) => a.is_active);
    if (statusFilter === "inactive") return admins.filter((a) => !a.is_active);
    return admins;
  }, [admins, statusFilter]);

  function handleSubmit(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    createMutation.reset();
    setValidateConfirmation(password !== confirmPassword);
    if (password !== confirmPassword) {
      confirmationRef.current?.focus();
      return;
    }
    createMutation.mutate();
  }

  return (
    <div className="page-wide space-y-6">
      <AdminPageHeader
        title="관리자 계정"
        actions={
          <Button
            type="button"
            ref={createButtonRef}
            variant={showCreate ? "outline" : "default"}
            aria-controls="admin-create-form"
            aria-expanded={showCreate}
            disabled={createMutation.isPending}
            onClick={() => setShowCreate(!showCreate)}
          >
            {showCreate ? <X aria-hidden="true" /> : <UserPlus aria-hidden="true" />}
            {showCreate ? "입력 접기" : "새 관리자 추가"}
          </Button>
        }
      />

      <div id="admin-create-form" hidden={!showCreate}>
        <form
          onSubmit={handleSubmit}
          aria-labelledby="admin-create-heading"
          className="space-y-4 rounded-lg border bg-card px-4 py-5 sm:px-5"
        >
          <h2 id="admin-create-heading" className="text-lg font-semibold tracking-tight">
            관리자 계정 생성
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="admin-email">
                이메일 <span className="text-destructive">*</span>
              </Label>
              <Input
                id="admin-email"
                ref={emailRef}
                type="email"
                autoComplete="off"
                value={email}
                readOnly={createMutation.isPending}
                aria-invalid={emailTaken || undefined}
                aria-describedby={emailTaken ? "admin-email-error" : undefined}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (emailTaken) createMutation.reset();
                }}
                placeholder="admin@example.com"
                required
              />
              {emailTaken && (
                <p id="admin-email-error" role="alert" className="text-sm text-destructive">
                  이미 존재하는 이메일입니다. 다른 이메일을 입력하세요.
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="admin-password">
                비밀번호 <span className="text-destructive">*</span>
              </Label>
              <Input
                id="admin-password"
                type="password"
                autoComplete="new-password"
                readOnly={createMutation.isPending}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="비밀번호"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="admin-confirm">
                비밀번호 확인 <span className="text-destructive">*</span>
              </Label>
              <Input
                id="admin-confirm"
                ref={confirmationRef}
                type="password"
                autoComplete="new-password"
                readOnly={createMutation.isPending}
                aria-invalid={passwordMismatch || undefined}
                aria-describedby={passwordMismatch ? "admin-confirm-error" : undefined}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="비밀번호 재입력"
                required
              />
              {passwordMismatch && (
                <p id="admin-confirm-error" role="alert" className="text-sm text-destructive">
                  비밀번호가 일치하지 않습니다. 위와 같은 비밀번호를 입력하세요.
                </p>
              )}
            </div>
          </div>
          {createMutation.isError && !emailTaken && (
            <p role="alert" className="text-sm text-destructive">
              {createMutation.error instanceof TypeError
                ? "서버에 연결할 수 없습니다. 연결을 확인하고 다시 시도하세요."
                : "계정 생성에 실패했습니다. 잠시 후 다시 시도하세요."}
            </p>
          )}
          <Button type="submit" disabled={createMutation.isPending}>
            {createMutation.isPending ? "생성 중..." : "관리자 추가"}
          </Button>
        </form>
      </div>

      {/* 관리자 계정 목록 */}
      <section aria-labelledby="admin-list-heading" className="overflow-hidden rounded-lg border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
          <h2 id="admin-list-heading" className="text-lg font-semibold tracking-tight">
            관리자 계정 목록
          </h2>

          {/* 상태 필터 — 비활성 계정이 다수일 때 활성 계정을 바로 찾기 위함 */}
          {admins && admins.length > 0 && (
            <fieldset
              aria-label="상태로 목록 필터"
              className="flex flex-wrap items-center gap-1 rounded-md bg-muted p-1"
            >
              {FILTERS.map((f) => {
                const selected = statusFilter === f.key;
                return (
                  <button
                    key={f.key}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setStatusFilter(f.key)}
                    className={`min-h-8 max-md:min-h-11 rounded-sm px-2.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring ${
                      selected ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {f.label}
                    <span className="ml-1 tabular-nums">{counts[f.key]}</span>
                  </button>
                );
              })}
            </fieldset>
          )}
        </div>

        {isError && (
          <QueryErrorNotice
            message="관리자 계정 목록을 불러오지 못했습니다."
            hasPreviousData={admins !== undefined}
            isRetrying={isFetching}
            onRetry={() => void refetch()}
          />
        )}
        {meError && (
          <QueryErrorNotice
            message="현재 계정을 확인하지 못했습니다. 상태 변경은 확인 후 가능합니다."
            hasPreviousData={me !== undefined}
            isRetrying={meFetching}
            onRetry={() => void refetchMe()}
          />
        )}
        {isError && admins === undefined ? null : isLoading ? (
          <div className="space-y-2 p-4">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : !admins || admins.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">등록된 관리자가 없습니다</p>
        ) : visibleAdmins.length === 0 ? (
          // empty-states — 필터 때문에 비었음을 알리고 되돌릴 행동을 제공
          <div className="py-6 text-center text-sm text-muted-foreground space-y-2">
            <p>{statusFilter === "active" ? "활성" : "비활성"} 상태인 계정이 없습니다</p>
            <Button variant="outline" size="sm" onClick={() => setStatusFilter("all")}>
              전체 보기
            </Button>
          </div>
        ) : (
          <Table className="[&_th]:px-4 [&_td]:px-4 max-sm:[&_th]:px-3 max-sm:[&_td]:px-3">
            <TableHeader>
              <TableRow className="bg-muted/60 hover:bg-muted/60">
                <TableHead className="font-semibold text-foreground">이메일</TableHead>
                <TableHead className="hidden md:table-cell font-semibold text-foreground">역할</TableHead>
                <TableHead className="hidden sm:table-cell font-semibold text-foreground">상태</TableHead>
                <TableHead className="hidden md:table-cell font-semibold text-foreground">생성일</TableHead>
                <TableHead className="font-medium text-muted-foreground text-right">상태 변경</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visibleAdmins.map((admin) => {
                const isSelf = me?.user_id === admin.id;
                const isBusy = statusMutation.isPending && statusMutation.variables?.id === admin.id;

                return (
                  <TableRow key={admin.id} className="hover:bg-admin-muted/30 transition-colors">
                    <TableCell className="font-medium">
                      <span className="break-all whitespace-normal">{admin.email}</span>
                      <span className="mt-1 block text-xs text-muted-foreground sm:hidden">
                        상태: {admin.is_active ? "활성" : "비활성"}
                      </span>
                      <details className="md:hidden">
                        <summary className="min-h-11 content-center cursor-pointer py-3 text-xs font-normal text-primary underline underline-offset-4">
                          계정 정보
                        </summary>
                        <p className="text-xs font-normal text-muted-foreground whitespace-normal">
                          역할: {admin.role.toLowerCase()}
                          <br />
                          생성: {new Date(admin.created_at).toLocaleString("ko-KR")}
                        </p>
                      </details>
                      {isSelf && <StatusBadge className="ml-2">본인</StatusBadge>}
                    </TableCell>
                    <TableCell className="hidden md:table-cell">
                      <span className="text-sm text-muted-foreground">{admin.role.toLowerCase()}</span>
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      {/* color-not-only — 아이콘 + 텍스트로 색 없이도 상태 구분 */}
                      {admin.is_active ? (
                        <StatusBadge tone="success" className="gap-1">
                          <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                          활성
                        </StatusBadge>
                      ) : (
                        <StatusBadge className="gap-1">
                          <Ban className="w-3 h-3" aria-hidden="true" />
                          비활성
                        </StatusBadge>
                      )}
                    </TableCell>
                    <TableCell className="hidden md:table-cell text-sm text-muted-foreground whitespace-nowrap">
                      {new Date(admin.created_at).toLocaleString("ko-KR")}
                    </TableCell>
                    <TableCell className="text-right">
                      {admin.is_active ? (
                        <Button
                          variant="outline"
                          // destructive-emphasis — 표 안이라 solid 대신 테두리/텍스트로 위험을 표시
                          className="hover:bg-destructive/10 hover:text-destructive disabled:cursor-not-allowed"
                          disabled={!me || isSelf || isBusy}
                          aria-disabled={!me || isSelf || isBusy}
                          title={isSelf ? "본인 계정은 비활성화할 수 없습니다" : `${admin.email} 비활성화`}
                          aria-label={isSelf ? "본인 계정은 비활성화할 수 없습니다" : `${admin.email} 비활성화`}
                          onClick={() => setPendingTarget(admin)}
                        >
                          {isBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <UserX className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          <span className="ml-1.5">비활성화</span>
                        </Button>
                      ) : (
                        // 활성화는 되돌리기(undo) 경로이며 위험하지 않아 확인 없이 즉시 실행
                        <Button
                          variant="outline"
                          disabled={!me || isBusy}
                          aria-disabled={!me || isBusy}
                          title={`${admin.email} 활성화`}
                          aria-label={`${admin.email} 활성화`}
                          onClick={() =>
                            statusMutation.mutate({
                              id: admin.id,
                              email: admin.email,
                              isActive: true,
                            })
                          }
                        >
                          {isBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                          ) : (
                            <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          <span className="ml-1.5">활성화</span>
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </section>

      <DeactivateConfirmDialog
        open={pendingTarget !== null}
        onOpenChange={(open) => {
          if (!open) setPendingTarget(null);
        }}
        email={pendingTarget?.email ?? null}
        busy={statusMutation.isPending}
        onConfirm={() => {
          if (!pendingTarget) return;
          statusMutation.mutate({
            id: pendingTarget.id,
            email: pendingTarget.email,
            isActive: false,
          });
        }}
      />
    </div>
  );
}
