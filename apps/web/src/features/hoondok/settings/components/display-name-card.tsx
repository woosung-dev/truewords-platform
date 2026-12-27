"use client";

import { User } from "lucide-react";
import { useState } from "react";
import { HoondokButton } from "@/components/hoondok";
import { DisplayNameForm } from "@/features/identity/display-name-form";
import type { HoondokUser } from "@/features/identity/types";
import { useCurrentUser } from "@/features/identity/use-current-user";

type DisplayNameCardProps = {
  /** 고친 이름이 있는지 — 계정 관리 창이 닫기 전에 물을 때 쓴다 */
  onDirtyChange: (isDirty: boolean) => void;
  /** 이름을 저장하는 중인지 — 그동안 창이 닫히지 않는다 */
  onSavingChange: (isSaving: boolean) => void;
  /** 취소. 고친 이름이 있으면 창이 먼저 묻는다 */
  requestLeave: (action: () => void) => void;
};

// 표시 이름 — 지금 이름을 보이고 "바꾸기"를 누르면 가입 직후 확인 화면과 같은 폼을 펼친다. 로그인 전에는 그리지 않는다.
export function DisplayNameCard({ onDirtyChange, onSavingChange, requestLeave }: DisplayNameCardProps) {
  const { user, isLoading } = useCurrentUser();
  const [isEditing, setIsEditing] = useState(false);
  const [saved, setSaved] = useState(false);

  if (isLoading || !user) return null;

  function handleDone(updated: HoondokUser | null) {
    setIsEditing(false);
    setSaved(updated !== null);
  }

  return (
    <>
      <div className="ra-row">
        <span className="ra-chip" aria-hidden="true">
          <User size={20} />
        </span>
        <span className="ra-row__bd">
          <b className="ra-row__t">이름</b>
          <span className="ra-row__d">{user.display_name}</span>
        </span>
        {!isEditing && (
          <HoondokButton
            variant="ghost"
            isSmall
            onClick={() => {
              setSaved(false);
              setIsEditing(true);
            }}
            aria-label="이름 바꾸기"
          >
            바꾸기
          </HoondokButton>
        )}
      </div>
      {isEditing && (
        <div className="ra-sub">
          <DisplayNameForm
            initialName={user.display_name}
            submitLabel="저장"
            formLabel="이름 바꾸기"
            onDone={handleDone}
            onCancel={() => requestLeave(() => setIsEditing(false))}
            onDirtyChange={onDirtyChange}
            onSavingChange={onSavingChange}
          />
        </div>
      )}
      {saved && (
        <div className="ra-sub">
          <p className="hint" role="status">
            <span>이름을 바꿨어요</span>
          </p>
        </div>
      )}
    </>
  );
}
