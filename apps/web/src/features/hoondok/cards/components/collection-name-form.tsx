"use client";

// 모음 이름 한 칸 (만들기·이름 바꾸기 공용). 앞뒤 공백을 지운 뒤 1~20자만 보낸다 — 서버(API-HD-101·103)와 같은 규칙.
import { type FormEvent, useId, useState } from "react";
import { HoondokButton } from "@/components/hoondok";
import { COLLECTION_NAME_MAX, collectionName } from "../collections";

export function CollectionNameForm({
  initial = "",
  submitLabel,
  isPending,
  error,
  onSubmit,
  onCancel,
  onDirtyChange,
}: {
  initial?: string;
  submitLabel: string;
  isPending: boolean;
  /** 서버 실패 문구. 없으면 그리지 않는다 */
  error?: string | null;
  onSubmit: (name: string) => void;
  onCancel?: () => void;
  /** 적은 이름이 처음 값과 달라졌는지 — 시트가 닫기 전에 물을 때 쓴다 */
  onDirtyChange: (isDirty: boolean) => void;
}) {
  const inputId = useId();
  const helpId = useId();
  const [value, setValue] = useState(initial);
  const name = collectionName(value);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (name && !isPending) onSubmit(name);
  }

  return (
    <form className="bkc-form" onSubmit={handleSubmit}>
      <div className="field">
        <label className="field__label" htmlFor={inputId}>
          모음 이름
        </label>
        <input
          id={inputId}
          value={value}
          maxLength={COLLECTION_NAME_MAX}
          autoComplete="off"
          aria-describedby={helpId}
          onChange={(event) => {
            const next = event.target.value;
            setValue(next);
            onDirtyChange(next.trim() !== "" && next.trim() !== initial.trim());
          }}
        />
        <p className="field__help" id={helpId}>
          {COLLECTION_NAME_MAX}자까지
        </p>
      </div>
      {error && (
        <p className="hint hint--alert" role="alert">
          {error}
        </p>
      )}
      <div className="js-close__cta">
        <HoondokButton type="submit" disabled={!name} isLoading={isPending}>
          {submitLabel}
        </HoondokButton>
        {onCancel && (
          <HoondokButton variant="line" onClick={onCancel}>
            그만두기
          </HoondokButton>
        )}
      </div>
    </form>
  );
}
