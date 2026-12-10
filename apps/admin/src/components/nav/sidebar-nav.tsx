import { ChevronDown, Star } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef } from "react";
import { cn } from "@/lib/utils";
import { findActiveNavItem, NAV_GROUPS, NAV_ITEMS, type NavItem, navItemByHref } from "./nav-items";
import { useNavPrefs } from "./nav-prefs";

// 메뉴 링크와 보조 버튼은 동일한 키보드 포커스 표시를 쓴다.
export const SIDEBAR_FOCUS =
  "focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-sidebar-ring";

const FAVORITES_ID = "favorites";
const ALL_SECTION_IDS = [FAVORITES_ID, ...NAV_GROUPS.map((g) => g.id)];

function NavRow({
  item,
  active,
  inFavorites,
  onNavigate,
}: {
  item: NavItem;
  active: boolean;
  inFavorites: boolean;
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
          "flex min-w-0 flex-1 items-center max-md:min-h-11 gap-3 rounded-md py-2 pl-3 pr-1 text-sm transition-colors",
          SIDEBAR_FOCUS,
          active
            ? "font-semibold text-sidebar-accent-foreground"
            : "text-sidebar-foreground hover:text-sidebar-foreground",
        )}
      >
        <Icon aria-hidden="true" className={cn("size-4 shrink-0", active && "text-sidebar-primary")} />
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
      // 지금 보고 있는 메뉴가 든 그룹은 접지 않는다
      aria-disabled={current || undefined}
      title={current ? "지금 보고 있는 메뉴가 있어 펼쳐 둡니다" : undefined}
      onClick={() => {
        if (!current) onToggle();
      }}
      className={cn(
        "flex w-full items-center gap-1.5 max-md:min-h-11 rounded-md px-2 py-1.5 text-xs font-semibold text-muted-foreground transition-colors",
        SIDEBAR_FOCUS,
        current ? "cursor-default" : "hover:bg-sidebar-accent hover:text-sidebar-foreground",
      )}
    >
      <ChevronDown
        aria-hidden="true"
        className={cn("size-3.5 shrink-0 transition-transform motion-reduce:transition-none", !open && "-rotate-90")}
      />
      {label}
    </button>
  );
}

export function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const active = findActiveNavItem(pathname);
  const { favorites, collapsed, toggleCollapsed, setAllCollapsed } = useNavPrefs();
  const idPrefix = useId();
  const allCollapsed = ALL_SECTION_IDS.every((id) => collapsed.includes(id));
  const favoritesOpen = !collapsed.includes(FAVORITES_ID);
  const favoriteItems = favorites.map(navItemByHref).filter((item): item is NavItem => Boolean(item));
  const navRef = useRef<HTMLElement>(null);

  // 화면이 낮을 때 아래쪽 메뉴(감사 로그 등)의 현재 표시가 잘려 보이지 않도록 목록을 그 자리로 옮긴다.
  // 저장된 즐겨찾기·접힘은 마운트 뒤에 읽혀 위치가 밀리므로 그때도 다시 맞춘다.
  const favoriteCount = favorites.length;
  const collapsedKey = collapsed.join();
  useEffect(() => {
    void favoriteCount;
    void collapsedKey;
    navRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
  }, [pathname, favoriteCount, collapsedKey]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex justify-end px-3 pt-3">
        <button
          type="button"
          onClick={() => setAllCollapsed(ALL_SECTION_IDS, !allCollapsed)}
          className={cn(
            "rounded-md px-2 py-1 max-md:min-h-11 text-xs text-sidebar-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground",
            SIDEBAR_FOCUS,
          )}
        >
          {allCollapsed ? "전체 펼치기" : "전체 접기"}
        </button>
      </div>

      <nav
        ref={navRef}
        aria-label="관리자 메뉴"
        className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 pb-4 pt-1 [scrollbar-color:var(--sidebar-border)_transparent] [scrollbar-width:thin]"
      >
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
                {items.map((item) => (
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
    </div>
  );
}
