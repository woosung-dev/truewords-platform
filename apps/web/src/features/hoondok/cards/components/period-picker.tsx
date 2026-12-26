"use client";

import { PaperPlaneTiltIcon } from "@phosphor-icons/react/dist/ssr/PaperPlaneTilt";
import { useQuery } from "@tanstack/react-query";
import { GalleryHorizontal, List } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { addDaysIso, weekStartOf } from "../../today";
import { type WeeklyBookmarkWeek, weeklyAPI } from "../../weekly/api";
import { lineShortLabel } from "../../weekly/format";
import type { CardPublic } from "../api";
import { copyGreeting, GREETING_TOAST, SUNDAY_GREETING, THANKS_GREETING } from "../greeting-share";
import { defaultBackground, photoSrc } from "../look";
import { type PickCard, periodChoices, weekChoices } from "../picker";
import { useMyCards } from "../use-cards";
import { useMeditationCards } from "../use-meditation-cards";
import { FanDialog } from "./fan-dialog";
import { LineShare } from "./line-share";

type Period = { week: WeeklyBookmarkWeek } | { start: string; end: string };
type Props = { period: Period; userId: string; send: (card: CardPublic, greeting: string) => void };

export function PeriodPicker({ period, userId, send }: Props) {
  const [open, setOpen] = useState(false);
  const [line, setLine] = useState<Extract<PickCard, { kind: "line" }> | null>(null);
  const [notice, setNotice] = useState("");
  const copied = useRef(Promise.resolve(false));
  const week = "week" in period;
  const source = usePeriodChoices(period, userId, open);
  const greeting = week ? SUNDAY_GREETING : THANKS_GREETING;
  function choose(card: PickCard) {
    setOpen(false);
    if (card.kind === "week") send(card.original, greeting);
    else {
      copied.current = copyGreeting(greeting);
      setLine(card);
    }
  }
  return (
    <div>
      <button
        className={week ? "btn btn-ghost pick-more" : "btn btn-line jt-thanks__send"}
        type="button"
        aria-haspopup="dialog"
        onClick={() => {
          setNotice("");
          setOpen(true);
        }}
      >
        {week ? (
          `보낼 말씀 고르기 · ${source.cards.length}장 ›`
        ) : (
          <>
            <PaperPlaneTiltIcon size={18} aria-hidden="true" />
            감사 인사 보내기
          </>
        )}
      </button>
      {open && <Selection period={period} source={source} choose={choose} close={() => setOpen(false)} />}
      {line && (
        <LineShare
          card={line}
          onClose={() => setLine(null)}
          // 글 복사로 인사가 덮이면 이어서 보내도 인사 토스트를 띄우지 않는다
          onCopied={() => {
            copied.current = Promise.resolve(false);
          }}
          onShared={() => {
            setLine(null);
            void copied.current.then((ok) => setNotice(ok ? GREETING_TOAST : "사진 카드를 공유했어요"));
          }}
        />
      )}
      {notice && <p role="status">{notice}</p>}
    </div>
  );
}

type Actions = { close: () => void; choose: (card: PickCard) => void };
function description(card: PickCard) {
  return [lineShortLabel(card.date), card.kind === "week" ? "주간 말씀" : "훈독에서 새긴 줄", card.source_label].join(
    " · ",
  );
}

async function periodWeeks(start: string, end: string) {
  const { this_week, last_week } = await weeklyAPI.get();
  const weeks = [this_week, last_week];
  let cursor = last_week.week_start < end ? last_week.week_start : addDaysIso(end, 1);
  while (cursor > weekStartOf(start)) {
    const page = await weeklyAPI.list(cursor);
    weeks.push(...page.items);
    if (!page.next_before || page.next_before >= cursor) break;
    cursor = page.next_before;
  }
  return weeks;
}

export function usePeriodChoices(period: Period, userId: string, open: boolean) {
  const weekly = "week" in period;
  const receipts = useMyCards("received", weekly || !open ? null : userId);
  const kept = useMeditationCards(open ? userId : null);
  const history = useQuery({
    queryKey: ["hoondok", "period-weeks", userId, weekly ? null : period.start, weekly ? null : period.end],
    enabled: !weekly && open,
    queryFn: () => (weekly ? [] : periodWeeks(period.start, period.end)),
    retry: 1,
  });
  const cards = weekly
    ? weekChoices(period.week, kept.data?.items)
    : periodChoices(period.start, period.end, receipts.data?.items ?? [], kept.data?.items ?? [], history.data);
  return {
    cards,
    pending: !weekly && (receipts.isPending || kept.isPending || history.isPending),
    error: !weekly && (receipts.isError || kept.isError || history.isError),
    retry: () => {
      void receipts.refetch();
      void kept.refetch();
      void history.refetch();
    },
  };
}

function Selection({
  period,
  source,
  choose,
  close,
}: { period: Period; source: ReturnType<typeof usePeriodChoices> } & Actions) {
  const isWeek = "week" in period;
  const { cards, pending, error, retry } = source;
  const [filter, setFilter] = useState<"all" | "week" | "line">("all");
  const [list, setList] = useState<boolean | null>(null);
  const title = isWeek ? "지난주 말씀 고르기" : "정성 동안 마음에 새긴 말씀";
  const selected = cards.filter((c) => filter === "all" || filter === c.kind);
  const isList = list ?? cards.length > 30;
  const ViewIcon = isList ? GalleryHorizontal : List;
  const view = (
    <button className="pick-view" type="button" onClick={() => setList(!isList)}>
      <ViewIcon size={18} aria-hidden="true" />
      {isList ? "카드 보기" : "목록 보기"}
    </button>
  );
  const controls = (
    <fieldset className="pick-tabs" aria-label="말씀 종류">
      {(["all", "week", "line"] as const).map((id, i) => {
        const count = cards.filter((c) => id === "all" || c.kind === id).length;
        return (
          <button key={id} type="button" disabled={!count} aria-pressed={filter === id} onClick={() => setFilter(id)}>
            {["전체", "주간 말씀", "훈독"][i]} {count}
          </button>
        );
      })}
    </fieldset>
  );
  const shareLabel = isWeek ? "이 말씀 보내기" : "이 말씀으로 감사 인사 보내기";
  if (!pending && !error && selected.length && !isList)
    return (
      <FanDialog
        key={filter}
        title={title}
        controls={controls}
        view={view}
        items={selected.map((card) => ({ card }))}
        onShare={choose}
        onClose={close}
        shareLabel={shareLabel}
        description={description}
      />
    );
  return (
    <PickList key={filter} title={title} view={!pending && !error && cards.length ? view : null} close={close}>
      {pending ? (
        <p role="status">말씀을 모으고 있어요</p>
      ) : error ? (
        <>
          <p role="alert">말씀을 불러오지 못했어요</p>
          <button className="bks-fan__close" type="button" onClick={retry}>
            다시 시도
          </button>
        </>
      ) : (
        <>
          {controls}
          {selected.length ? (
            <ListRows items={selected} choose={choose} label={shareLabel} />
          ) : (
            <p>이 기간에 남긴 말씀이 없어요.</p>
          )}
        </>
      )}
    </PickList>
  );
}

function PickList({
  title,
  view,
  close,
  children,
}: {
  title: string;
  view: React.ReactNode;
  close: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} className="bks-fan" aria-label={title} onClose={close}>
      <div className="pick-list">
        <div className="pick-heading">
          <h2>{title}</h2>
          {view}
        </div>
        {children}
        <button type="button" className="bks-fan__close" onClick={close}>
          닫기
        </button>
      </div>
    </dialog>
  );
}

function ListRows({ items, choose, label }: { items: PickCard[]; choose: Actions["choose"]; label: string }) {
  const [id, setId] = useState(items[0].id);
  const [limit, setLimit] = useState(30);
  const weeks = [...new Set(items.map((item) => weekStartOf(item.date)))];
  const current = items.find((card) => card.id === id) ?? items[0];
  return (
    <>
      {items.length > 30 && (
        <div className="pick-tabs pick-weeks">
          {weeks.map((week) => (
            <button
              type="button"
              key={week}
              aria-pressed={weekStartOf(current.date) === week}
              onClick={() => {
                const index = items.findIndex((c) => weekStartOf(c.date) === week);
                setLimit(Math.max(limit, index + 30));
                setId(items[index].id);
                requestAnimationFrame(() =>
                  document.querySelector(".pick-rows [aria-pressed=true]")?.scrollIntoView({ block: "nearest" }),
                );
              }}
            >
              {lineShortLabel(week)} 주
            </button>
          ))}
        </div>
      )}
      <div className="pick-rows">
        {items.slice(0, limit).map((card) => (
          <button key={card.id} type="button" aria-pressed={current.id === card.id} onClick={() => setId(card.id)}>
            <i aria-hidden="true" style={{ backgroundImage: `url(${photoSrc(defaultBackground(card.id))})` }} />
            <span>
              <small>{description(card)}</small>
              {card.text}
            </span>
          </button>
        ))}
        {items.length > limit && (
          <button type="button" onClick={() => setLimit(limit + 30)}>
            더 보기 · {limit} / {items.length}
          </button>
        )}
      </div>
      <button type="button" className="pc-cta pc-cta--gold" onClick={() => choose(current)}>
        {label}
      </button>
    </>
  );
}
