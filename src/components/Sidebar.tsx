"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx } from "./ui";

export const NAV_ITEMS = [
  { href: "/", label: "Home" },
  { href: "/l10", label: "L10 Meeting" },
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

const NAV_GROUPS = [
  { label: "Overview", items: NAV_ITEMS.slice(0, 3) },
  { label: "Operations", items: NAV_ITEMS.slice(3) },
];

export function Sidebar() {
  const pathname = usePathname();
  return (
    <aside className="glass sticky top-6 m-6 mr-0 box-border flex max-h-[calc(100vh-48px)] flex-[0_0_224px] flex-col gap-5 overflow-y-auto px-3.5 py-5 max-[847px]:static max-[847px]:m-3 max-[847px]:mb-0 max-[847px]:max-h-none max-[847px]:w-[calc(100%-24px)] max-[847px]:flex-none max-[847px]:gap-3 max-[847px]:py-4">
      <Link href="/" className="flex items-center gap-2.5 rounded-xl px-2 py-1 focus-visible:outline-2 focus-visible:outline-bronze">
        <span aria-hidden className="inline-flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-ink text-[15px] font-bold text-gold-head">
          LH
        </span>
        <span className="leading-[1.15]">
          <span className="block text-[15px] font-bold tracking-tight">Leadership Hub</span>
          <span className="block text-xs font-medium text-muted">JB &amp; Associates</span>
        </span>
      </Link>
      <nav aria-label="Primary" className="flex flex-col gap-4 text-sm max-[847px]:flex-row max-[847px]:flex-wrap max-[847px]:gap-0.5">
        {NAV_GROUPS.map((group) => (
          <div key={group.label} className="flex flex-col gap-0.5 max-[847px]:contents">
            <div aria-hidden className="px-3 pb-1 text-[11px] font-semibold tracking-[0.14em] text-muted uppercase max-[847px]:hidden">
              {group.label}
            </div>
            {group.items.map((item) => {
              const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cx(
                    "flex min-h-11 items-center rounded-xl px-3 transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-bronze",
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
      <div className="mt-auto flex flex-col gap-2 border-t border-line/50 pt-4 max-[847px]:flex-row max-[847px]:pt-3">
        <AssistantLink
          url={ASK_SUNNY_URL}
          assistant="sunny"
          className="flex min-h-11 items-center justify-center rounded-xl bg-gold px-3.5 text-sm font-bold text-[#111111] shadow-[inset_0_1px_0_rgb(255_255_255/0.35),0_8px_20px_-10px_rgb(138_106_15/0.7)] transition hover:brightness-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bronze max-[847px]:flex-1"
        >
          Ask Sunny
        </AssistantLink>
        <AssistantLink
          url={ASK_BUBBLES_URL}
          assistant="bubbles"
          className="flex min-h-11 items-center justify-center rounded-xl border border-white/70 bg-white/60 px-3.5 text-sm font-semibold ring-1 ring-white/60 transition hover:bg-white/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bronze max-[847px]:flex-1"
        >
          Ask Bubbles
        </AssistantLink>
      </div>
    </aside>
  );
}
