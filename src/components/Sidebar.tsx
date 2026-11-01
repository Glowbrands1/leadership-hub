"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { AppSwitcher } from "./AppSwitcher";
import { cx } from "./ui";

export const NAV_ITEMS = [
  { href: "/", label: "Home" },
  { href: "/meetings", label: "Meetings" },
  { href: "/business-plan", label: "Business Plan" },
  { href: "/org-chart", label: "Org Chart" },
  { href: "/salon", label: "Salon Details" },
  { href: "/leases", label: "Leases" },
  { href: "/financials", label: "Financials" },
] as const;

// Ask Sunny / Ask Bubbles are separate apps. Link out only when a URL is
// configured for this deployment; otherwise open the Home assistant panel.
const ASK_SUNNY_URL = process.env.NEXT_PUBLIC_ASK_SUNNY_URL;
const ASK_BUBBLES_URL = process.env.NEXT_PUBLIC_ASK_BUBBLES_URL;

function AssistantLink({ url, assistant, className, children }: { url?: string; assistant: string; className: string; children: string }) {
  if (url) {
    return (
      <a href={url} target="_blank" rel="noopener noreferrer" className={className}>
        {children}
      </a>
    );
  }
  return (
    <Link href={`/?assistant=${assistant}#assistant`} className={className}>
      {children}
    </Link>
  );
}

/**
 * `mode` "managers" is for meetings-only people: just Meetings, no assistants. "pending" is the
 * brand alone, shown for a moment while the person's roles load.
 */
const navItems = (mode: "full" | "managers" | "pending") =>
  mode === "managers" ? NAV_ITEMS.filter((i) => i.href === "/meetings") : mode === "pending" ? [] : NAV_ITEMS;

/** /meetings/<one of the five meetings>, not the picker, recaps or org chart. */
export const isMeetingPage = (pathname: string) => /^\/meetings\/(leadership|stc-dm|bcs-dm|bcs-gm|maintenance)\/?$/.test(pathname);

export function Sidebar({ footer, mode = "full", passwordLink = false, bell }: { footer?: ReactNode; mode?: "full" | "managers" | "pending"; passwordLink?: boolean; /** The notifications bell (signed-in and fixture viewers only). */ bell?: ReactNode }) {
  const pathname = usePathname();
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
          <AppSwitcher variant="bar" />
          {bell}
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
    <aside className="box-border flex flex-[0_0_248px] print:hidden flex-col gap-5 bg-ink px-3.5 py-5 text-paper max-[847px]:basis-full max-[847px]:gap-3">
      <div className="flex items-center justify-between gap-2">
        <Link href="/" className="flex items-center gap-2.5 px-2 py-1 text-[17px] font-bold">
          <span className="leading-[1.2]">
            <span className="text-gold">JB &amp; Associates</span>
            <br />
            Leadership Hub
          </span>
        </Link>
        {bell}
      </div>
      {/* Meetings-only people get no way out of /meetings, so no switcher for them. */}
      {mode === "full" && <AppSwitcher />}
      <nav aria-label="Primary" className="flex flex-col gap-0.5 text-sm max-[847px]:flex-row max-[847px]:flex-wrap">
        {navItems(mode).map((item) => {
          const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cx(
                "flex min-h-11 items-center rounded-lg px-3 transition-colors hover:text-gold-hover",
                active ? "bg-nav-active font-semibold text-white" : "font-medium",
              )}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
      <div className="mt-auto flex flex-col gap-2 max-[847px]:flex-row">
        {mode === "full" && (
          <>
            <AssistantLink
              url={ASK_SUNNY_URL}
              assistant="sunny"
              className="flex min-h-[46px] items-center rounded-lg bg-gold px-3.5 text-sm font-bold text-[#111111] transition hover:brightness-105 max-[847px]:flex-1"
            >
              Ask Sunny
            </AssistantLink>
            <AssistantLink
              url={ASK_BUBBLES_URL}
              assistant="bubbles"
              className="flex min-h-[46px] items-center rounded-lg border border-nav-border px-3.5 text-sm font-semibold transition hover:border-gold-hover hover:text-gold-hover max-[847px]:flex-1"
            >
              Ask Bubbles
            </AssistantLink>
          </>
        )}
        {footer}
      </div>
    </aside>
  );
}
