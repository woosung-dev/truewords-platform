"use client";

// 설정 "요즘 마음" 한 줄 (DEC-PWA-035 D11). 요즘 마음은 먼저 묻지 않고 여기서만 고른다.
// 고른 답은 로그인이면 계정(API-HD-126~128), 아니면 이 기기에 둔다 — 관심 주제·읽는 때는 그대로 두고 마음만 바꾼다.
// 이번 주 말씀 카드는 한 주 동안 그대로이고, 마음은 다음 책갈피를 고를 때 정성 주제·지난주 엮은 줄 다음으로 쓰인다.
import { Check, Heart } from "lucide-react";
import { useId, useState, useSyncExternalStore } from "react";
import { HoondokButton } from "@/components/hoondok";
import { useCurrentUser } from "@/features/identity/use-current-user";
import { useIsClient } from "@/lib/use-is-client";
import { readPersonalLoadedUser } from "../account-personal";
import { MAX_MOODS, MOOD_OPTIONS, moodLabel, toggleMood } from "../options";
import { subscribePersonal } from "../storage";
import { usePersonalAnswers } from "../use-personal";

function moodsSummary(moods: readonly string[]): string {
  const names = moods.map(moodLabel).filter((name): name is string => Boolean(name));
  return names.length > 0 ? names.join(" · ") : "아직 고르지 않았어요";
}

export function MoodSettingsCard() {
  const isClient = useIsClient();
  const { user } = useCurrentUser();
  const { answers, save } = usePersonalAnswers();
  // 저장은 답 전체를 바꾼다 — 로그인이면 이번 세션에 계정 답을 받은 뒤에만 고르게 한다(빈 답 위에 마음만 저장하면 관심 주제가 지워진다)
  const loadedUser = useSyncExternalStore(subscribePersonal, readPersonalLoadedUser, () => null);
  const isSettled = !user || loadedUser === user.id;
  const [draft, setDraft] = useState<string[] | null>(null);
  const [saved, setSaved] = useState(false);
  const groupId = useId();
  const isEditing = draft !== null;
  const moods = draft ?? answers.moods;
  const isFull = moods.length >= MAX_MOODS;

  function handleSave() {
    save({ ...answers, moods });
    setDraft(null);
    setSaved(true);
  }

  return (
    <>
      <div className="ra-row">
        <span className="ra-chip" aria-hidden="true">
          <Heart size={20} />
        </span>
        <span className="ra-row__bd">
          <b className="ra-row__t">요즘 마음</b>
          {/* 브라우저 저장소를 읽기 전(서버·hydration 첫 렌더)에는 "아직 고르지 않았어요"가 깜빡이지 않게 비운다 */}
          <span className="ra-row__d">{isClient ? moodsSummary(answers.moods) : ""}</span>
        </span>
        {!isEditing && (
          <HoondokButton
            variant="ghost"
            isSmall
            disabled={!isSettled}
            onClick={() => {
              setSaved(false);
              setDraft(answers.moods);
            }}
            aria-label={answers.moods.length > 0 ? "요즘 마음 바꾸기" : "요즘 마음 고르기"}
          >
            {answers.moods.length > 0 ? "바꾸기" : "고르기"}
          </HoondokButton>
        )}
      </div>
      {isEditing && (
        <div className="ra-sub">
          <p className="ra-sub__lab" id={groupId}>
            두 개까지 골라요. 다음 책갈피를 고를 때 담아 드려요.
          </p>
          {/* biome-ignore lint/a11y/useSemanticElements: fieldset 은 기본 테두리·여백이 생겨 배치가 바뀌므로 div 에 묶음 역할과 이름만 준다 */}
          <div className="chips" role="group" aria-labelledby={groupId}>
            {MOOD_OPTIONS.map((o) => {
              const isOn = moods.includes(o.id);
              const isDisabled = !isOn && isFull;
              return (
                <button
                  key={o.id}
                  type="button"
                  className="chip-btn ps-chip"
                  aria-pressed={isOn}
                  aria-disabled={isDisabled || undefined}
                  onClick={() => {
                    if (!isDisabled) setDraft(toggleMood(moods, o.id));
                  }}
                >
                  {isOn && <Check size={18} aria-hidden="true" />}
                  {o.label}
                </button>
              );
            })}
          </div>
          {isFull && <p className="ps-hint">두 개까지 고를 수 있어요. 하나를 풀면 다른 것을 고를 수 있어요.</p>}
          <p className="field__help">
            {user ? "고른 마음은 내 계정에 남아요." : "고른 마음은 로그인하면 계정에 남아요."}
          </p>
          <div className="js-cta">
            <HoondokButton onClick={handleSave}>저장</HoondokButton>
            <HoondokButton variant="ghost" onClick={() => setDraft(null)}>
              닫기
            </HoondokButton>
          </div>
        </div>
      )}
      {saved && (
        <div className="ra-sub">
          <p className="hint" role="status">
            <span>요즘 마음을 저장했어요</span>
          </p>
        </div>
      )}
    </>
  );
}
