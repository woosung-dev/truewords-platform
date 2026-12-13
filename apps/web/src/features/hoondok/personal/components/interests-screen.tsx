"use client";

// /garden/interests — 관심사와 마음 바꾸기 (DESIGN-PLAN §6-7). 질문 흐름과 같은 답을 칩 두 묶음으로 고친다.
// 답은 계정에 저장한다(API-HD-093, 전체 교체). 비로그인은 고르기 대신 로그인 안내를 보이고 로그인 뒤 이 화면으로 돌아온다.
import { Check, Info, Lock, RotateCcw, Trash2 } from "lucide-react";
import { useId, useState } from "react";
import { INTEREST_OPTIONS, MAX_MOODS, MOOD_OPTIONS, toggleMood } from "../options";
import { EMPTY_ANSWERS, type PersonalAnswers } from "../storage";
import { usePersonalAnswers } from "../use-personal";
import { INTERESTS_PATH } from "./home-bookmark";
import { InlineConfirm } from "./inline-confirm";
import { PersonalLoginPrompt } from "./login-prompt";

function sameDraft(a: PersonalAnswers, b: PersonalAnswers): boolean {
  const sameSet = (x: string[], y: string[]) => x.length === y.length && x.every((v) => y.includes(v));
  return sameSet(a.interests, b.interests) && sameSet(a.moods, b.moods);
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

function Waiting() {
  return (
    <section className="col ps-form" role="status" aria-busy="true" aria-label="관심사와 마음을 불러오는 중">
      <span className="skeleton" style={{ width: "60%", height: 18 }} />
      <span className="skeleton" style={{ width: "100%", height: 120, marginTop: 16 }} />
      <span className="skeleton" style={{ width: "100%", height: 96, marginTop: 16 }} />
    </section>
  );
}

export function InterestsScreen() {
  const { answers, isLoggedIn, isLoading, isError, retry, save, isSaving } = usePersonalAnswers();
  // 고치기 전에는 저장값을 그대로 보이고, 하나라도 누르면 그때부터 화면 안의 초안을 쓴다
  const [edited, setEdited] = useState<PersonalAnswers | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  if (isLoading) return <Waiting />;
  if (!isLoggedIn)
    return (
      <section className="col ps-form">
        <PersonalLoginPrompt returnTo={INTERESTS_PATH} />
      </section>
    );
  if (isError)
    return (
      <section className="col ps-form">
        <div className="onb-state" role="alert">
          <p className="onb-state__t">고른 답을 불러오지 못했어요</p>
          <p className="onb-state__b">인터넷 연결을 확인하고 다시 불러와 주세요.</p>
          <button type="button" className="btn btn-line btn--pc-auto" onClick={retry}>
            <RotateCcw size={20} aria-hidden="true" />
            다시 불러오기
          </button>
        </div>
      </section>
    );

  const saved = answers;
  const draft = edited ?? saved;
  const isChanged = !sameDraft(draft, saved);
  const isMoodFull = draft.moods.length >= MAX_MOODS;

  function update(next: Partial<PersonalAnswers>) {
    setEdited({ ...draft, ...next });
    setStatus(null);
  }

  async function handleSave() {
    try {
      await save(draft);
      setEdited(null);
      setStatus("저장했어요. 홈 책갈피가 고른 답에 맞춰 바뀌어요");
    } catch {
      setStatus("저장하지 못했어요. 연결을 확인하고 다시 눌러 주세요");
    }
  }

  async function handleClear() {
    try {
      await save(EMPTY_ANSWERS);
      setEdited(null);
      setStatus("고른 답을 계정에서 지웠어요");
    } catch {
      setStatus("지우지 못했어요. 연결을 확인하고 다시 눌러 주세요");
    }
  }

  const hasAny = saved.interests.length > 0 || saved.moods.length > 0;
  const barText = status ?? (isChanged ? "바뀐 내용이 있어요" : "바뀐 내용이 없어요");

  return (
    <section className="col ps-form">
      <p className="onb-why ps-lede">
        <Info size={20} aria-hidden="true" />
        <span>고른 답에 맞춰 홈 책갈피에 꽂아 두는 장이 바뀌어요.</span>
      </p>

      <Group title="관심 주제" meta={`${draft.interests.length}개 골랐어요`}>
        <div className="chips">
          {INTEREST_OPTIONS.map((o) => {
            const isOn = draft.interests.includes(o.id);
            return (
              <Chip
                key={o.id}
                label={o.label}
                isOn={isOn}
                onToggle={() =>
                  update({ interests: isOn ? draft.interests.filter((v) => v !== o.id) : [...draft.interests, o.id] })
                }
              />
            );
          })}
        </div>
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

      <p className="onb-why onb-why--store">
        <Lock size={20} aria-hidden="true" />
        <span>고른 답은 계정에 저장돼요</span>
      </p>

      {hasAny && (
        <div className="ps-clear">
          <InlineConfirm
            openLabel="모두 지우기"
            openIcon={<Trash2 size={20} aria-hidden="true" />}
            openClassName="btn btn-line"
            label="고른 답 모두 지우기 확인"
            message="관심 주제와 요즘 마음이 계정에서 지워져요. 홈에는 오늘 편성된 장이 꽂혀요."
            confirmLabel="지우기"
            onConfirm={() => void handleClear()}
          />
        </div>
      )}

      <div className="ps-bar">
        <p className="ps-bar__t" role="status" aria-live="polite">
          {barText}
        </p>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!isChanged || isSaving}
          onClick={() => void handleSave()}
        >
          저장
        </button>
      </div>
    </section>
  );
}
