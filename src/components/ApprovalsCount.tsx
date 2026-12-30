"use client";

import { useEffect, useState } from "react";
import { APPROVALS_EVENT } from "@/lib/brain/approvals";

/**
 * How many Company Brain suggestions are waiting, in the sidebar. Asked for after the page is up, so a slow brain never
 * holds up the menu; nothing is shown while it is unknown. Asked again on coming back to the tab, at most once a minute.
 */
export function ApprovalsCount() {
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    let last = 0;
    let gone = false;
    const load = async () => {
      if (document.visibilityState === "hidden" || Date.now() - last < 60_000) return;
      last = Date.now();
      try {
        const res = await fetch("/admin/brain/approvals/count", { cache: "no-store" });
        const n = res.ok ? (await res.json()).count : null;
        if (!gone) setCount(typeof n === "number" ? n : null);
      } catch {
        /* unknown: no badge */
      }
    };
    const told = (e: Event) => {
      last = Date.now();
      setCount((e as CustomEvent<number>).detail);
    };
    void load();
    document.addEventListener("visibilitychange", load);
    window.addEventListener(APPROVALS_EVENT, told);
    return () => {
      gone = true;
      document.removeEventListener("visibilitychange", load);
      window.removeEventListener(APPROVALS_EVENT, told);
    };
  }, []);
  return count ? <span className="ml-auto rounded-full bg-gold px-2 py-0.5 text-xs font-bold text-ink tabular-nums">{count}</span> : null;
}
