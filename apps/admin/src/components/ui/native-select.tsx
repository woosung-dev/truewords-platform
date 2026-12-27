"use client";

import { Popover } from "@base-ui/react/popover";
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import * as React from "react";

import { cn } from "@/lib/utils";

// 브라우저 기본 <select> 대신 페이지 DOM 안에 목록을 직접 그리는 드롭다운.
// 일부 Chromium 계열 브라우저(Aside 등)에서는 기본 select 의 OS 목록 창이 뜨지 않아 고를 수 없었다.
// 호출부를 바꾸지 않도록 <select> 와 같은 props(value·onChange·disabled·id·aria-label)와
// children(<option>·<optgroup>)을 그대로 받아 항목 목록으로 바꿔 그린다.
// 접근성: 트리거는 role="combobox"(aria-expanded·aria-controls), 목록은 role="listbox", 항목은 role="option".

type Item = { value: string; label: string; disabled: boolean; group?: string };

// 항목이 이보다 많으면 목록 위에 검색 입력을 둔다.
const SEARCH_THRESHOLD = 20;

// 노드 안의 글자만 이어 붙인다(<option> 안에 {a} · {b} 처럼 여러 조각이 와도 하나의 이름으로).
function textOf(node: React.ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) return textOf(node.props.children);
  return "";
}

// children(<option>·<optgroup>·Fragment·배열)을 평평한 항목 목록으로 바꾼다.
function collectItems(children: React.ReactNode, group?: string, groupDisabled = false): Item[] {
  const items: Item[] = [];
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) return;
    const props = child.props as {
      value?: string | number;
      disabled?: boolean;
      label?: string;
      children?: React.ReactNode;
    };
    if (child.type === "option") {
      const label = textOf(props.children);
      items.push({
        value: props.value === undefined ? label : String(props.value),
        label,
        disabled: Boolean(props.disabled) || groupDisabled,
        group,
      });
    } else if (child.type === "optgroup") {
      items.push(...collectItems(props.children, props.label, Boolean(props.disabled)));
    } else if (child.type === React.Fragment) {
      items.push(...collectItems(props.children, group, groupDisabled));
    }
  });
  return items;
}

type NativeSelectProps = Omit<React.ComponentProps<"select">, "value" | "defaultValue"> & {
  value?: string | number | readonly string[];
  defaultValue?: string | number | readonly string[];
};

function NativeSelect({
  className,
  children,
  value,
  defaultValue,
  onChange,
  disabled,
  id,
  name,
  required,
  title,
  style,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledby,
  "aria-describedby": ariaDescribedby,
  "aria-invalid": ariaInvalid,
  onBlur,
  onFocus,
}: NativeSelectProps) {
  const items = React.useMemo(() => collectItems(children), [children]);
  const [inner, setInner] = React.useState(defaultValue === undefined ? "" : String(defaultValue));
  const current = value === undefined ? inner : String(value);
  const selectedIndex = items.findIndex((item) => item.value === current);
  // 기본 select 처럼 값이 목록에 없으면 첫 항목 이름을 보여 준다.
  const shown = items[selectedIndex] ?? items[0];

  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [active, setActive] = React.useState(-1);
  // 목록·검색 입력의 접근 이름. aria-label 이 없으면 연결된 <label> 글자를 쓴다.
  const [listName, setListName] = React.useState(ariaLabel);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const searchRef = React.useRef<HTMLInputElement>(null);
  const listRef = React.useRef<HTMLDivElement>(null);
  const typeahead = React.useRef({ text: "", at: 0 });
  const baseId = React.useId();
  const listId = `${baseId}-list`;
  const searchable = items.length > SEARCH_THRESHOLD;

  const visible = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return items
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => !q || item.label.toLowerCase().includes(q) || item.group?.toLowerCase().includes(q));
  }, [items, query]);

  const firstEnabled = (from: number, step: 1 | -1) => {
    for (let i = from; i >= 0 && i < visible.length; i += step) if (!visible[i].item.disabled) return i;
    return -1;
  };

  function openList() {
    if (disabled) return;
    setQuery("");
    setListName(ariaLabel ?? triggerRef.current?.labels?.[0]?.textContent?.trim() ?? undefined);
    setOpen(true);
    const at = items.findIndex((item) => item.value === current);
    setActive(at >= 0 ? at : -1);
  }

  function closeList() {
    setOpen(false);
    setQuery("");
  }

  function choose(item: Item) {
    if (item.disabled) return;
    closeList();
    triggerRef.current?.focus();
    if (item.value === current) return;
    if (value === undefined) setInner(item.value);
    // 기존 호출부의 onChange={(e) => set(e.target.value)} 가 그대로 동작하도록 select 이벤트 모양을 흉내 낸다.
    const target = { value: item.value, name: name ?? "", id: id ?? "" } as HTMLSelectElement;
    onChange?.({ target, currentTarget: target } as React.ChangeEvent<HTMLSelectElement>);
  }

  // 활성 항목이 바뀌면 목록 안에서 보이도록 스크롤한다.
  React.useEffect(() => {
    if (!open || active < 0) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`);
    el?.scrollIntoView?.({ block: "nearest" });
  }, [open, active]);

  function move(step: 1 | -1, edge = false) {
    const pos = visible.findIndex((v) => v.index === active);
    const start = edge
      ? step === 1
        ? 0
        : visible.length - 1
      : pos < 0
        ? step === 1
          ? 0
          : visible.length - 1
        : pos + step;
    const i = firstEnabled(start, step);
    if (i >= 0) setActive(visible[i].index);
  }

  // 검색어가 바뀌면 보이는 첫 항목을 활성으로 맞춘다.
  function search(text: string) {
    setQuery(text);
    const q = text.trim().toLowerCase();
    const found = items.findIndex(
      (item) => !item.disabled && (!q || item.label.toLowerCase().includes(q) || item.group?.toLowerCase().includes(q)),
    );
    setActive(found);
  }

  // 글자를 치면 그 글자로 시작하는 항목으로 이동한다(검색 입력이 없을 때).
  function jumpByText(ch: string) {
    const now = Date.now();
    const t = typeahead.current;
    t.text = now - t.at > 700 ? ch : t.text + ch;
    t.at = now;
    const q = t.text.toLowerCase();
    const found = items.findIndex((item) => !item.disabled && item.label.toLowerCase().startsWith(q));
    if (found < 0) return;
    if (open) setActive(found);
    else choose(items[found]);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (disabled) return;
    const fromSearch = e.target === searchRef.current;
    // 한글 조합 중 Enter·방향키는 IME 몫이다
    if (
      fromSearch &&
      (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) &&
      ["Enter", "ArrowDown", "ArrowUp"].includes(e.key)
    )
      return;
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
        e.preventDefault();
        openList();
      } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        jumpByText(e.key);
      }
      return;
    }
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        move(1);
        return;
      case "ArrowUp":
        e.preventDefault();
        move(-1);
        return;
      case "Home":
      case "End":
        if (fromSearch) return;
        e.preventDefault();
        move(e.key === "Home" ? 1 : -1, true);
        return;
      case "Enter":
        e.preventDefault();
        if (active >= 0 && visible.some((v) => v.index === active)) choose(items[active]);
        return;
      case " ":
        if (fromSearch) return;
        e.preventDefault();
        if (active >= 0) choose(items[active]);
        return;
      case "Escape":
        e.preventDefault();
        e.stopPropagation();
        closeList();
        triggerRef.current?.focus();
        return;
      case "Tab":
        closeList();
        return;
      default:
        if (!fromSearch && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) jumpByText(e.key);
    }
  }

  const activeId = open && active >= 0 ? `${baseId}-opt-${active}` : undefined;

  return (
    <div data-slot="native-select-wrapper" className="relative w-full">
      <Popover.Root
        open={open}
        onOpenChange={(next, details) => {
          if (next) return;
          // 트리거를 다시 누른 경우는 트리거의 onClick 이 닫기를 맡는다.
          const target = (details as { event?: Event } | undefined)?.event?.target;
          if (target instanceof Node && triggerRef.current?.contains(target)) return;
          closeList();
        }}
      >
        <button
          ref={triggerRef}
          type="button"
          role="combobox"
          id={id}
          name={name}
          title={title}
          style={style}
          disabled={disabled}
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledby}
          aria-describedby={ariaDescribedby}
          aria-invalid={ariaInvalid}
          aria-required={required || undefined}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-activedescendant={searchable ? undefined : activeId}
          data-slot="native-select"
          data-value={current}
          className={cn(
            "flex h-8 max-md:min-h-11 w-full min-w-0 items-center rounded-md border border-input bg-transparent py-1 pr-8 pl-2.5 text-left text-base transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
            className,
          )}
          onClick={() => (open ? closeList() : openList())}
          onKeyDown={onKeyDown}
          onBlur={onBlur as unknown as React.FocusEventHandler<HTMLButtonElement>}
          onFocus={onFocus as unknown as React.FocusEventHandler<HTMLButtonElement>}
        >
          <span className="truncate">{shown?.label ?? ""}</span>
        </button>
        <ChevronDownIcon
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted-foreground"
        />
        {name && <input type="hidden" name={name} value={current} />}
        <Popover.Portal>
          {/* 다이얼로그·시트(z-50) 위에 뜨도록 z-index 를 더 높게 둔다. */}
          <Popover.Positioner
            anchor={triggerRef}
            side="bottom"
            align="start"
            sideOffset={4}
            className="z-[60] outline-none"
          >
            <Popover.Popup
              initialFocus={searchable ? searchRef : false}
              finalFocus={triggerRef}
              data-slot="native-select-popup"
              className="flex max-h-[min(20rem,var(--available-height))] min-w-[var(--anchor-width)] max-w-[min(36rem,calc(100vw-1rem))] flex-col overflow-hidden rounded-md border bg-popover text-popover-foreground shadow-md outline-none"
            >
              {searchable && (
                <div className="border-b p-1">
                  <input
                    ref={searchRef}
                    type="search"
                    aria-label={`${listName ?? "항목"} 검색`}
                    aria-controls={listId}
                    aria-autocomplete="list"
                    aria-activedescendant={activeId}
                    placeholder="검색"
                    value={query}
                    onChange={(e) => search(e.target.value)}
                    onKeyDown={onKeyDown}
                    className="h-8 w-full rounded-sm bg-transparent px-2 text-base outline-none placeholder:text-muted-foreground max-md:min-h-11 md:text-sm"
                  />
                </div>
              )}
              <div
                ref={listRef}
                id={listId}
                role="listbox"
                aria-label={listName}
                className="min-h-0 overflow-y-auto overscroll-contain p-1"
              >
                {visible.length === 0 && (
                  <p className="px-2 py-1.5 text-sm text-muted-foreground">찾는 항목이 없어요.</p>
                )}
                {visible.map(({ item, index }, pos) => {
                  const selected = index === selectedIndex;
                  const showGroup = item.group && item.group !== visible[pos - 1]?.item.group;
                  return (
                    <React.Fragment key={`${index}-${item.value}`}>
                      {showGroup && (
                        <div role="presentation" className="px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground">
                          {item.group}
                        </div>
                      )}
                      <div
                        id={`${baseId}-opt-${index}`}
                        role="option"
                        tabIndex={-1}
                        data-index={index}
                        data-value={item.value}
                        aria-selected={selected}
                        aria-disabled={item.disabled || undefined}
                        data-active={index === active || undefined}
                        // 마우스 누름으로 트리거 포커스가 빠지지 않게 한다.
                        onMouseDown={(e) => e.preventDefault()}
                        onMouseMove={() => !item.disabled && index !== active && setActive(index)}
                        onClick={() => choose(item)}
                        onKeyDown={onKeyDown}
                        className={cn(
                          "relative flex min-h-8 cursor-default items-center rounded-sm py-1.5 pr-8 pl-2 text-base select-none max-md:min-h-11 md:text-sm",
                          "data-active:bg-accent data-active:text-accent-foreground",
                          item.disabled && "pointer-events-none opacity-50",
                          item.group && "pl-4",
                        )}
                      >
                        <span className="truncate">{item.label}</span>
                        {selected && <CheckIcon aria-hidden="true" className="absolute right-2 size-4" />}
                      </div>
                    </React.Fragment>
                  );
                })}
              </div>
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </div>
  );
}

export { NativeSelect };
