"use client";

import { Eye, EyeOff } from "lucide-react";
import { type Ref, useState } from "react";
import { ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";

// 외부 키는 화면 state에만 두고 업로드 요청에만 실어 보낸다. 저장·로그 금지.
const KEY_PATTERN = /^AIza[\w-]{35}$/;
const KEY_HINT = "Google AI Studio의 API 키 화면에서 복사합니다.";
const FORMAT_ERROR = '형식이 맞지 않습니다. "AIza"로 시작하는 39자인지 확인하세요.';

export const isGeminiKey = (value: string) => KEY_PATTERN.test(value.trim());

// 서버가 키를 거절(422)했거나 그 키의 한도가 찬(429) 경우. 파일 검사 실패(400)와 구분된다.
export const isKeyRejection = (err: unknown): err is ApiError =>
  err instanceof ApiError && (err.status === 422 || err.status === 429);

interface GeminiKeyInputProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  error: string | null;
  onErrorChange: (error: string | null) => void;
  disabled?: boolean;
  inputRef?: Ref<HTMLInputElement>;
}

export function GeminiKeyInput({ id, value, onChange, error, onErrorChange, disabled, inputRef }: GeminiKeyInputProps) {
  const [showKey, setShowKey] = useState(false);
  const hintId = `${id}-hint`;

  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        Gemini API 키
      </label>
      <div className="relative">
        <input
          ref={inputRef}
          id={id}
          type={showKey ? "text" : "password"}
          value={value}
          disabled={disabled}
          autoComplete="off"
          spellCheck={false}
          autoCapitalize="off"
          placeholder="AIza로 시작하는 39자"
          aria-describedby={hintId}
          aria-invalid={error ? true : undefined}
          onChange={(e) => {
            onChange(e.target.value);
            if (isGeminiKey(e.target.value)) onErrorChange(null);
          }}
          onBlur={() => {
            if (value && !isGeminiKey(value)) onErrorChange(FORMAT_ERROR);
          }}
          className={cn(
            "h-9 w-full rounded-lg border bg-background px-3 pr-10 font-mono text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring",
            error && "border-destructive",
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
        id={hintId}
        className={cn("text-xs", error ? "text-destructive" : "text-muted-foreground")}
        role={error ? "alert" : undefined}
      >
        {error ?? KEY_HINT}
      </p>
    </div>
  );
}
