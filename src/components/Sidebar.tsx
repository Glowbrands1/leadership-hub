"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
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
  const items = [...navItems(mode, showReporting, showPeople), ...(showBrain ? [BRAIN_ITEM] : []), ...(showApprovals ? [APPROVALS_ITEM] : [])];
  const hasMenu = items.length > 0 || !!footer || mode === "full";
  return (
    <aside className="glass sticky top-6 m-6 mr-0 box-border flex max-h-[calc(100vh-48px)] flex-[0_0_224px] hub-rail flex-col gap-4 overflow-y-auto px-3 py-4 print:hidden max-[847px]:top-0 max-[847px]:z-40 max-[847px]:m-0 max-[847px]:h-14 max-[847px]:max-h-none max-[847px]:w-full max-[847px]:flex-none max-[847px]:basis-full max-[847px]:flex-row max-[847px]:items-center max-[847px]:gap-2 max-[847px]:overflow-visible max-[847px]:rounded-none max-[847px]:border-x-0 max-[847px]:border-t-0 max-[847px]:border-b max-[847px]:border-line max-[847px]:bg-cream max-[847px]:px-3 max-[847px]:py-0 max-[847px]:shadow-[0_4px_12px_-6px_rgb(10_10_10/0.18)]">
      <div className="flex items-center justify-between gap-2 max-[847px]:min-w-0 max-[847px]:flex-1">
        {/* The LH mark is drawn with ::before so the link's text stays "JB & Associates Leadership Hub". */}
        <Link
          href={mode === "salon" ? "/salon" : mode === "maintenance" ? "/meetings" : "/"}
          className="flex items-center gap-2.5 rounded-xl px-2 py-1 before:inline-flex before:size-9 before:shrink-0 before:items-center before:justify-center before:rounded-[10px] before:bg-ink before:text-[15px] before:font-bold before:text-gold-head before:content-['LH'] focus-visible:outline-2 focus-visible:outline-bronze"
        >
          <span className="leading-[1.15] min-[847px]:whitespace-nowrap">
            <span className="block text-xs font-medium text-muted max-[847px]:hidden">JB &amp; Associates</span>
            <span className="block text-[15px] font-bold tracking-tight">Leadership Hub</span>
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
        <nav aria-label="Primary" className="flex flex-col gap-5 text-sm">
          {groupItems(items).map((group) => (
            <div key={group.label ?? "nav"} className="flex flex-col gap-1">
              {group.label && (
                <div aria-hidden className="px-3 pb-1.5 text-[11px] font-semibold tracking-[0.14em] text-muted uppercase">
                  {group.label}
                </div>
              )}
              {group.items.map((item) => {
                const isMeetings = item.href === "/meetings";
                // Highlighted while its pop-up is open, as well as on its own pages.
                const active = item.href === activeHref(pathname) || (isMeetings && flyoutLeft !== null);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={isMeetings ? openFlyout : undefined}
                    aria-haspopup={isMeetings ? "dialog" : undefined}
                    aria-expanded={isMeetings ? flyoutLeft !== null : undefined}
                    aria-current={item.href === activeHref(pathname) ? "page" : undefined}
                    className={cx(
                      "rail-item flex min-h-10 items-center rounded-xl px-3 transition-[background-color,box-shadow,color] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-bronze max-[847px]:min-h-11",
                      item.sub && "rail-sub ml-3 pl-5 text-[13px]",
                      active ? "rail-active bg-ink/90 font-semibold text-gold-head" : "font-medium text-ink hover:bg-white/70",
                    )}
                  >
                    {item.label}
                    {item === APPROVALS_ITEM && <ApprovalsCount />}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="rail-footer mt-auto flex flex-col gap-1.5 border-t border-line/50 pt-3 empty:hidden [&>form>button]:w-full">
          {footer}
          {/* The very last thing on the rail. Limited and meetings-only people stay inside the pages they may open, so no switcher for them. */}
          {mode === "full" && <AppSwitchMenu />}
        </div>
      </div>
      {flyoutLeft !== null && <MeetingsFlyout left={flyoutLeft} top={flyout?.top} load={loadMeetings} onClose={closeFlyout} />}
    </aside>
  );
}
