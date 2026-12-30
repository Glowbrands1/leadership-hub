"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { AppSwitcher } from "./AppSwitcher";
import { AppSwitchMenu } from "./AppSwitchMenu";
import { ApprovalsCount } from "./ApprovalsCount";
import { cx } from "./ui";
import { MeetingsFlyout, type MeetingsLoader } from "./MeetingsFlyout";
import { myMeetingsAction } from "@/app/meetings/actions";
import type { HubNavMode } from "@/lib/hub-auth";

export const NAV_ITEMS = [
  { href: "/", label: "Home" },
  { href: "/meetings", label: "Meetings" },
  { href: "/meetings/calendar", label: "Calendar" },
  { href: "/business-plan", label: "Business Plan" },
  { href: "/business-plan/reference", label: "Reference", sub: true },
  { href: "/meetings/tracker", label: "Quarterly Tracker" },
  { href: "/ai-training", label: "AI Training" },
  { href: "/org-chart", label: "Org Chart" },
  { href: "/salon", label: "Salon Details" },
  { href: "/leases", label: "Leases" },
  { href: "/leases/bcs", label: "BCS Lease Book", sub: true },
  { href: "/leases/stc", label: "STC Lease Book", sub: true },
  { href: "/financials", label: "Financials" },
] as const;

/**
 * `mode` "managers" is for meetings-only people: just Meetings, Calendar and AI Training, no app switcher.
 * "salon" is a salon_viewer with no meeting role: Salon Details, Leases (with its BCS and STC Lease Books) and AI Training.
 * "maintenance" is salon_viewer plus the Maintenance L10: those three, plus Meetings and Calendar.
 * "pending" is the brand alone, shown for a moment while the person's roles load.
 * "full" is admins and leadership: the whole menu, unchanged.
 */
type NavItem = { href: string; label: string; /** A page under the one above it: indented. */ sub?: boolean };
const ALL_ITEMS: readonly NavItem[] = NAV_ITEMS;
const REPORTING_ITEM: NavItem = { href: "/reporting", label: "Reporting" };
/** Hub admins only, last in the list (src/app/people). */
const PEOPLE_ITEM: NavItem = { href: "/people", label: "People" };
const BRAIN_ITEM: NavItem = { href: "/admin/brain", label: "Company Brain" };
const APPROVALS_ITEM: NavItem = { href: "/admin/brain/approvals", label: "Approvals", sub: true };
export type SidebarMode = HubNavMode | "pending";

const LEASE_HREFS = ["/leases", "/leases/bcs", "/leases/stc"];
const SALON_HREFS = ["/ai-training", "/salon", ...LEASE_HREFS];
const MAINTENANCE_HREFS = ["/meetings", "/meetings/calendar", "/ai-training", "/salon", ...LEASE_HREFS];

/** Reporting sits before Financials (they are separate tabs) and appears only when it is switched on for a person allowed to read it. */
const navItems = (mode: SidebarMode, showReporting: boolean, showPeople: boolean): readonly NavItem[] =>
  mode === "full" && showPeople ? [...baseItems(mode, showReporting), PEOPLE_ITEM] : baseItems(mode, showReporting);
const baseItems = (mode: SidebarMode, showReporting: boolean): readonly NavItem[] =>
  mode === "managers"
    ? ALL_ITEMS.filter((i) => i.href === "/meetings" || i.href === "/meetings/calendar" || i.href === "/ai-training")
    : mode === "salon"
      ? ALL_ITEMS.filter((i) => SALON_HREFS.includes(i.href))
      : mode === "maintenance"
        ? ALL_ITEMS.filter((i) => MAINTENANCE_HREFS.includes(i.href))
        : mode === "pending"
          ? []
          : showReporting
            ? ALL_ITEMS.flatMap((i) => (i.href === "/financials" ? [REPORTING_ITEM, i] : [i]))
            : ALL_ITEMS;

/** /meetings/<one of the five meetings>, not the picker, recaps or org chart. */
const NAV_GROUPS = [
  { label: "Overview", hrefs: ["/", "/meetings", "/meetings/calendar", "/business-plan", "/business-plan/reference", "/meetings/tracker", "/ai-training"] },
  { label: "Operations", hrefs: ["/org-chart", "/salon", ...LEASE_HREFS, "/reporting", "/financials", "/people"] },
  { label: "Admin", hrefs: ["/admin/brain", "/admin/brain/approvals"] },
];

/** The nav items grouped under small headings (desktop only); a single group shows no heading. */
function groupItems(items: readonly NavItem[]) {
  const groups = NAV_GROUPS.map((g) => ({ label: g.label, items: items.filter((i) => g.hrefs.includes(i.href)) })).filter((g) => g.items.length > 0);
  return groups.length > 1 ? groups : groups.map((g) => ({ ...g, label: null }));
}

/** The nav item for this page: the longest href the path is under (so /meetings/tracker is Tracker, not Meetings). */
export function activeHref(pathname: string): string | null {
  const under = [...ALL_ITEMS, REPORTING_ITEM, PEOPLE_ITEM, BRAIN_ITEM, APPROVALS_ITEM].filter((i) => (i.href === "/" ? pathname === "/" : pathname === i.href || pathname.startsWith(`${i.href}/`)));
  return under.sort((a, b) => b.href.length - a.href.length)[0]?.href ?? null;
}

export const isMeetingPage = (pathname: string) => /^\/meetings\/(leadership|stc-dm|bcs-dm|bcs-gm|maintenance|hr|crunch|ai-simply-done)\/?$/.test(pathname);

/** Each item with the pages under it (the indented ones that follow it). */
function nest(items: readonly NavItem[]) {
  const out: { item: NavItem; children: NavItem[] }[] = [];
  for (const item of items) {
    if (item.sub && out.length > 0) out[out.length - 1].children.push(item);
    else out.push({ item, children: [] });
  }
  return out;
}

const ICONS: Record<string, string> = {
  "/": "M4 11l8-6.5 8 6.5M6 9.5V19h12V9.5",
  "/meetings": "M9 11a3 3 0 100-6 3 3 0 000 6zM3.5 19c0-3 2.4-5 5.5-5s5.5 2 5.5 5M15.5 5.3a3 3 0 010 5.4M17 14.3c2.1.6 3.5 2.3 3.5 4.7",
  "/meetings/calendar": "M5 6h14v14H5zM5 10.5h14M9 3.5v4M15 3.5v4",
  "/business-plan": "M6 4h12v16H6zM9 9h6M9 12.5h6M9 16h3.5",
  "/meetings/tracker": "M4.5 6.5l1.5 1.5 2.5-3M4.5 15.5L6 17l2.5-3M12 7h7.5M12 16h7.5",
  "/ai-training": "M12 5l9 4-9 4-9-4zM7 11.2V16c2.8 2 7.2 2 10 0v-4.8",
  "/org-chart": "M9.5 4h5v4.5h-5zM4 15.5h5V20H4zM15 15.5h5V20h-5zM12 8.5V12M6.5 15.5V12h11v3.5",
  "/salon": "M4.5 10V19h15v-9M3.5 9.5L5.5 5h13l2 4.5zM10 19v-5h4v5",
  "/leases": "M7 4h7l4 4v12H7zM14 4v4h4M10 13h5M10 16.5h5",
  "/reporting": "M5 19.5V11M10 19.5V5M15 19.5V13.5M20 19.5V8.5",
  "/financials": "M12 4v16M16 7.5c-.8-1-2.2-1.5-4-1.5-2.3 0-4 1-4 2.9 0 4.2 8.2 2 8.2 6.2 0 2-1.9 3-4.2 3-2 0-3.5-.7-4.3-1.9",
  "/people": "M12 12a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM5 20c0-3.5 3-5.5 7-5.500s7 2 7 5.5",
  "/admin/brain": "M12 4l1.8 5.200L19 11l-5.2 1.800L12 18l-1.8-5.200L5 11l5.2-1.800z",
};

const ROW = "flex min-h-11 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-bronze min-[847px]:min-h-[42px]";

/** One menu row. A row with pages under it has an arrow that opens them; they are open to begin with while you are on one of them. */
function NavEntry({ item, pages, current, flyoutOpen, onMeetings }: { item: NavItem; pages: NavItem[]; current: string | null; flyoutOpen: boolean; onMeetings: (e: MouseEvent<HTMLAnchorElement>) => void }) {
  const isMeetings = item.href === "/meetings";
  const inside = item.href === current || pages.some((p) => p.href === current);
  const [choice, setChoice] = useState<{ inside: boolean; open: boolean } | null>(null);
  // Your own click holds until you enter or leave this part of the menu.
  const open = choice && choice.inside === inside ? choice.open : inside;
  const listId = useId();
  const active = item.href === current || (isMeetings && flyoutOpen) || (!open && inside);
  return (
    <div>
      <div className="relative">
        <Link
          href={item.href}
          onClick={isMeetings ? onMeetings : undefined}
          aria-haspopup={isMeetings ? "dialog" : undefined}
          aria-expanded={isMeetings ? flyoutOpen : undefined}
          aria-current={item.href === current ? "page" : undefined}
          className={cx(ROW, "gap-3 px-3.5", pages.length > 0 && "pr-11", active ? "glass-pill font-medium text-gold-head" : "text-ink hover:bg-white/50")}
        >
          <svg aria-hidden viewBox="0 0 24 24" className={cx("size-[18px] shrink-0", active ? "text-gold-head" : "text-muted")} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <path d={ICONS[item.href]} />
          </svg>
          <span className="whitespace-nowrap">{item.label}</span>
          {!open && pages.includes(APPROVALS_ITEM) && <ApprovalsCount />}
        </Link>
        {pages.length > 0 && (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={listId}
            aria-label={`${item.label} pages`}
            onClick={() => setChoice({ inside, open: !open })}
            className={cx("absolute inset-y-0 right-0 inline-flex w-11 items-center justify-center rounded-full hover:text-bronze focus-visible:outline-2 focus-visible:outline-bronze", active ? "text-gold-head" : "text-muted")}
          >
            <svg aria-hidden viewBox="0 0 12 12" className={cx("size-3 transition-transform", open && "rotate-180")}>
              <path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        )}
      </div>
      {pages.length > 0 && (
        <div id={listId} hidden={!open} className="pt-0.5">
          {pages.map((p) => (
            <Link key={p.href} href={p.href} aria-current={p.href === current ? "page" : undefined} className={cx(ROW, "pr-3 pl-11 text-[13px]", p.href === current ? "glass-pill font-medium text-gold-head" : "text-ink hover:bg-white/50")}>
              {p.label}
              {p === APPROVALS_ITEM && <ApprovalsCount />}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export function Sidebar({
  footer,
  mode = "full",
  passwordLink = false,
  bell,
  showReporting = false,
  showPeople = false,
  showBrain = false,
  showApprovals = false,
  loadMeetings = myMeetingsAction,
}: {
  footer?: ReactNode;
  mode?: SidebarMode;
  passwordLink?: boolean;
  /** The notifications bell (signed-in and fixture viewers only). */
  bell?: ReactNode;
  showReporting?: boolean;
  /** The People page, for hub admins. */
  showPeople?: boolean;
  /** Company Brain links: Hub admins and leadership only. */
  showBrain?: boolean;
  /** Company Brain approvals, with how many are waiting: Hub admins only. */
  showApprovals?: boolean;
  /** Where the Meetings pop-up gets the person's meetings (a Server Function; tests pass their own). */
  loadMeetings?: MeetingsLoader;
}) {
  const pathname = usePathname();
  // The Meetings item opens the meetings list as a pop-up over the page (the owner's request, 15 Nov 2026); a click
  // with a modifier key (new tab or window) still follows the link, and /meetings stays a page.
  const [flyout, setFlyout] = useState<{ left: number; top: number } | null>(null);
  const flyoutLeft = flyout?.left ?? null;
  const meetingsLink = useRef<HTMLAnchorElement | null>(null);
  const openFlyout = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    // On a phone Meetings is a plain link to /meetings: no pop-up.
    if (typeof window !== "undefined" && window.matchMedia?.("(width < 847px)").matches) return;
    e.preventDefault();
    meetingsLink.current = e.currentTarget;
    // The panel starts level with the Meetings item, moved up when that would leave it too little room below.
    const item = e.currentTarget.getBoundingClientRect();
    setFlyout({ left: e.currentTarget.closest("aside")?.getBoundingClientRect().right ?? 0, top: Math.round(Math.max(12, Math.min(item.top - 8, window.innerHeight - 420))) });
  };
  const closeFlyout = useCallback(() => {
    setFlyout(null);
    requestAnimationFrame(() => meetingsLink.current?.focus());
  }, []);
  // Phones (below 847px; a leadership member's request via the owner, 16 Nov 2026): the sidebar is a slim sticky bar with the
  // brand, the bell and a Menu button that opens the nav (same groups, account links and app switcher) as a sheet.
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement | null>(null);
  const menuSheet = useRef<HTMLDivElement | null>(null);
  const closeMenu = useCallback((refocus = true) => {
    setMenuOpen(false);
    if (refocus) requestAnimationFrame(() => menuButton.current?.focus());
  }, []);
  // A new page closes it (adjusted while rendering, React's pattern for state that follows a prop).
  const [menuPath, setMenuPath] = useState(pathname);
  if (menuPath !== pathname) {
    setMenuPath(pathname);
    setMenuOpen(false);
  }
  useEffect(() => {
    if (!menuOpen) return;
    // Focus moves into the sheet; Esc closes it and focus goes back to the Menu button.
    menuSheet.current?.querySelector<HTMLElement>("a[href], button")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeMenu();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [menuOpen, closeMenu]);
  // Signed-out and no-access visitors get the bare page: no navigation to places they cannot open.
  if (pathname === "/login" || pathname === "/no-access") return null;
  // A meeting is its own full screen, as in the previous app: one small link back to the hub replaces the sidebar.
  // (Meetings-only people keep their one-item sidebar.)
  if (mode === "full" && isMeetingPage(pathname)) {
    return (
      <div className="meeting-bar box-border flex basis-full items-center bg-ink px-4 py-1 text-sm text-paper print:hidden">
        <Link href="/" className="inline-flex min-h-9 items-center font-semibold text-gold hover:text-gold-hover">
          ← Leadership Hub
        </Link>
        <span className="ml-auto flex items-center gap-3">
          {bell}
          <AppSwitcher />
          {passwordLink && (
            <Link href="/account/password" className="inline-flex min-h-9 items-center text-xs font-semibold whitespace-nowrap text-paper hover:text-gold-hover">
              Change password
            </Link>
          )}
        </span>
      </div>
    );
  }
  const current = activeHref(pathname);
  const items = [...navItems(mode, showReporting, showPeople), ...(showBrain ? [BRAIN_ITEM] : []), ...(showApprovals ? [APPROVALS_ITEM] : [])];
  const hasMenu = items.length > 0 || !!footer || mode === "full";
  return (
    <aside className="glass sticky top-6 m-6 mr-0 box-border flex max-h-[calc(100vh-48px)] flex-[0_0_248px] flex-col gap-5 rounded-[28px] px-3 py-5 print:hidden max-[847px]:top-0 max-[847px]:z-40 max-[847px]:m-0 max-[847px]:h-14 max-[847px]:max-h-none max-[847px]:w-full max-[847px]:flex-none max-[847px]:basis-full max-[847px]:flex-row max-[847px]:items-center max-[847px]:gap-2 max-[847px]:overflow-visible max-[847px]:rounded-none max-[847px]:border-x-0 max-[847px]:border-t-0 max-[847px]:border-b max-[847px]:border-line max-[847px]:bg-cream max-[847px]:bg-none max-[847px]:px-3 max-[847px]:py-0 max-[847px]:shadow-[0_4px_12px_-6px_rgb(10_10_10/0.18)]">
      <div className="flex items-center justify-between gap-2 max-[847px]:min-w-0 max-[847px]:flex-1 min-[847px]:pl-3.5">
        {/* The LH mark is drawn with ::before so the link's text stays "JB & Associates Leadership Hub". */}
        <Link
          href={mode === "salon" ? "/salon" : mode === "maintenance" ? "/meetings" : "/"}
          className="flex items-center gap-2.5 rounded-xl py-1 whitespace-nowrap before:inline-flex before:size-8 before:shrink-0 before:items-center before:justify-center before:rounded-full before:bg-ink before:text-xs before:font-semibold before:text-gold-head before:content-['LH'] focus-visible:outline-2 focus-visible:outline-bronze"
        >
          <span className="leading-[1.15]">
            <span className="block text-xs font-medium text-muted max-[847px]:hidden">JB &amp; Associates</span>
            <span className="block text-sm font-bold tracking-tight">Leadership Hub</span>
          </span>
        </Link>
        {/* The bell is styled for the dark meeting bar; on the light glass rail it takes ink (it is a button). */}
        {bell && <span className="inline-flex max-[847px]:ml-auto [&>a]:text-ink [&>a:hover]:text-bronze-deep [&>button]:text-ink [&>button:hover]:text-bronze-deep">{bell}</span>}
        {hasMenu && (
          <button
            ref={menuButton}
            type="button"
            aria-expanded={menuOpen}
            aria-controls="hub-menu"
            onClick={() => (menuOpen ? closeMenu(false) : setMenuOpen(true))}
            className="hidden min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-xl px-2.5 text-sm font-semibold text-ink hover:bg-white/60 focus-visible:outline-2 focus-visible:outline-bronze max-[847px]:inline-flex"
          >
            <svg aria-hidden viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              {menuOpen ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
            </svg>
            Menu
          </button>
        )}
      </div>
      {/*
        Phones: a tap outside the open menu closes it. Sized by the viewport, not by bottom-0: the bar's glass
        (backdrop-filter) makes it the containing block of its fixed children, so the sheet and this sit below it.
      */}
      {menuOpen && <div aria-hidden data-testid="hub-menu-backdrop" onClick={() => closeMenu()} className="fixed inset-x-0 top-14 z-30 h-[calc(100dvh-3.5rem)] bg-ink/30 min-[847px]:hidden" />}
      {/*
        The nav and the account links. From 847px they are the rail itself (display: contents, so the layout is exactly as
        before); below it they are the Menu sheet, hidden until the Menu button opens it.
      */}
      <div
        id="hub-menu"
        ref={menuSheet}
        data-open={menuOpen ? "true" : "false"}
        onClick={(e) => (e.target as Element).closest("a[href]") && setMenuOpen(false)}
        className={cx(
          "min-[847px]:contents",
          menuOpen
            ? "max-[847px]:fixed max-[847px]:inset-x-0 max-[847px]:top-14 max-[847px]:z-40 max-[847px]:flex max-[847px]:max-h-[calc(100dvh-3.5rem)] max-[847px]:flex-col max-[847px]:gap-4 max-[847px]:overflow-y-auto max-[847px]:border-b max-[847px]:border-line max-[847px]:bg-cream max-[847px]:p-4 max-[847px]:shadow-2xl"
            : "max-[847px]:hidden",
        )}
      >
        <nav aria-label="Primary" className="flex flex-col gap-4 text-sm min-[847px]:-mx-1 min-[847px]:min-h-0 min-[847px]:flex-1 min-[847px]:overflow-y-auto min-[847px]:overscroll-contain min-[847px]:px-1 min-[847px]:pb-3 min-[847px]:[scrollbar-width:none] min-[847px]:[mask-image:linear-gradient(to_bottom,black_calc(100%-20px),transparent)]">
          {groupItems(items).map((group) => (
            <div key={group.label ?? "nav"} className="flex flex-col gap-0.5">
              {group.label && (
                <div aria-hidden className="px-3.5 pb-1 text-xs text-muted">
                  {group.label}
                </div>
              )}
              {nest(group.items).map(({ item, children }) => (
                <NavEntry
                  key={item.href}
                  item={item}
                  pages={children}
                  current={current}
                  flyoutOpen={flyoutLeft !== null}
                  onMeetings={openFlyout}
                />
              ))}
            </div>
          ))}
        </nav>
        <div className="mt-auto flex shrink-0 flex-col gap-2 empty:hidden">
          {footer}
          {/* The very last thing on the rail. Limited and meetings-only people stay inside the pages they may open, so no switcher for them. */}
          {mode === "full" && <AppSwitchMenu />}
        </div>
      </div>
      {flyoutLeft !== null && <MeetingsFlyout left={flyoutLeft} top={flyout?.top} load={loadMeetings} onClose={closeFlyout} />}
    </aside>
  );
}
