"use client";

import Link from "next/link";
import { cx } from "@/components/ui";

const TABS = [
  { id: "links", href: "/admin/brain", label: "Connector links" },
  { id: "approvals", href: "/admin/brain/approvals", label: "Approvals" },
] as const;

/** Two pages styled as the Hub's pill tabs. */
export function BrainTabs({ current }: { current: (typeof TABS)[number]["id"] }) {
  return (
    <nav aria-label="Company Brain" className="glass inline-flex gap-1 rounded-full p-1.5">
      {TABS.map((t) => (
        <Link
          key={t.id}
          href={t.href}
          aria-current={t.id === current ? "page" : undefined}
          className={cx(
            "inline-flex min-h-11 items-center rounded-full px-4 text-sm font-semibold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bronze",
            t.id === current ? "bg-ink/90 text-gold-head" : "text-ink hover:bg-white/70",
          )}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
