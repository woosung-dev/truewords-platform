import { ChevronDown, ChevronsDownUp, ChevronsUpDown, Star } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef } from "react";
import { cn } from "@/lib/utils";
import {
  DASHBOARD_ITEM,
  findActiveNavItem,
  NAV_GROUPS,
  NAV_ITEMS,
  NAV_SUBGROUPS,
  type NavItem,
  navItemByHref,
} from "./nav-items";
import { useNavPrefs } from "./nav-prefs";

// 메뉴 링크와 보조 버튼은 동일한 키보드 포커스 표시를 쓴다.
export const SIDEBAR_FOCUS =
  "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-sidebar-ring";

const FAVORITES_ID = "favorites";
// 지금 보고 있는 메뉴가 든 그룹·묶음은 접지 않는다
const CURRENT_OPEN_TITLE = "지금 보고 있는 메뉴가 있어 펼쳐 둡니다";
const ALL_SECTION_IDS = [FAVORITES_ID, ...NAV_GROUPS.map((g) => g.id)];

function NavRow({
  item,
  active,
  inFavorites,
  nested,
  onNavigate,
}: {
  item: NavItem;
  active: boolean;
  inFavorites: boolean;
  /** 하위 묶음 안에서는 아이콘을 빼고 묶음 이름과 글자 시작선을 맞춘다 */
  nested?: boolean;
  onNavigate?: () => void;
}) {
  const { favorites, toggleFavorite } = useNavPrefs();
  const starred = favorites.includes(item.href);
  const Icon = item.icon;
  return (
    <li
      className={cn(
        "group/row relative flex items-center rounded-md",
        active ? "bg-sidebar-accent" : "hover:bg-sidebar-border/50",
      )}
    >
      <Link
        href={item.href}
        onClick={onNavigate}
        // 즐겨찾기에도 같은 메뉴가 보이지만 현재 페이지 표시는 그룹 안 원래 항목 하나에만 준다
        aria-current={active && !inFavorites ? "page" : undefined}
        className={cn(
          "flex min-h-8 min-w-0 flex-1 items-center gap-2.5 rounded-md py-1 pl-2.5 pr-1 text-sm font-medium transition-colors max-md:min-h-11",
          SIDEBAR_FOCUS,
          active
            ? "font-semibold text-sidebar-accent-foreground"
            : "text-muted-foreground hover:text-sidebar-accent-foreground",
        )}
      >
        {!nested && (
          <Icon
            aria-hidden="true"
            strokeWidth={1.7}
            className={cn("size-[17px] shrink-0", active && "text-sidebar-primary")}
          />
        )}
        <span className="truncate">{item.label}</span>
      </Link>
      {/* 별은 링크 밖 형제 버튼: 링크 이름에 섞이지 않고 키보드·터치로 바로 누른다 */}
      <button
        type="button"
        onClick={() => toggleFavorite(item.href)}
        aria-pressed={starred}
        aria-label={`${item.label} 즐겨찾기${starred ? "에서 빼기" : "에 담기"}`}
        className={cn(
          "mr-1 flex size-7 max-md:size-11 shrink-0 items-center justify-center rounded-md transition-colors",
          SIDEBAR_FOCUS,
          starred ? "text-sidebar-primary" : "text-muted-foreground hover:text-sidebar-primary nav-favorite",
        )}
      >
        <Star aria-hidden="true" className={cn("size-3.5", starred && "fill-current")} />
      </button>
    </li>
  );
}

function SectionHead({
  label,
  controls,
  open,
  current,
  onToggle,
}: {
  label: string;
  controls: string;
  open: boolean;
  current?: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-controls={controls}
      aria-disabled={current || undefined}
      title={current ? CURRENT_OPEN_TITLE : undefined}
      onClick={() => {
        if (!current) onToggle();
      }}
      className={cn(
        "flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-xs font-semibold text-muted-foreground transition-colors max-md:min-h-11",
        SIDEBAR_FOCUS,
        current ? "cursor-default" : "hover:bg-sidebar-accent hover:text-sidebar-foreground",
      )}
    >
      {label}
      <ChevronDown
        aria-hidden="true"
        className={cn("size-3 shrink-0 transition-transform motion-reduce:transition-none", !open && "-rotate-90")}
      />
    </button>
  );
}

function Subgroup({
  sub,
  controls,
  active,
  onNavigate,
}: {
  sub: (typeof NAV_SUBGROUPS)[number];
  controls: string;
  active?: NavItem;
  onNavigate?: () => void;
}) {
  const { openSubgroups, toggleSubgroup } = useNavPrefs();
  const current = active?.subgroup === sub.id;
  const open = current || openSubgroups.includes(sub.id);
  const Icon = sub.icon;
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={controls}
        aria-disabled={current || undefined}
        title={current ? CURRENT_OPEN_TITLE : undefined}
        onClick={() => {
          if (!current) toggleSubgroup(sub.id);
        }}
        className={cn(
          "relative flex min-h-8 w-full items-center gap-2.5 rounded-md px-2.5 py-1 text-left text-sm font-medium transition-colors focus-visible:z-10 max-md:min-h-11",
          SIDEBAR_FOCUS,
          current
            ? "cursor-default text-sidebar-accent-foreground"
            : "text-muted-foreground hover:bg-sidebar-border/50 hover:text-sidebar-accent-foreground",
        )}
      >
        <Icon aria-hidden="true" strokeWidth={1.7} className="size-[17px] shrink-0" />
        <span className="min-w-0 flex-1 truncate">{sub.label}</span>
        <ChevronDown
          aria-hidden="true"
          className={cn("size-3.5 shrink-0 transition-transform motion-reduce:transition-none", !open && "-rotate-90")}
        />
      </button>
      <ul id={controls} hidden={!open} className="mt-0.5 space-y-0.5 pb-1 pl-[27px]">
        {NAV_ITEMS.filter((item) => item.subgroup === sub.id).map((item) => (
          <NavRow
            key={item.href}
            item={item}
            active={item === active}
            inFavorites={false}
            nested
            onNavigate={onNavigate}
          />
        ))}
      </ul>
    </li>
  );
}

export function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const active = findActiveNavItem(pathname);
  const { loaded, favorites, collapsed, toggleCollapsed, setAllCollapsed } = useNavPrefs();
  const idPrefix = useId();
  const allCollapsed = ALL_SECTION_IDS.every((id) => collapsed.includes(id));
  const favoritesOpen = !collapsed.includes(FAVORITES_ID);
  const favoriteItems = favorites.map(navItemByHref).filter((item): item is NavItem => Boolean(item));
  const navRef = useRef<HTMLElement>(null);

  // 화면이 낮을 때 아래쪽 메뉴(감사 로그 등)의 현재 표시가 잘려 보이지 않도록 목록을 그 자리로 옮긴다.
  // 저장된 즐겨찾기·접힘은 마운트 뒤에 읽혀(loaded) 위치가 밀리므로 그때도 다시 맞춘다.
  // 하위 묶음을 펼칠 때는 방금 누른 자리에서 벗어나지 않도록 옮기지 않는다.
  const favoriteCount = favorites.length;
  const collapsedKey = collapsed.join();
  // biome-ignore lint/correctness/useExhaustiveDependencies: pathname·저장값 읽기·즐겨찾기 수·접힘이 바뀔 때 현재 메뉴로 다시 스크롤하는 트리거
  useEffect(() => {
    void loaded;
    void favoriteCount;
    void collapsedKey;
    navRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
  }, [pathname, loaded, favoriteCount, collapsedKey]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <nav
        ref={navRef}
        aria-label="관리자 메뉴"
        className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3 [scrollbar-color:var(--sidebar-border)_transparent] [scrollbar-width:thin]"
      >
        <ul>
          <NavRow
            item={DASHBOARD_ITEM}
            active={active === DASHBOARD_ITEM}
            inFavorites={false}
            onNavigate={onNavigate}
          />
        </ul>
        {favoriteItems.length > 0 && (
          <div>
            <SectionHead
              label="즐겨찾기"
              controls={`${idPrefix}-${FAVORITES_ID}`}
              open={favoritesOpen}
              onToggle={() => toggleCollapsed(FAVORITES_ID)}
            />
            <ul id={`${idPrefix}-${FAVORITES_ID}`} hidden={!favoritesOpen} className="mt-1">
              {favoriteItems.map((item) => (
                <NavRow key={item.href} item={item} active={item === active} inFavorites onNavigate={onNavigate} />
              ))}
            </ul>
          </div>
        )}

        {NAV_GROUPS.map((group) => {
          const items = NAV_ITEMS.filter((item) => item.group === group.id);
          const ungrouped = items.filter((item) => !item.subgroup);
          const current = active !== undefined && items.includes(active);
          // 활성 그룹은 저장된 접힘 값과 무관하게 펼친다(저장값은 그대로 둔다)
          const open = current || !collapsed.includes(group.id);
          const listId = `${idPrefix}-${group.id}`;
          return (
            <div key={group.id}>
              <SectionHead
                label={group.label}
                controls={listId}
                open={open}
                current={current}
                onToggle={() => toggleCollapsed(group.id)}
              />
              <ul id={listId} hidden={!open} className="mt-0.5 space-y-0.5">
                {NAV_SUBGROUPS.filter((sub) => sub.group === group.id).map((sub) => (
                  <Subgroup
                    key={sub.id}
                    sub={sub}
                    controls={`${idPrefix}-${sub.id}`}
                    active={active}
                    onNavigate={onNavigate}
                  />
                ))}
                {ungrouped.map((item) => (
                  <NavRow
                    key={item.href}
                    item={item}
                    active={item === active}
                    inFavorites={false}
                    onNavigate={onNavigate}
                  />
                ))}
              </ul>
            </div>
          );
        })}
      </nav>
      <div className="border-t border-sidebar-border px-3 pt-2">
        <button
          type="button"
          onClick={() => setAllCollapsed(ALL_SECTION_IDS, !allCollapsed)}
          className={cn(
            "flex min-h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-xs font-medium text-muted-foreground hover:bg-muted max-md:min-h-11",
            SIDEBAR_FOCUS,
          )}
        >
          {allCollapsed ? (
            <ChevronsUpDown className="size-4" aria-hidden="true" />
          ) : (
            <ChevronsDownUp className="size-4" aria-hidden="true" />
          )}
          {allCollapsed ? "전체 펼치기" : "전체 접기"}
        </button>
      </div>
    </div>
  );
}
