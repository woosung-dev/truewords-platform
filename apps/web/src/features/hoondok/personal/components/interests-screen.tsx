"use client";

// /garden/interests — 관심사와 마음 바꾸기 (DESIGN-PLAN §6-7). 질문 흐름과 같은 답을 칩 세 묶음으로 고친다.
// 관심 주제는 묶음마다 몇 개만 먼저 보이고 "더 보기"로 나머지를 편다.
// 로그인하면 계정에 저장하고(API-HD-127) 모두 지우면 계정에서도 지운다(API-HD-128). 비로그인은 이 기기에 두고 로그인하면 계정으로 옮긴다.
import { Check, Info, Lock, Trash2 } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { useLeaveGuard } from "@/components/hoondok";
import { useCurrentUser } from "@/features/identity/use-current-user";
import {
  MAX_MOODS,
  MOOD_OPTIONS,
  type PlainOption,
  READING_LENGTH_OPTIONS,
  READING_TIME_OPTIONS,
  toggleMood,
} from "../options";
import { useInterestGroups } from "../use-interest-groups";
import { usePersonalAnswers } from "../use-personal";
import { InlineConfirm } from "./inline-confirm";
import { MoreButton } from "./more-button";

type Draft = { interests: string[]; moods: string[]; readingTime: string | null; readingLength: string | null };

function sameDraft(a: Draft, b: Draft): boolean {
  const sameSet = (x: string[], y: string[]) => x.length === y.length && x.every((v) => y.includes(v));
  return (
    sameSet(a.interests, b.interests) &&
    sameSet(a.moods, b.moods) &&
    a.readingTime === b.readingTime &&
    a.readingLength === b.readingLength
  );
}

function Chip({
  label,
  isOn,
  isDisabled,
  onToggle,
}: {
  label: string;
  isOn: boolean;
  isDisabled?: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className="chip-btn ps-chip"
      aria-pressed={isOn}
      aria-disabled={isDisabled || undefined}
      onClick={() => {
        if (!isDisabled) onToggle();
      }}
    >
      {isOn && <Check size={18} aria-hidden="true" />}
      {label}
    </button>
  );
}

function Group({ title, meta, children }: { title: string; meta?: string; children: React.ReactNode }) {
  const id = useId();
  return (
    <section className="ps-group" aria-labelledby={id}>
      <div className="sect__head">
        <h2 className="sect__title" id={id}>
          {title}
        </h2>
        {meta && <span className="sect__meta">{meta}</span>}
      </div>
      {children}
    </section>
  );
}

function SingleChips({
  label,
  options,
  value,
  format,
  onChange,
}: {
  label: string;
  options: readonly PlainOption[];
  value: string | null;
  format: (o: PlainOption) => string;
  onChange: (next: string | null) => void;
}) {
  return (
    <fieldset className="ps-sub">
      <legend className="ps-sub__t">{label}</legend>
      <div className="chips">
        {options.map((o) => (
          <Chip
            key={o.id}
            label={format(o)}
            isOn={value === o.id}
            onToggle={() => onChange(value === o.id ? null : o.id)}
          />
        ))}
      </div>
    </fieldset>
  );
}

export function InterestsScreen() {
  const { answers, save, clear } = usePersonalAnswers();
  const saved = useMemo<Draft>(
    () => ({
      interests: answers.interests,
      moods: answers.moods,
      readingTime: answers.readingTime,
      readingLength: answers.readingLength,
    }),
    [answers],
  );
  // 고치기 전에는 저장값을 그대로 보이고, 하나라도 누르면 그때부터 화면 안의 초안을 쓴다
  const [edited, setEdited] = useState<Draft | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const { user } = useCurrentUser();
  const draft = edited ?? saved;
  const isChanged = !sameDraft(draft, saved);
  const guard = useLeaveGuard({
    isDirty: isChanged,
    title: "저장하지 않고 나갈까요?",
    body: "바꾼 답이 저장되지 않아요.",
    confirmLabel: "저장하지 않고 나가기",
    cancelLabel: "계속 고르기",
  });
  const isMoodFull = draft.moods.length >= MAX_MOODS;
  const interestGroups = useInterestGroups(draft.interests);

  function update(next: Partial<Draft>) {
    setEdited({ ...draft, ...next });
    setStatus(null);
  }

  function handleSave() {
    save(draft);
    setEdited(null);
    setStatus("저장했어요. 내일 말씀 카드부터 고른 답을 담아 드려요");
  }

  function handleClear() {
    clear();
    setEdited(null);
    setStatus(user ? "고른 답을 계정에서 지웠어요" : "고른 답을 이 기기에서 지웠어요");
  }

  const hasAny =
    saved.interests.length > 0 || saved.moods.length > 0 || Boolean(saved.readingTime) || Boolean(saved.readingLength);
  const barText = status ?? (isChanged ? "바뀐 내용이 있어요" : "바뀐 내용이 없어요");

  return (
    <section className="col ps-form">
      <p className="onb-why ps-lede">
        <Info size={20} aria-hidden="true" />
        <span>고른 답은 내일 말씀 카드부터 담아 드려요. 오늘 말씀 카드는 그대로예요.</span>
      </p>

      <Group title="관심 주제" meta={`${draft.interests.length}개 골랐어요`}>
        {interestGroups.map(({ group, options, hiddenCount, open, listRef }) => (
          <fieldset key={group.id} className="ps-sub">
            <legend className="ps-sub__t">{group.title}</legend>
            <div className="chips" ref={listRef}>
              {options.map((o) => {
                const isOn = draft.interests.includes(o.id);
                return (
                  <Chip
                    key={o.id}
                    label={o.label}
                    isOn={isOn}
                    onToggle={() =>
                      update({
                        interests: isOn ? draft.interests.filter((v) => v !== o.id) : [...draft.interests, o.id],
                      })
                    }
                  />
                );
              })}
              {hiddenCount > 0 && <MoreButton context={group.title} onClick={open} />}
            </div>
          </fieldset>
        ))}
      </Group>

      <Group title="요즘 마음" meta="두 개까지">
        <div className="chips">
          {MOOD_OPTIONS.map((o) => {
            const isOn = draft.moods.includes(o.id);
            return (
              <Chip
                key={o.id}
                label={o.label}
                isOn={isOn}
                isDisabled={!isOn && isMoodFull}
                onToggle={() => update({ moods: toggleMood(draft.moods, o.id) })}
              />
            );
          })}
        </div>
        {isMoodFull && <p className="ps-hint">두 개까지 고를 수 있어요. 하나를 풀면 다른 것을 고를 수 있어요.</p>}
      </Group>

      <Group title="읽는 때와 길이" meta="고르지 않아도 돼요">
        <SingleChips
          label="읽는 때"
          options={READING_TIME_OPTIONS}
          value={draft.readingTime}
          format={(o) => o.label}
          onChange={(readingTime) => update({ readingTime })}
        />
        <SingleChips
          label="한 번에 읽는 길이"
          options={READING_LENGTH_OPTIONS}
          value={draft.readingLength}
          format={(o) => `${o.label} ${o.description}`}
          onChange={(readingLength) => update({ readingLength })}
        />
      </Group>

      <p className="onb-why onb-why--store">
        <Lock size={20} aria-hidden="true" />
        <span>{user ? "고른 답은 내 계정에 남아요" : "고른 답은 로그인하면 계정에 남아요"}</span>
      </p>

      {hasAny && (
        <div className="ps-clear">
          <InlineConfirm
            openLabel="모두 지우기"
            openIcon={<Trash2 size={20} aria-hidden="true" />}
            openClassName="btn btn-line"
            label="고른 답 모두 지우기 확인"
            message={`관심 주제, 요즘 마음, 읽는 때가 ${user ? "계정" : "이 기기"}에서 지워져요. 홈에는 오늘 편성된 장이 꽂혀요.`}
            confirmLabel="지우기"
            onConfirm={handleClear}
          />
        </div>
      )}

      <div className="ps-bar">
        <p className="ps-bar__t" role="status" aria-live="polite">
          {barText}
        </p>
        <button type="button" className="btn btn-primary" disabled={!isChanged} onClick={handleSave}>
          저장
        </button>
      </div>
      {guard.confirm}
    </section>
  );
}
