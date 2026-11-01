"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { cx } from "./ui";

export const NAV_ITEMS = [
  { href: "/", label: "Home" },
  { href: "/l10", label: "L10 Meeting" },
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
const ALL_ITEMS: readonly { href: string; label: string }[] = NAV_ITEMS;
const REPORTING_ITEM = { href: "/reporting", label: "Reporting" };

/** Reporting sits before Financials (they are separate tabs) and appears only when it is switched on for a person allowed to read it. */
const navItems = (mode: "full" | "managers" | "pending", showReporting: boolean): readonly { href: string; label: string }[] =>
  mode === "managers"
    ? ALL_ITEMS.filter((i) => i.href === "/meetings")
    : mode === "pending"
      ? []
      : showReporting
        ? ALL_ITEMS.flatMap((i) => (i.href === "/financials" ? [REPORTING_ITEM, i] : [i]))
        : ALL_ITEMS;

export function Sidebar({ footer, mode = "full", showReporting = false }: { footer?: ReactNode; mode?: "full" | "managers" | "pending"; showReporting?: boolean }) {
  const pathname = usePathname();
  // Signed-out and no-access visitors get the bare page: no navigation to places they cannot open.
  if (pathname === "/login" || pathname === "/no-access") return null;
  return (
    <aside className="box-border flex flex-[0_0_248px] print:hidden flex-col gap-5 bg-ink px-3.5 py-5 text-paper max-[847px]:basis-full max-[847px]:gap-3">
      <Link href="/" className="flex items-center gap-2.5 px-2 py-1 text-[17px] font-bold">
        <span className="leading-[1.2]">
          <span className="text-gold">JB &amp; Associates</span>
          <br />
          Leadership Hub
        </span>
      </Link>
      <nav aria-label="Primary" className="flex flex-col gap-0.5 text-sm max-[847px]:flex-row max-[847px]:flex-wrap">
        {navItems(mode, showReporting).map((item) => {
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
