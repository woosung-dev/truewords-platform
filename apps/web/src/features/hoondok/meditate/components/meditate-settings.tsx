"use client";

import { RotateCcw } from "lucide-react";
import { useState } from "react";
import { safeLocalStorage } from "@/lib/safe-storage";
import { ReaderSettingsBody } from "../../library/components/reader-settings-panel";
import { ReaderSheet } from "../../library/components/reader-sheet";
import { type ReaderPrefs, toReaderPrefs } from "../../library/reader-prefs";
import { ReWordButton } from "./meditate-word";

export type MeditatePrefs = ReaderPrefs & { rich: boolean; illustrations: boolean };

// 말씀 서고에서 따로 저장한 책 읽기 설정에 영향을 주지 않는다.
const KEY = "hoondok:meditate-reader";
const DEFAULTS: MeditatePrefs = {
  font: "sans",
  align: "justify",
  size: 1,
  lh: 1,
  pg: 1,
  rich: true,
  illustrations: true,
};

function readPrefs(): MeditatePrefs {
  try {
    const value: unknown = JSON.parse(safeLocalStorage()?.getItem(KEY) ?? "null");
    if (!value || typeof value !== "object") return DEFAULTS;
    return {
      ...toReaderPrefs(value, DEFAULTS),
      rich: !("rich" in value && value.rich === false),
      illustrations: !("illustrations" in value && value.illustrations === false),
    };
  } catch {
    return DEFAULTS;
  }
}

export function useMeditatePrefs() {
  const [prefs, setPrefs] = useState(readPrefs);
  const [isStepMode, setStepMode] = useState(true);
  const [unsaved, setUnsaved] = useState(false);

  function update(patch: Partial<MeditatePrefs>) {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    try {
      const store = safeLocalStorage();
      store?.setItem(KEY, JSON.stringify(next));
      setUnsaved(!store);
    } catch {
      setUnsaved(true);
    }
  }

  return { prefs, update, isStepMode, setStepMode, unsaved };
}

export type MeditateSettings = ReturnType<typeof useMeditatePrefs>;

/** 발견·적용·기도 머리의 도구 줄. 새김은 아래 알약(meditate-listen.tsx)이 대신한다 */
export function MeditateTools({ settings, onOpenWord }: { settings: MeditateSettings; onOpenWord: () => void }) {
  const [isOpen, setOpen] = useState(false);
  return (
    <div className="md-reading-tools">
      <ReWordButton onClick={onOpenWord} />
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <b className="md-glyph" aria-hidden="true">
          가
        </b>
        글자 크기
      </button>
      {isOpen && <MeditateSettingsSheet settings={settings} onClose={() => setOpen(false)} />}
    </div>
  );
}

/** 글자 크기·글꼴·줄 간격·삽화를 모두 바꾸는 시트 */
export function MeditateSettingsSheet({ settings, onClose }: { settings: MeditateSettings; onClose: () => void }) {
  return (
    <ReaderSheet
      title="읽기 설정"
      closeLabel="완료"
      onClose={onClose}
      actions={
        <button type="button" className="btn btn-ghost" onClick={() => settings.update(DEFAULTS)}>
          <RotateCcw size={17} aria-hidden="true" />
          초기화
        </button>
      }
    >
      <ReaderSettingsBody
        settings={settings}
        lede={
          settings.unsaved ? "기기에 저장할 수 없어 지금 화면에만 적용돼요." : "이 기기의 매일 훈독에 바로 적용돼요."
        }
      />
      {(["rich", "illustrations"] as const).map((key) => (
        <button
          key={key}
          type="button"
          role="switch"
          className="rd-set__switch"
          aria-checked={settings.prefs[key]}
          onClick={() => settings.update({ [key]: !settings.prefs[key] })}
        >
          <b className="rd-set__swtx">{key === "rich" ? "문단과 큰 인용문" : "삽화 보기"}</b>
          <span className="rd-set__sw" aria-hidden="true" />
        </button>
      ))}
    </ReaderSheet>
  );
}
