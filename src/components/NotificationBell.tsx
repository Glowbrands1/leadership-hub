"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { unreadCountAction } from "@/app/notifications/actions";
import { badgeText } from "@/lib/notifications/logic";

/** Other screens tell the bell to refresh at once (for example after "mark all read"). */
export const NOTIFICATIONS_CHANGED = "hub:notifications-changed";

const REFRESH_MS = 60_000;

/**
 * The bell with the unread number. It links to /notifications. The count is refreshed on page load, when the
 * tab regains focus and every 60 seconds (no realtime, as elsewhere); if a refresh fails the last number stays.
 * Its look is for a dark bar (the sidebar and the slim meeting bar).
 */
export function NotificationBell({ className = "", refreshMs = REFRESH_MS, read = unreadCountAction }: { className?: string; refreshMs?: number; read?: () => Promise<number | null> }) {
  const [count, setCount] = useState<number | null>(null);
  const refresh = useCallback(async () => {
    try {
      const n = await read();
      if (typeof n === "number") setCount(n);
    } catch {
      /* keep the last number */
    }
  }, [read]);

  useEffect(() => {
    const first = setTimeout(() => void refresh(), 0);
    const onFocus = () => void refresh();
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const id = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, refreshMs);
    window.addEventListener("focus", onFocus);
    window.addEventListener(NOTIFICATIONS_CHANGED, onFocus);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(first);
      clearInterval(id);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener(NOTIFICATIONS_CHANGED, onFocus);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh, refreshMs]);

  const badge = badgeText(count ?? 0);
  const label = count && count > 0 ? `Notifications, ${count} unread` : "Notifications";
  return (
    <Link
      href="/notifications"
      aria-label={label}
      className={`relative inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-paper transition-colors hover:text-gold-hover ${className}`}
    >
      <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 9a6 6 0 1 1 12 0c0 5 2 6.5 2 6.5H4S6 14 6 9Z" />
        <path d="M10 19a2 2 0 0 0 4 0" />
      </svg>
      {badge && (
        <span aria-hidden="true" data-testid="bell-count" className="absolute right-0.5 top-0.5 min-w-[18px] rounded-full bg-gold px-1 text-center text-[11px] font-bold leading-[18px] text-[#111111]">
          {badge}
        </span>
      )}
    </Link>
  );
}
