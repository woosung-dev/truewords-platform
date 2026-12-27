import {
  BarChart3,
  Bookmark,
  Bot,
  CalendarCheck,
  CalendarDays,
  Database,
  Flame,
  Images,
  Inbox,
  LibraryBig,
  type LucideIcon,
  Megaphone,
  MessageCircleQuestionMark,
  MessageSquare,
  Music,
  NotebookPen,
  Replace,
  ScrollText,
  ShieldCheck,
  Sparkles,
  UsersRound,
} from "lucide-react";

export const NAV_GROUPS = [
  { id: "hoondok", label: "훈독 운영" },
  { id: "quality", label: "검색·답변 품질" },
  { id: "resources", label: "챗봇·자료 관리" },
  { id: "system", label: "시스템 관리" },
] as const;

export type NavGroupId = (typeof NAV_GROUPS)[number]["id"];

/** 메뉴가 많은 그룹만 하위 묶음을 둔다. */
export const NAV_SUBGROUPS = [
  { id: "schedule", group: "hoondok", label: "훈독 편성", icon: CalendarDays },
  { id: "news", group: "hoondok", label: "소식·정성", icon: Megaphone },
  { id: "user-posts", group: "hoondok", label: "사용자 글", icon: Inbox },
  { id: "library", group: "hoondok", label: "책·서고", icon: LibraryBig },
] as const satisfies readonly { id: string; group: NavGroupId; label: string; icon: LucideIcon }[];

export type NavSubgroupId = (typeof NAV_SUBGROUPS)[number]["id"];

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  group?: NavGroupId;
  subgroup?: NavSubgroupId;
  aliases?: string[];
}

export const DASHBOARD_ITEM: NavItem = { href: "/dashboard", label: "오늘 운영", icon: CalendarCheck };

export const NAV_ITEMS: NavItem[] = [
  DASHBOARD_ITEM,
  {
    href: "/hoondok/ai-daily",
    label: "AI 훈독 제작·편성",
    aliases: ["AI 훈독 콘텐츠"],
    icon: Sparkles,
    group: "hoondok",
    subgroup: "schedule",
  },
  {
    href: "/hoondok/cards",
    label: "오늘의 말씀 카드",
    aliases: ["오늘의 책갈피"],
    icon: Bookmark,
    group: "hoondok",
    subgroup: "schedule",
  },
  {
    href: "/hoondok/hero",
    label: "홈 배경",
    icon: Images,
    group: "hoondok",
    subgroup: "schedule",
  },
  {
    href: "/hoondok/bgm",
    label: "훈독 배경음",
    icon: Music,
    group: "hoondok",
    subgroup: "schedule",
  },
  {
    href: "/hoondok/notices",
    label: "공지사항",
    icon: Megaphone,
    group: "hoondok",
    subgroup: "news",
  },
  {
    href: "/hoondok/official-jeongseongs",
    label: "공식 정성",
    icon: Flame,
    group: "hoondok",
    subgroup: "news",
  },
  {
    href: "/hoondok/questions",
    label: "추천 질문 검수",
    aliases: ["추천 질문 고르기"],
    icon: MessageCircleQuestionMark,
    group: "hoondok",
    subgroup: "user-posts",
  },
  {
    href: "/hoondok/meditate-shares",
    label: "훈독 나눔",
    icon: NotebookPen,
    group: "hoondok",
    subgroup: "user-posts",
  },
  {
    href: "/hoondok/inquiries",
    label: "사용자 문의",
    icon: Inbox,
    group: "hoondok",
    subgroup: "user-posts",
  },
  {
    href: "/hoondok/library-categories",
    label: "서고 분류",
    aliases: ["말씀 카테고리"],
    icon: LibraryBig,
    group: "hoondok",
    subgroup: "library",
  },
  {
    href: "/hoondok/summaries",
    label: "말씀 AI 요약",
    icon: ScrollText,
    group: "hoondok",
    subgroup: "library",
  },
  {
    href: "/hoondok/rights",
    label: "훈독 권리",
    icon: ShieldCheck,
    group: "hoondok",
    subgroup: "library",
  },
  { href: "/analytics", label: "검색 분석", icon: BarChart3, group: "quality" },
  { href: "/feedback", label: "피드백", icon: MessageSquare, group: "quality" },
  { href: "/answer-terms", label: "답변 용어 관리", aliases: ["답변 용어 바꾸기"], icon: Replace, group: "quality" },
  { href: "/chatbots", label: "챗봇", icon: Bot, group: "resources" },
  { href: "/data-sources", label: "데이터 소스", icon: Database, group: "resources" },
  { href: "/settings", label: "관리자 계정", aliases: ["설정"], icon: UsersRound, group: "system" },
  { href: "/audit-logs", label: "감사 로그", icon: ScrollText, group: "system" },
];

export function groupLabel(id: NavGroupId): string {
  return NAV_GROUPS.find((g) => g.id === id)?.label ?? "";
}

export function subgroupLabel(id: NavSubgroupId): string {
  return NAV_SUBGROUPS.find((sub) => sub.id === id)?.label ?? "";
}

export function navItemByHref(href: string): NavItem | undefined {
  return NAV_ITEMS.find((item) => item.href === href);
}

/** 가장 긴 href 접두사(세그먼트 경계)가 활성 메뉴다. /hoondok/summaries/new 에서 "말씀 AI 요약"이 켜진다. */
export function findActiveNavItem(pathname: string): NavItem | undefined {
  let best: NavItem | undefined;
  for (const item of NAV_ITEMS) {
    if (pathname === item.href || pathname.startsWith(`${item.href}/`)) {
      if (!best || item.href.length > best.href.length) best = item;
    }
  }
  return best;
}
