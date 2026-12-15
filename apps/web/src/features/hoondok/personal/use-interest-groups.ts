"use client";

// 관심 주제 묶음 펼침 상태. 묶음마다 먼저 보이는 것만 내고 "더 보기"로 나머지를 편다.
// 더 보기 안의 주제를 이미 골랐으면 처음부터 펴 둔다 — 고른 것이 가려지지 않는다.
import { useCallback, useEffect, useRef, useState } from "react";
import { INTEREST_GROUPS, type InterestGroup, type InterestOption, interestOption } from "./options";

export type InterestGroupView = {
  group: InterestGroup;
  options: InterestOption[];
  /** 아직 숨은 선택지 수. 0 이면 "더 보기"를 내지 않는다 */
  hiddenCount: number;
  open: () => void;
  /** 선택지 버튼들을 감싼 요소에 건다 — 편 뒤 새로 나온 첫 선택지로 초점을 옮긴다 */
  listRef: (element: HTMLElement | null) => void;
};

function toOptions(ids: readonly string[]): InterestOption[] {
  return ids.map(interestOption).filter((o): o is InterestOption => o !== null);
}

export function useInterestGroups(selected: readonly string[]): InterestGroupView[] {
  const [opened, setOpened] = useState<readonly string[]>([]);
  const justOpened = useRef<string | null>(null);
  const lists = useRef(new Map<string, HTMLElement>());

  // biome-ignore lint/correctness/useExhaustiveDependencies: 펼침 목록이 바뀐 직후에만 초점을 옮긴다
  useEffect(() => {
    const id = justOpened.current;
    if (!id) return;
    justOpened.current = null;
    const group = INTEREST_GROUPS.find((g) => g.id === id);
    const buttons = lists.current.get(id)?.querySelectorAll<HTMLElement>("button");
    if (group) buttons?.[group.first.length]?.focus();
  }, [opened]);

  const open = useCallback((id: string) => {
    justOpened.current = id;
    setOpened((list) => (list.includes(id) ? list : [...list, id]));
  }, []);

  return INTEREST_GROUPS.map((group) => {
    const isOpen = opened.includes(group.id) || group.more.some((id) => selected.includes(id));
    return {
      group,
      options: toOptions(isOpen ? [...group.first, ...group.more] : group.first),
      hiddenCount: isOpen ? 0 : group.more.length,
      open: () => open(group.id),
      listRef: (element) => {
        if (element) lists.current.set(group.id, element);
        else lists.current.delete(group.id);
      },
    };
  });
}
