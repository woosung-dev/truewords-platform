import { fireEvent, waitFor } from "@testing-library/react";

// NativeSelect(자체 드롭다운)에서 값을 고른다: 트리거를 눌러 목록을 열고 value 가 같은 항목을 누른다.
// 항목을 비동기로 불러오는 화면이 있어 항목이 나타날 때까지 기다린다.
export async function pickOption(trigger: HTMLElement, value: string) {
  if (trigger.getAttribute("aria-expanded") !== "true") fireEvent.click(trigger);
  const option = await waitFor(() => {
    const listId = trigger.getAttribute("aria-controls");
    const list = listId ? document.getElementById(listId) : null;
    const found = Array.from(list?.querySelectorAll<HTMLElement>('[role="option"]') ?? []).find(
      (el) => el.dataset.value === value,
    );
    if (!found) throw new Error(`항목 ${value} 이(가) 목록에 없습니다`);
    return found;
  });
  fireEvent.click(option);
}
