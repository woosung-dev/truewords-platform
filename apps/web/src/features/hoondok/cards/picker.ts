import type { WeeklyBookmarkWeek } from "../weekly/api";
import type { CardPublic, CardReceiptItem, MeditationCard } from "./api";

export type PickCard = {
  id: string;
  text: string;
  work_title: string;
  volume: string;
  source_label: string;
  date: string;
} & ({ kind: "week"; original: CardPublic } | { kind: "line"; recordId?: string });

function weeklyCard(card: CardPublic, date: string): PickCard {
  return { ...card, kind: "week", date, original: card };
}
function keptCard(item: MeditationCard): PickCard {
  return {
    kind: "line",
    id: `line-${item.open_date}`,
    date: item.open_date,
    recordId: item.record_id,
    text: item.sentence,
    work_title: item.work_title,
    source_label: item.source_label,
    volume: "",
  };
}

// 주간에 엮인 줄은 첫 밑줄일 수도 있다. 저장된 카드와 같은 문장일 때만 해당 카드에 보냄을 기록한다.
export function weekChoices(week: WeeklyBookmarkWeek, saved: MeditationCard[] = []): PickCard[] {
  const cards = week.card ? [weeklyCard(week.card, week.week_start)] : [];
  for (const line of week.lines) {
    const kept = saved.find(
      (item) => item.open_date === line.open_date && item.sentence === line.text && item.work_title === line.work_title,
    );
    cards.push(
      kept
        ? keptCard(kept)
        : {
            kind: "line",
            id: `line-${line.open_date}`,
            date: line.open_date,
            text: line.text,
            work_title: line.work_title,
            source_label: line.work_title,
            volume: "",
          },
    );
  }
  return cards;
}

export function periodChoices(
  start: string,
  end: string,
  receipts: CardReceiptItem[],
  saved: MeditationCard[],
  weeks: WeeklyBookmarkWeek[] = [],
): PickCard[] {
  const within = (date: string) => date >= start && date <= end;
  // 받은 날짜를 우선하고, 별도 수령 기록이 없는 주간 카드는 주 시작일을 기준으로 보완한다.
  const byId = new Map<string, PickCard>();
  for (const r of receipts) if (within(r.received_on)) byId.set(r.card.id, weeklyCard(r.card, r.received_on));
  for (const week of weeks) {
    if (week.card && within(week.week_start) && !byId.has(week.card.id))
      byId.set(week.card.id, weeklyCard(week.card, week.week_start));
  }
  // 날짜마다 한 줄만 사용한다. 주간 기록이 없는 날은 기존에 저장한 카드도 유지한다.
  const lines = new Map<string, PickCard>();
  for (const item of saved) if (within(item.open_date)) lines.set(item.open_date, keptCard(item));
  for (const week of weeks) {
    for (const choice of weekChoices(week, saved)) {
      if (choice.kind === "line" && within(choice.date)) lines.set(choice.date, choice);
    }
  }
  return [...byId.values(), ...lines.values()].sort((a, b) => b.date.localeCompare(a.date));
}
