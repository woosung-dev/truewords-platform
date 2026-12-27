"use client";

// PLAN-HD-011 듣기 설정 시트 — "1안 조용한 목록" 시안(proposals/voice-picker/refine.html #p1).
// 제목 + 닫기, 얇은 구분선 목록(이름 16px·설명 13px), 선택 표시는 체크 하나, 견본 재생 중엔 스피커.
// 아래에 듣는 시간 10/20/30/60분과 읽기 속도 0.8/1.0/1.2 가 목소리 줄과 같은 높이의 줄로 이어진다. 카드 테두리·줄마다 미리 듣기·확인 버튼은 두지 않는다.
// 배경막·포커스 가둠은 <dialog> 가 맡고, Esc·바깥 누르기로 닫으면 포커스는 칩으로 돌아간다(호출자가 opener 를 준다).
import { Check, Volume2 } from "lucide-react";
import {
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { useSheetDragDismiss } from "@/components/hoondok";
import { openDialog } from "@/components/hoondok/dialog-sheet";
import type { ReadAloud } from "./use-read-aloud";
import { SPEECH_RATES } from "./use-speech-reader";
import { DEVICE_VOICE, type VoiceChoice } from "./voice-api";
import { LISTEN_MINUTES } from "./voice-prefs";

type Row = { id: VoiceChoice; label: string; description: string };
const DEVICE_ROW: Row = { id: DEVICE_VOICE, label: "기기 음성", description: "이 기기에 들어 있는 목소리" };

const LEFT_REFRESH_MS = 5000;

function MinutesHint({ minutesLeft }: { minutesLeft: ReadAloud["minutesLeft"] }) {
  const [left, setLeft] = useState(minutesLeft);
  useEffect(() => {
    const refresh = () => setLeft(minutesLeft());
    refresh();
    const timer = setInterval(refresh, LEFT_REFRESH_MS);
    return () => clearInterval(timer);
  }, [minutesLeft]);
  return left === null ? "지나면 멈춰요" : `${left}분 남았어요`;
}

/** 이름 + 붙은 버튼 한 줄. 누르면 바로 바뀐다(확인 버튼 없음). */
function SettingRow<T extends number>({
  name,
  hint,
  values,
  selected,
  onSelect,
  text,
  spoken = text,
}: {
  name: string;
  hint?: ReactNode;
  values: readonly T[];
  selected: T;
  onSelect: (value: T) => void;
  text: (value: T) => string;
  /** 스크린리더가 읽을 말. 보이는 글자와 다를 때만 준다 */
  spoken?: (value: T) => string;
}) {
  const nameId = useId();
  return (
    <div className="vs__set">
      <span className="vs__bd">
        <span id={nameId}>{name}</span>
        {hint && <span className="vs__d">{hint}</span>}
      </span>
      {/* biome-ignore lint/a11y/useSemanticElements: fieldset 은 기본 테두리·여백·min-width 가 생겨 배치가 바뀌므로 div 에 묶음 역할과 이름만 준다 */}
      <div className="vs__seg" role="group" aria-labelledby={nameId}>
        {values.map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={selected === value}
            aria-label={spoken(value)}
            onClick={() => onSelect(value)}
          >
            {text(value)}
          </button>
        ))}
      </div>
    </div>
  );
}

export function VoiceSheet({
  reader,
  opener,
  onClose,
}: {
  reader: ReadAloud;
  opener: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const rows: Row[] = reader.voices.length > 0 ? reader.voices : [DEVICE_ROW];

  useEffect(() => {
    const chip = opener.current;
    // iOS 는 손가락으로 열어도 옮긴 포커스에 테두리를 그린다 — 키보드로 연 때만 보이게 한다.
    const focusVisible = chip?.matches(":focus-visible") ?? false;
    const dialog = dialogRef.current;
    if (dialog) openDialog(dialog);
    // 열리면 지금 고른 줄(없으면 첫 줄 — Tab 을 받는 줄)로 포커스를 옮긴다.
    listRef.current?.querySelector<HTMLElement>('[role="radio"][tabindex="0"]')?.focus({ focusVisible });
    return () => {
      if (chip?.isConnected) chip.focus({ focusVisible });
    };
  }, [opener]);

  function close() {
    reader.stopSample();
    onClose();
  }
  useSheetDragDismiss(panelRef, close);
  // 라디오 그룹 키보드: 방향키로 이웃 줄에 포커스를 옮기며 바로 고른다(끝에서 처음으로 돈다). Tab 은 그룹에 한 번만 선다.
  function handleListKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const buttons = Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>('[role="radio"]') ?? []);
    const from = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const to = (Math.max(from, 0) + step + buttons.length) % buttons.length;
    buttons[to]?.focus();
    reader.selectVoice(rows[to].id);
  }
  // 고른 줄이 없으면(기기 음성으로 읽는 중 AI 목록이 보일 때) 첫 줄이 Tab 을 받는다.
  const tabStop = Math.max(
    rows.findIndex((row) => row.id === reader.choice),
    0,
  );
  function handleBackdrop(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === dialogRef.current) close();
  }
  // <dialog> 의 기본 Esc 는 cancel → close 로 이어지지만, showModal 이 없는 환경도 있어 직접 받는다.
  function handleKeyDown(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key !== "Escape") return;
    event.preventDefault();
    close();
  }

  return (
    <dialog
      className="sheet vs"
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={close}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClick={handleBackdrop}
      onKeyDown={handleKeyDown}
    >
      <div className="sheet__panel vs__panel" ref={panelRef}>
        <div className="vs__head">
          <h2 id={titleId}>듣기 설정</h2>
          <button type="button" className="vs__close" onClick={close}>
            닫기
          </button>
        </div>
        <div
          className="vs__list"
          role="radiogroup"
          aria-label="낭독 목소리"
          ref={listRef}
          onKeyDown={handleListKeyDown}
        >
          {rows.map((row, index) => {
            const isChecked = reader.choice === row.id;
            const isSampling = reader.sampling === row.id;
            return (
              // biome-ignore lint/a11y/useSemanticElements: 버튼 모양 선택지에 radio 역할만 준다. input[type=radio] 로 바꾸면 선택지 컴포넌트를 새로 짜야 한다
              <button
                key={row.id}
                type="button"
                className="vs__row"
                role="radio"
                aria-checked={isChecked}
                tabIndex={index === tabStop ? 0 : -1}
                onClick={() => reader.selectVoice(row.id)}
              >
                <span className="vs__bd">
                  <span className="vs__n">{row.label}</span>
                  <span className="vs__d">{row.description}</span>
                </span>
                <span className="vs__st" aria-hidden="true">
                  {isSampling ? <Volume2 size={20} /> : isChecked ? <Check size={20} strokeWidth={2.5} /> : null}
                </span>
              </button>
            );
          })}
        </div>
        {reader.notice && <p className="vs__note">{reader.notice}</p>}
        <SettingRow
          name="듣는 시간"
          hint={<MinutesHint minutesLeft={reader.minutesLeft} />}
          values={LISTEN_MINUTES}
          selected={reader.minutes}
          onSelect={reader.setMinutes}
          text={(minutes) => `${minutes}분`}
        />
        <SettingRow
          name="읽기 속도"
          values={SPEECH_RATES}
          selected={reader.rate}
          onSelect={reader.setRate}
          text={(rate) => rate.toFixed(1)}
          spoken={(rate) => `${rate.toFixed(1)}배`}
        />
      </div>
    </dialog>
  );
}
