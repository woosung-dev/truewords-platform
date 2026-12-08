"use client";

import { Dialog } from "@base-ui/react/dialog";
import { Check, Eye, EyeOff, Loader2, RotateCcw, Upload, X } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { DialogContent } from "@/components/ui/dialog";
import { ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";

// 키는 이 컴포넌트 state에만 두고 업로드 요청 한 번에만 보낸다. 저장·로그 금지.
const KEY_PATTERN = /^AIza[\w-]{35}$/;
const KEY_HINT = "Google AI Studio의 API 키 화면에서 복사합니다.";

type KeyMode = "external" | "server";

export interface ResumeTarget {
  filename: string;
  done: number;
  total: number;
}

interface ResumeUploadDialogProps {
  target: ResumeTarget | null;
  onOpenChange: (open: boolean) => void;
  onSubmit: (file: File, geminiApiKey: string | undefined) => Promise<void>;
}

// macOS 파일명은 NFD로 들어오므로 서버 volume_key와 같은 NFC로 비교한다.
const sameName = (a: string, b: string) => a.normalize("NFC") === b.normalize("NFC");

export default function ResumeUploadDialog({ target, onOpenChange, onSubmit }: ResumeUploadDialogProps) {
  const [mode, setMode] = useState<KeyMode>("external");
  const [key, setKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const keyRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const reset = () => {
    setMode("external");
    setKey("");
    setShowKey(false);
    setKeyError(null);
    setFile(null);
    setFormError(null);
  };

  const handleOpenChange = (open: boolean) => {
    if (busy) return;
    if (!open) reset();
    onOpenChange(open);
  };

  if (!target) return null;

  const external = mode === "external";
  const keyValid = KEY_PATTERN.test(key.trim());
  const fileOk = file !== null && sameName(file.name, target.filename);
  const canStart = !busy && fileOk && (!external || keyValid);
  const pct = target.total > 0 ? Math.round((target.done / target.total) * 100) : 0;

  const submit = async () => {
    if (!canStart || !file) return;
    setBusy(true);
    setFormError(null);
    try {
      await onSubmit(file, external ? key.trim() : undefined);
      setBusy(false);
      reset();
      onOpenChange(false);
    } catch (err) {
      setBusy(false);
      const message = err instanceof Error ? err.message : "재개를 시작하지 못했습니다.";
      // 키 확인 실패(400·429)는 키 칸 아래에, 그 밖은 창 아래에 보여 준다.
      if (external && err instanceof ApiError && (err.status === 400 || err.status === 429)) {
        setKeyError(message);
        keyRef.current?.focus();
        keyRef.current?.select();
      } else {
        setFormError(message);
      }
    }
  };

  return (
    <Dialog.Root open onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md" initialFocus={keyRef}>
        <div className="flex items-center justify-between border-b px-6 py-4">
          <Dialog.Title className="flex items-center gap-2 text-base font-semibold">
            <RotateCcw className="h-4 w-4 text-warning" />
            재개 업로드
          </Dialog.Title>
          <Dialog.Close
            aria-label="닫기"
            disabled={busy}
            className="rounded-lg p-1 text-muted-foreground hover:bg-admin-muted hover:text-foreground transition-colors"
          >
            <X className="h-4 w-4" />
          </Dialog.Close>
        </div>

        <form
          id="resume-upload-form"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
          className="space-y-5 px-6 py-5"
        >
          <dl className="grid grid-cols-[3rem_1fr] gap-x-3 gap-y-2 text-sm">
            <dt className="text-muted-foreground">파일</dt>
            <dd className="break-all font-medium">{target.filename}</dd>
            <dt className="text-muted-foreground">진행</dt>
            <dd className="flex items-center gap-2">
              <span className="h-1.5 w-28 overflow-hidden rounded-full border border-warning-border bg-warning-soft">
                <span className="block h-full rounded-full bg-warning" style={{ width: `${pct}%` }} />
              </span>
              <span className="text-xs tabular-nums text-muted-foreground">
                {target.done.toLocaleString()}/{target.total.toLocaleString()} ({pct}%)
              </span>
            </dd>
          </dl>

          <fieldset disabled={busy} className="space-y-2">
            <legend className="mb-2 text-xs font-medium text-muted-foreground">임베딩에 쓸 키</legend>
            {(
              [
                ["external", "다른 Gemini 키", "이번 재개에만 쓰고 저장하지 않습니다."],
                ["server", "서버 기본 키", "오늘 한도가 찼다면 같은 곳에서 다시 멈춥니다."],
              ] as const
            ).map(([value, label, desc]) => (
              <label
                key={value}
                className={cn(
                  "flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 transition-colors",
                  mode === value ? "border-primary bg-admin-muted/40" : "hover:bg-admin-muted/30",
                )}
              >
                <input
                  type="radio"
                  name="keymode"
                  value={value}
                  checked={mode === value}
                  onChange={() => {
                    setMode(value);
                    setKeyError(null);
                    if (value === "external") keyRef.current?.focus();
                  }}
                  className="mt-0.5 accent-primary"
                />
                <span className="flex flex-col">
                  <span className="text-sm font-medium">{label}</span>
                  <span className="text-xs text-muted-foreground">{desc}</span>
                </span>
              </label>
            ))}
          </fieldset>

          {external && (
            <div className="space-y-1.5">
              <label htmlFor="resume-gemini-key" className="text-sm font-medium">
                Gemini API 키
              </label>
              <div className="relative">
                <input
                  ref={keyRef}
                  id="resume-gemini-key"
                  type={showKey ? "text" : "password"}
                  value={key}
                  disabled={busy}
                  autoComplete="off"
                  spellCheck={false}
                  autoCapitalize="off"
                  placeholder="AIza로 시작하는 39자"
                  aria-describedby="resume-gemini-key-hint"
                  aria-invalid={keyError ? true : undefined}
                  onChange={(e) => {
                    setKey(e.target.value);
                    if (KEY_PATTERN.test(e.target.value.trim())) setKeyError(null);
                  }}
                  onBlur={() => {
                    if (key && !KEY_PATTERN.test(key.trim())) {
                      setKeyError('형식이 맞지 않습니다. "AIza"로 시작하는 39자인지 확인하세요.');
                    }
                  }}
                  className={cn(
                    "h-9 w-full rounded-lg border bg-background px-3 pr-10 font-mono text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    keyError && "border-destructive",
                  )}
                />
                <button
                  type="button"
                  onClick={() => setShowKey((v) => !v)}
                  aria-label={showKey ? "키 숨기기" : "키 보기"}
                  aria-pressed={showKey}
                  className="absolute inset-y-0 right-0 flex w-9 items-center justify-center text-muted-foreground hover:text-foreground"
                >
                  {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <p
                id="resume-gemini-key-hint"
                className={cn("text-xs", keyError ? "text-destructive" : "text-muted-foreground")}
                role={keyError ? "alert" : undefined}
              >
                {keyError ?? KEY_HINT}
              </p>
            </div>
          )}

          <div className="space-y-1.5">
            <span className="text-sm font-medium">같은 파일 다시 선택</span>
            <div className="flex items-center gap-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => fileRef.current?.click()}
              >
                <Upload className="mr-1 h-3.5 w-3.5" />
                파일 선택
              </Button>
              <input
                ref={fileRef}
                type="file"
                className="hidden"
                accept=".pdf,.docx,.txt"
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null);
                  e.target.value = "";
                }}
              />
              <span
                aria-live="polite"
                className={cn(
                  "flex min-w-0 items-center gap-1 truncate text-sm",
                  fileOk ? "text-success" : "text-muted-foreground",
                )}
              >
                {fileOk && <Check className="h-3.5 w-3.5 shrink-0" />}
                {file ? file.name : "선택한 파일 없음"}
              </span>
            </div>
            {file && !fileOk && (
              <p className="text-xs text-destructive">
                파일명이 달라 새 파일로 처리됩니다. &quot;{target.filename}&quot;을(를) 골라 주세요.
              </p>
            )}
          </div>

          {formError && (
            <p role="alert" className="text-sm text-destructive">
              {formError}
            </p>
          )}
        </form>

        <div className="flex justify-end gap-2 border-t px-6 py-4">
          <Button type="button" variant="outline" disabled={busy} onClick={() => handleOpenChange(false)}>
            취소
          </Button>
          <Button type="submit" form="resume-upload-form" disabled={!canStart}>
            {busy ? (
              <>
                <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                시작하는 중
              </>
            ) : external ? (
              "이 키로 재개"
            ) : (
              "기본 키로 재개"
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog.Root>
  );
}
