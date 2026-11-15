"use client";

import Link from "next/link";
import { useCallback, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { AppSwitcher } from "./AppSwitcher";
import { AppSwitchMenu } from "./AppSwitchMenu";
import { cx } from "./ui";
import { MeetingsFlyout, type MeetingsLoader } from "./MeetingsFlyout";
import { myMeetingsAction } from "@/app/meetings/actions";

export const NAV_ITEMS = [
  { href: "/", label: "Home" },
  { href: "/meetings", label: "Meetings" },
  { href: "/business-plan", label: "Business Plan" },
  { href: "/business-plan/reference", label: "Reference", sub: true },
  { href: "/meetings/tracker", label: "Quarterly Tracker" },
  { href: "/org-chart", label: "Org Chart" },
  { href: "/salon", label: "Salon Details" },
  { href: "/leases", label: "Leases" },
  { href: "/financials", label: "Financials" },
] as const;

/**
 * `mode` "managers" is for meetings-only people: just Meetings, no app switcher. "pending" is the
 * brand alone, shown for a moment while the person's roles load.
 */
type NavItem = { href: string; label: string; /** A page under the one above it: indented. */ sub?: boolean };
const ALL_ITEMS: readonly NavItem[] = NAV_ITEMS;
const REPORTING_ITEM: NavItem = { href: "/reporting", label: "Reporting" };

/** Reporting sits before Financials (they are separate tabs) and appears only when it is switched on for a person allowed to read it. */
const navItems = (mode: "full" | "managers" | "pending", showReporting: boolean): readonly NavItem[] =>
  mode === "managers"
    ? ALL_ITEMS.filter((i) => i.href === "/meetings")
    : mode === "pending"
      ? []
      : showReporting
        ? ALL_ITEMS.flatMap((i) => (i.href === "/financials" ? [REPORTING_ITEM, i] : [i]))
        : ALL_ITEMS;

/** /meetings/<one of the five meetings>, not the picker, recaps or org chart. */
const NAV_GROUPS = [
  { label: "Overview", hrefs: ["/", "/meetings", "/business-plan", "/business-plan/reference", "/meetings/tracker"] },
  { label: "Operations", hrefs: ["/org-chart", "/salon", "/leases", "/reporting", "/financials"] },
];

/** The nav items grouped under small headings (desktop only); a single group shows no heading. */
function groupItems(items: readonly NavItem[]) {
  const groups = NAV_GROUPS.map((g) => ({ label: g.label, items: items.filter((i) => g.hrefs.includes(i.href)) })).filter((g) => g.items.length > 0);
  return groups.length > 1 ? groups : groups.map((g) => ({ ...g, label: null }));
}

/** The nav item for this page: the longest href the path is under (so /meetings/tracker is Tracker, not Meetings). */
export function activeHref(pathname: string): string | null {
  const under = [...ALL_ITEMS, REPORTING_ITEM].filter((i) => (i.href === "/" ? pathname === "/" : pathname === i.href || pathname.startsWith(`${i.href}/`)));
  return under.sort((a, b) => b.href.length - a.href.length)[0]?.href ?? null;
}

export const isMeetingPage = (pathname: string) => /^\/meetings\/(leadership|stc-dm|bcs-dm|bcs-gm|maintenance)\/?$/.test(pathname);

export function Sidebar({
  footer,
  mode = "full",
  passwordLink = false,
  bell,
  showReporting = false,
  loadMeetings = myMeetingsAction,
}: {
  footer?: ReactNode;
  mode?: "full" | "managers" | "pending";
  passwordLink?: boolean;
  /** The notifications bell (signed-in and fixture viewers only). */
  bell?: ReactNode;
  showReporting?: boolean;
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
  return (
    <aside className="glass sticky top-6 m-6 mr-0 box-border flex max-h-[calc(100vh-48px)] flex-[0_0_224px] flex-col gap-5 overflow-y-auto px-3.5 py-5 print:hidden max-[847px]:static max-[847px]:m-3 max-[847px]:mb-0 max-[847px]:max-h-none max-[847px]:w-[calc(100%-24px)] max-[847px]:flex-none max-[847px]:gap-3 max-[847px]:py-4">
      <div className="flex items-center justify-between gap-2">
        {/* The LH mark is drawn with ::before so the link's text stays "JB & Associates Leadership Hub". */}
        <Link
          href="/"
          className="flex items-center gap-2.5 rounded-xl px-2 py-1 before:inline-flex before:size-9 before:shrink-0 before:items-center before:justify-center before:rounded-[10px] before:bg-ink before:text-[15px] before:font-bold before:text-gold-head before:content-['LH'] focus-visible:outline-2 focus-visible:outline-bronze"
        >
          <span className="leading-[1.15]">
            <span className="block text-xs font-medium text-muted">JB &amp; Associates</span>
            <span className="block text-[15px] font-bold tracking-tight">Leadership Hub</span>
          </span>
        </Link>
        {/* The bell is styled for the dark meeting bar; on the light glass rail it takes ink (it is a button). */}
        {bell && <span className="inline-flex [&>a]:text-ink [&>a:hover]:text-bronze-deep [&>button]:text-ink [&>button:hover]:text-bronze-deep">{bell}</span>}
      </div>
      <nav aria-label="Primary" className="flex flex-col gap-4 text-sm max-[847px]:flex-row max-[847px]:flex-wrap max-[847px]:gap-0.5">
        {groupItems(navItems(mode, showReporting)).map((group) => (
          <div key={group.label ?? "nav"} className="flex flex-col gap-0.5 max-[847px]:contents">
            {group.label && (
              <div aria-hidden className="px-3 pb-1 text-[11px] font-semibold tracking-[0.14em] text-muted uppercase max-[847px]:hidden">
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
                    "flex min-h-11 items-center rounded-xl px-3 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-bronze",
                    item.sub && "ml-4",
                    active ? "bg-ink/90 font-semibold text-gold-head" : "font-medium text-ink hover:bg-white/60",
                  )}
                >
                  {item.label}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
      <div className="mt-auto flex flex-col gap-2 border-t border-line/50 pt-4 empty:hidden max-[847px]:flex-row max-[847px]:flex-wrap max-[847px]:pt-3">
        {footer}
        {/* The very last thing on the rail. Meetings-only people get no way out of /meetings, so no switcher for them. */}
        {mode === "full" && <AppSwitchMenu />}
      </div>
      {flyoutLeft !== null && <MeetingsFlyout left={flyoutLeft} top={flyout?.top} load={loadMeetings} onClose={closeFlyout} />}
    </aside>
  );
}
