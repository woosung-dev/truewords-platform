"use client";

// 좁은 화면의 읽기 설정 시트(시안 06·06-b). 배경막을 걷어 고르는 동안 본문이 그대로 보인다.
// 닫아도 고른 값은 이번 화면에 남고 "저장 안 됨" 으로 알린다 — 다음 방문까지 남기려면 "설정 저장".
import type { ReactNode } from "react";
import type { ReaderSettings } from "../use-reader-settings";
import { ReaderSettingsActions, ReaderSettingsBody, ReaderUnsavedMark } from "./reader-settings-panel";
import { ReaderSheet } from "./reader-sheet";

export function ReaderSettingsSheet({
  settings,
  onToast,
  onClose,
  toast,
}: {
  settings: ReaderSettings;
  onToast: (message: string) => void;
  onClose: () => void;
  toast?: ReactNode;
}) {
  return (
    <ReaderSheet
      title="읽기 설정"
      onClose={onClose}
      toast={toast}
      actions={<ReaderSettingsActions settings={settings} onToast={onToast} />}
    >
      <ReaderSettingsBody settings={settings} />
      <ReaderUnsavedMark settings={settings} />
    </ReaderSheet>
  );
}
