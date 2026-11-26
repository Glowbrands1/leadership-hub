"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { Badge, Card, EmptyState } from "@/components/ui";
import { SOURCE_LABELS, type CalendarEvent, type CalendarView as View } from "@/lib/calendar/types";

/** How often an open calendar reads every source again (docs/calendar-design.md §3c). */
export const REFRESH_MS = 120_000;

const KIND_LABEL: Record<CalendarEvent["kind"], string> = {
  meeting: "L10",
  "form-follow-up": "Follow-up",
  "hr-approval": "HR approval",
  "google-reviews": "Google Reviews",
};

/** "09:30" -> "9:30 AM". */
export function clockLabel(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** "2026-12-01" -> "Tuesday, Dec 1". */
export function dayLabel(iso: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long", month: "short", day: "numeric" }).format(new Date(`${iso}T12:00:00Z`));
}

function EventRow({ e }: { e: CalendarEvent }) {
  const when = e.startTime ? `${clockLabel(e.startTime)} CT${e.minutes ? ` · ${e.minutes} min` : ""}` : e.kind === "meeting" ? "Time not set" : "All day";
  const external = e.href.startsWith("https://");
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
      <span className="w-36 shrink-0 font-mono text-xs text-muted tabular-nums">{when}</span>
      <span className="min-w-0 flex-1">
        {external ? (
          <a href={e.href} className="font-semibold underline-offset-2 hover:underline" rel="noopener noreferrer">
            {e.title}
          </a>
        ) : (
          <Link href={e.href} className="font-semibold underline-offset-2 hover:underline">
            {e.title}
          </Link>
        )}
        {e.location ? <span className="text-muted"> · {e.location}</span> : null}
      </span>
      <span className="flex items-center gap-2 text-xs text-muted">
        {KIND_LABEL[e.kind]}
        {e.source !== "leadership-hub" ? <span>· {SOURCE_LABELS[e.source]}</span> : null}
        {e.status === "overdue" ? <Badge tone="bad">Overdue</Badge> : e.status === "due" ? <Badge tone="warn">Due today</Badge> : null}
      </span>
    </li>
  );
}

export function CalendarView({ view, today }: { view: View; today: string }) {
  const router = useRouter();
  useEffect(() => {
    const refresh = () => router.refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    const onFocus = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [router]);

  const days = [...new Set(view.events.map((e) => e.date))];
  return (
    <div className="grid gap-4">
      {view.notes.map((n) => (
        <p key={n} role="status" className="m-0 rounded-md bg-warn px-3 py-2 text-sm text-warn-ink">
          {n}
        </p>
      ))}
      {days.length === 0 ? (
        <EmptyState>Nothing on your calendar from {dayLabel(view.from)} to {dayLabel(view.to)}.</EmptyState>
      ) : (
        days.map((d) => (
          <Card key={d} aria-label={dayLabel(d)}>
            <h2 className="m-0 text-sm font-bold">
              {dayLabel(d)}
              {d === today ? <span className="ml-2 text-xs font-normal text-muted">Today</span> : null}
            </h2>
            <ul className="m-0 list-none divide-y divide-ink/10 p-0">
              {view.events.filter((e) => e.date === d).map((e) => (
                <EventRow key={e.id} e={e} />
              ))}
            </ul>
          </Card>
        ))
      )}
      <p className="m-0 text-xs text-muted">Times are Central. Time-off requests are not shown here.</p>
    </div>
  );
}
