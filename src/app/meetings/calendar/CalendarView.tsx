"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Badge, Card, cx } from "@/components/ui";
import { monthGrid, monthOf, shiftMonth } from "@/lib/calendar/range";
import { VISIBILITY_LABEL, type ReminderInput, type ReminderSaveResult } from "@/lib/calendar/reminders";
import { KINDS, SOURCE_LABELS, type CalendarEvent, type CalendarKind, type CalendarView as View } from "@/lib/calendar/types";
import { noDaySet, scheduleLabel, type MeetingDetails, type OccurrenceInput, type ScheduleInput, type ScheduleSaveResult } from "@/lib/calendar/schedules";
import { deleteReminderAction, saveOccurrenceAction, saveReminderAction, saveScheduleAction } from "./actions";
import { MeetingPanel } from "./MeetingPanel";
import { NOT_ATTENDEE } from "@/lib/meetings/access";
import { NewEvent } from "./NewEvent";

/** How often an open calendar reads every source again (docs/calendar-design.md §3c). */
export const REFRESH_MS = 120_000;
/** Events written out in a day cell before the rest collapse into counts per type (a busy day stays readable). */
export const SHOWN_PER_DAY = 2;

const KIND: Record<CalendarKind, { label: string; plural: string; dot: string }> = {
  meeting: { label: "Meetings", plural: "meetings", dot: "bg-[#6d5bd0]" },
  "form-follow-up": { label: "Form follow-ups", plural: "follow-ups", dot: "bg-[#c4453c]" },
  "hr-approval": { label: "HR approvals", plural: "approvals", dot: "bg-[#c98a12]" },
  "google-reviews": { label: "Review reminders", plural: "review checks", dot: "bg-[#2f8f5b]" },
  reminder: { label: "Reminders", plural: "reminders", dot: "bg-[#2f6fd0]" },
  holiday: { label: "Holidays", plural: "holidays", dot: "bg-[#d0679a]" },
};
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "09:30" -> "9:30 AM". */
export function clockLabel(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** "2026-12-01" -> "Tuesday, Dec 1". */
export function dayLabel(iso: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long", month: "short", day: "numeric" }).format(new Date(`${iso}T12:00:00Z`));
}

/** "2026-11" -> "November 2026". */
export function monthLabel(month: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", year: "numeric" }).format(new Date(`${month}-15T12:00:00Z`));
}

/** What a day cell shows: the first few events, then the rest counted per type ("+3 follow-ups"). */
export function cellSummary(events: CalendarEvent[], shown = SHOWN_PER_DAY): { shown: CalendarEvent[]; more: { kind: CalendarKind; count: number }[] } {
  const rest = events.slice(shown);
  const more = KINDS.map((kind) => ({ kind, count: rest.filter((e) => e.kind === kind).length })).filter((m) => m.count > 0);
  return { shown: events.slice(0, shown), more };
}

/**
 * A day's events in a small pop-up beside its cell (the owner, 27 Nov 2026, on a busy day that read "+1 meeting · +1
 * follow-up · +1 approval": "when i click can i have a small pop up or if i hover pls all apps"). Hovering a day shows it;
 * clicking keeps it open until ✕, Escape or a click elsewhere. It holds the same rows as the day below, so a meeting,
 * follow-up or reminder opens from it too. Ask Sunny and Ask Bubbles have the same pop-up.
 */
export const PEEK_DELAY_MS = 250;
const PEEK_CLOSE_MS = 150;
export type DayAnchor = { top: number; bottom: number; left: number; right: number };
type Peek = { day: string; at: DayAnchor; pinned: boolean };

/** Where the pop-up goes: under the day, or above it when it would run off the bottom, and always inside the window. */
export function placePopover(at: DayAnchor, size: { width: number; height: number }, win: { width: number; height: number }, gap = 4, margin = 8): { top: number; left: number } {
  const left = at.left + size.width <= win.width - margin ? at.left : Math.max(margin, Math.min(at.right, win.width - margin) - size.width);
  const below = at.bottom + gap;
  const above = at.top - gap - size.height;
  const top = below + size.height <= win.height - margin ? below : above >= margin ? above : Math.max(margin, win.height - margin - size.height);
  return { top, left };
}

function DayPopover({ peek, onClose, onHover, children }: { peek: Peek; onClose: () => void; onHover: (inside: boolean) => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { top, left } = placePopover(peek.at, { width: el.offsetWidth, height: el.offsetHeight }, { width: window.innerWidth, height: window.innerHeight });
    el.style.top = `${top}px`;
    el.style.left = `${left}px`;
    el.style.visibility = "visible";
  }, [peek]);
  useEffect(() => {
    const inside = (t: EventTarget | null) => t instanceof Node && Boolean(ref.current?.contains(t));
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    // A click on a day belongs to that day (it moves or closes the pop-up); anywhere else closes it.
    const onDown = (e: MouseEvent) => !inside(e.target) && !(e.target instanceof Element && e.target.closest("[data-calendar-day]")) && onClose();
    const onScroll = (e: Event) => !inside(e.target) && onClose();
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onClose);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onClose);
    };
  }, [onClose]);
  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-label={`${dayLabel(peek.day)}: everything on this day`}
      onMouseEnter={() => onHover(true)}
      onMouseLeave={() => onHover(false)}
      style={{ position: "fixed", top: 0, left: 0, visibility: "hidden" }}
      className="z-[60] max-h-[60vh] w-[26rem] max-w-[calc(100vw-1rem)] overflow-auto rounded-lg border border-ink/20 bg-white p-3 text-left shadow-xl"
    >
      <div className="flex items-start gap-2">
        <h3 className="m-0 flex-1 text-sm font-bold">{dayLabel(peek.day)}</h3>
        <button type="button" onClick={onClose} className="rounded px-2 py-0.5 text-sm" aria-label="Close day pop-up">
          ✕
        </button>
      </div>
      {children}
    </div>,
    document.body,
  );
}

function EventLink({ e, className }: { e: CalendarEvent; className?: string }) {
  return e.href.startsWith("https://") ? (
    <a href={e.href} className={className} rel="noopener noreferrer">
      {e.title}
    </a>
  ) : (
    <Link href={e.href} className={className}>
      {e.title}
    </Link>
  );
}

function EventRow({
  e,
  onDelete,
  onMeeting,
  hasDetails,
  onEditTime,
  onNotAttendee,
}: {
  e: CalendarEvent;
  onDelete?: (e: CalendarEvent) => void;
  onMeeting?: (key: string, date?: string) => void;
  hasDetails?: (key: string) => boolean;
  /** Click a meeting's time to change it, every week or only this date (the owner, 27 Nov 2026). */
  onEditTime?: (key: string, date: string) => void;
  /** A meeting the person does not attend: opening it says only "You are not an attendee of this meeting". */
  onNotAttendee?: () => void;
}) {
  const when = e.startTime ? `${clockLabel(e.startTime)} CT${e.minutes ? ` · ${e.minutes} min` : ""}` : e.kind === "meeting" ? "Time not set" : "All day";
  const editable = e.kind === "meeting" && e.meetingKey && onEditTime && hasDetails?.(e.meetingKey);
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
      <span aria-hidden className={cx("size-2 shrink-0 rounded-full", KIND[e.kind].dot)} />
      {editable ? (
        <button
          type="button"
          onClick={() => onEditTime!(e.meetingKey!, e.date)}
          className="w-32 shrink-0 text-left font-mono text-xs text-muted tabular-nums underline decoration-dotted underline-offset-2"
          aria-label={`${e.title} on ${e.date}: edit time (${when})`}
        >
          {when}
          {e.oneOff ? " · this date" : ""}
        </button>
      ) : (
        <span className="w-32 shrink-0 font-mono text-xs text-muted tabular-nums">{when}</span>
      )}
      <span className="min-w-0 flex-1">
        {e.kind === "reminder" || e.kind === "holiday" ? (
          <span className="font-semibold">{e.title}</span>
        ) : e.kind === "meeting" && e.attending === false && onNotAttendee ? (
          <button type="button" onClick={onNotAttendee} className="font-semibold underline-offset-2 hover:underline" aria-label={`${e.title}: details`}>
            {e.title}
          </button>
        ) : e.kind === "meeting" && e.meetingKey && onMeeting && hasDetails?.(e.meetingKey) ? (
          <button type="button" onClick={() => onMeeting(e.meetingKey!, e.date)} className="font-semibold underline-offset-2 hover:underline" aria-label={`${e.title}: details`}>
            {e.title}
          </button>
        ) : (
          <EventLink e={e} className="font-semibold underline-offset-2 hover:underline" />
        )}
        {e.location ? <span className="text-muted"> · {e.location}</span> : null}
        {e.kind === "reminder" ? <span className="text-muted"> · {e.by ? `from ${e.by}` : VISIBILITY_LABEL[e.visibility ?? "only_me"]}</span> : null}
      </span>
      <span className="flex items-center gap-2 text-xs text-muted">
        {e.source !== "leadership-hub" ? <span>{SOURCE_LABELS[e.source]}</span> : null}
        {e.status === "overdue" ? <Badge tone="bad">Overdue</Badge> : e.status === "due" ? <Badge tone="warn">Due today</Badge> : null}
        {onDelete && e.kind === "reminder" && e.mine && e.reminderId && e.source === "leadership-hub" ? (
          <button type="button" className="rounded px-1.5 py-0.5 text-xs underline" onClick={() => onDelete(e)} aria-label={`Delete reminder ${e.title}`}>
            Delete
          </button>
        ) : null}
      </span>
    </li>
  );
}

export function CalendarView({
  view,
  month,
  today,
  meetings = [],
  canEditSchedules = false,
  save = saveReminderAction,
  remove = deleteReminderAction,
  saveSchedule = saveScheduleAction,
  saveOccurrence = saveOccurrenceAction,
  onMonth,
  onRefresh,
}: {
  view: View;
  month: string;
  today: string;
  /** Every L10 this person may open, with its schedule and attendees (the meeting panel and "No day set"). */
  meetings?: MeetingDetails[];
  /** A meeting's attendees and hub admins may change its time (every listed meeting, for the person who sees it). */
  canEditSchedules?: boolean;
  /** Server Functions; tests pass their own. */
  save?: (input: ReminderInput) => Promise<ReminderSaveResult>;
  remove?: (id: string) => Promise<{ ok: boolean }>;
  saveSchedule?: (input: ScheduleInput) => Promise<ScheduleSaveResult>;
  saveOccurrence?: (input: OccurrenceInput) => Promise<ScheduleSaveResult>;
  /**
   * The Calendar panel (CalendarPanel.tsx) moves between months and reloads in place: with these, the month buttons and
   * every reload call them instead of changing the page's address. The Calendar page leaves them out.
   */
  onMonth?: (month: string) => void;
  onRefresh?: () => void;
}) {
  const router = useRouter();
  const reload = useCallback(() => (onRefresh ? onRefresh() : router.refresh()), [onRefresh, router]);
  const goMonth = (m: string) => (onMonth ? onMonth(m) : router.push(`?month=${m}`));
  const [openMeeting, setOpenMeeting] = useState<string | null>(null);
  // A meeting the person does not attend, opened: the owner's words and nothing else (20261218120000).
  const [notAttendee, setNotAttendee] = useState(false);
  // The occurrence the panel was opened from (a day's meeting), and whether it opens straight into the time editor.
  const [openDate, setOpenDate] = useState<string | null>(null);
  const [editOnOpen, setEditOnOpen] = useState(false);
  // Each open is a fresh panel, so clicking the same time again reopens its editor.
  const [opens, setOpens] = useState(0);
  const meetingByKey = useMemo(() => new Map(meetings.map((m) => [m.key, m])), [meetings]);
  const opened = openMeeting ? meetingByKey.get(openMeeting) : undefined;
  // A meeting event opens its panel only when its details were read; otherwise it stays a link to the meeting.
  const onMeeting = (key: string, date?: string) => {
    setOpenDate(date ?? null);
    setEditOnOpen(false);
    setOpenMeeting(key);
    setOpens((n) => n + 1);
  };
  const onEditTime = (key: string, date: string) => {
    setOpenDate(date);
    setEditOnOpen(true);
    setOpenMeeting(key);
    setOpens((n) => n + 1);
  };
  const hasDetails = (key: string) => meetingByKey.has(key);
  const unscheduled = noDaySet(meetings);
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set());
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const onDelete = async (e: CalendarEvent) => {
    if (!e.reminderId || !window.confirm(`Delete the reminder "${e.title}"?`)) return;
    setDeleteError(null);
    const r = await remove(e.reminderId);
    if (!r.ok) return setDeleteError("The reminder couldn't be deleted just now. Try again in a minute.");
    setRemoved((s) => new Set(s).add(e.id));
    reload();
  };
  useEffect(() => {
    const timer = setInterval(reload, REFRESH_MS);
    const onFocus = () => document.visibilityState === "visible" && reload();
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [reload]);

  const [hidden, setHidden] = useState<ReadonlySet<CalendarKind>>(new Set());
  const [picked, setPicked] = useState<string | null>(monthOf(today) === month ? today : null);
  const { days } = monthGrid(month);
  const visible = useMemo(() => view.events.filter((e) => !hidden.has(e.kind) && !removed.has(e.id)), [view.events, hidden, removed]);
  const byDay = useMemo(() => {
    const m = new Map<string, CalendarEvent[]>();
    for (const e of visible) m.set(e.date, [...(m.get(e.date) ?? []), e]);
    return m;
  }, [visible]);
  const counts = useMemo(() => Object.fromEntries(KINDS.map((k) => [k, view.events.filter((e) => e.kind === k && monthOf(e.date) === month).length])) as Record<CalendarKind, number>, [view.events, month]);
  const toggle = (k: CalendarKind) =>
    setHidden((h) => {
      const next = new Set(h);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  const pickedEvents = picked ? (byDay.get(picked) ?? []) : [];

  // The day pop-up: hovering a day opens it after a moment; clicking keeps it open (DayPopover).
  const [peek, setPeek] = useState<Peek | null>(null);
  const peekTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stopPeekTimer = () => {
    if (peekTimer.current) clearTimeout(peekTimer.current);
    peekTimer.current = null;
  };
  const closePeek = useCallback(() => {
    if (peekTimer.current) clearTimeout(peekTimer.current);
    peekTimer.current = null;
    setPeek(null);
  }, []);
  useEffect(() => () => void (peekTimer.current && clearTimeout(peekTimer.current)), []);
  const anchorOf = (el: HTMLElement): DayAnchor => {
    const r = el.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
  };
  const laterClosePeek = () => {
    stopPeekTimer();
    peekTimer.current = setTimeout(() => setPeek(null), PEEK_CLOSE_MS);
  };
  const hoverDay = (el: HTMLElement, d: string) => {
    if (peek?.pinned) return;
    if (!byDay.get(d)?.length) return laterClosePeek();
    stopPeekTimer();
    // Already showing a day: follow the pointer straight away.
    peekTimer.current = setTimeout(() => el.isConnected && setPeek({ day: d, at: anchorOf(el), pinned: false }), peek ? 0 : PEEK_DELAY_MS);
  };
  const leaveDay = () => {
    if (!peek?.pinned) laterClosePeek();
  };
  const clickDay = (el: HTMLElement, d: string) => {
    setPicked(d);
    stopPeekTimer();
    if (!byDay.get(d)?.length || (peek?.pinned && peek.day === d)) return setPeek(null);
    setPeek({ day: d, at: anchorOf(el), pinned: true });
  };
  const hoverPopover = (inside: boolean) => {
    if (peek?.pinned) return;
    if (inside) stopPeekTimer();
    else laterClosePeek();
  };
  const peekEvents = peek ? (byDay.get(peek.day) ?? []) : [];
  // The meeting panel opens under the month: bring it into view when it was opened from the pop-up.
  const panelRef = useRef<HTMLDivElement>(null);
  const scrollToPanel = useRef(false);
  useEffect(() => {
    if (!scrollToPanel.current) return;
    scrollToPanel.current = false;
    panelRef.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, [opens]);
  const fromPeek = () => {
    closePeek();
    scrollToPanel.current = true;
  };
  const monthDays = [...byDay.keys()].filter((d) => monthOf(d) === month).sort();

  return (
    <div className="grid gap-4">
      {deleteError ? (
        <p role="alert" className="m-0 rounded-md bg-warn px-3 py-2 text-sm text-warn-ink">
          {deleteError}
        </p>
      ) : null}
      {view.notes.map((n) => (
        <p key={n} role="status" className="m-0 rounded-md bg-warn px-3 py-2 text-sm text-warn-ink">
          {n}
        </p>
      ))}

      <div className="flex flex-wrap items-center gap-2">
        {onMonth ? (
          <>
            <button type="button" onClick={() => goMonth(shiftMonth(month, -1))} aria-label="Previous month" className="rounded-md border border-ink/15 px-3 py-1.5 text-sm">
              ‹
            </button>
            <h2 className="m-0 min-w-44 text-center text-lg font-bold">{monthLabel(month)}</h2>
            <button type="button" onClick={() => goMonth(shiftMonth(month, 1))} aria-label="Next month" className="rounded-md border border-ink/15 px-3 py-1.5 text-sm">
              ›
            </button>
            <button type="button" onClick={() => goMonth(monthOf(today))} className="rounded-md px-3 py-1.5 text-sm font-semibold">
              Today
            </button>
          </>
        ) : (
          <>
            <Link href={`?month=${shiftMonth(month, -1)}`} aria-label="Previous month" className="rounded-md border border-ink/15 px-3 py-1.5 text-sm">
              ‹
            </Link>
            <h2 className="m-0 min-w-44 text-center text-lg font-bold">{monthLabel(month)}</h2>
            <Link href={`?month=${shiftMonth(month, 1)}`} aria-label="Next month" className="rounded-md border border-ink/15 px-3 py-1.5 text-sm">
              ›
            </Link>
            <Link href={`?month=${monthOf(today)}`} className="rounded-md px-3 py-1.5 text-sm font-semibold">
              Today
            </Link>
          </>
        )}
        <NewEvent
          today={today}
          save={save}
          onSaved={(d) => {
            setPicked(d);
            if (monthOf(d) !== month) goMonth(monthOf(d));
            else reload();
          }}
        />
        <div role="group" aria-label="Show event types" className="flex flex-wrap gap-2 sm:ml-auto">
          {KINDS.map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={!hidden.has(k)}
              onClick={() => toggle(k)}
              className={cx("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs", hidden.has(k) ? "border-ink/10 text-muted line-through" : "border-ink/20")}
            >
              <span aria-hidden className={cx("size-2 rounded-full", KIND[k].dot)} />
              {KIND[k].label}
              <span className="font-mono tabular-nums text-muted">{counts[k]}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Month grid (tablet and up). */}
      <div className="hidden overflow-hidden rounded-lg border border-ink/10 md:block">
        <div className="grid grid-cols-7 border-b border-ink/10 text-xs text-muted">
          {WEEKDAYS.map((d) => (
            <div key={d} className="px-2 py-1.5">
              {d}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7">
          {days.map((d) => {
            const events = byDay.get(d) ?? [];
            const { shown, more } = cellSummary(events);
            const outside = monthOf(d) !== month;
            return (
              <button
                key={d}
                type="button"
                data-calendar-day={d}
                onClick={(ev) => clickDay(ev.currentTarget, d)}
                onMouseEnter={(ev) => hoverDay(ev.currentTarget, d)}
                onMouseLeave={leaveDay}
                aria-label={`${dayLabel(d)}: ${events.length} ${events.length === 1 ? "event" : "events"}`}
                aria-pressed={picked === d}
                className={cx(
                  "grid min-h-24 content-start gap-0.5 border-r border-b border-ink/10 p-1.5 text-left text-xs [&:nth-child(7n)]:border-r-0",
                  outside && "text-muted opacity-60",
                  picked === d && "bg-sunny",
                )}
              >
                <span className={cx("font-mono tabular-nums", d === today && "font-bold text-bronze-deep")}>
                  {Number(d.slice(8))}
                  {d === today ? " Today" : ""}
                </span>
                {shown.map((e) => (
                  <span key={e.id} className="flex min-w-0 items-center gap-1">
                    <span aria-hidden className={cx("size-1.5 shrink-0 rounded-full", KIND[e.kind].dot)} />
                    <span className="truncate">
                      {e.startTime ? `${clockLabel(e.startTime).replace(":00", "")} ` : ""}
                      {e.title}
                    </span>
                  </span>
                ))}
                {more.map((m) => (
                  <span key={m.kind} className="text-muted">
                    +{m.count} {m.count === 1 ? KIND[m.kind].plural.replace(/s$/, "") : KIND[m.kind].plural}
                  </span>
                ))}
              </button>
            );
          })}
        </div>
      </div>

      {peek && days.includes(peek.day) ? (
        <DayPopover peek={peek} onClose={closePeek} onHover={hoverPopover}>
          {peekEvents.length ? (
            <ul className="m-0 list-none divide-y divide-ink/10 p-0 text-sm">
              {peekEvents.map((e) => (
                <EventRow
                  key={e.id}
                  e={e}
                  onDelete={onDelete}
                  onMeeting={(key, date) => {
                    fromPeek();
                    onMeeting(key, date);
                  }}
                  hasDetails={hasDetails}
                  onEditTime={
                    canEditSchedules
                      ? (key, date) => {
                          fromPeek();
                          onEditTime(key, date);
                        }
                      : undefined
                  }
                  onNotAttendee={() => {
                    closePeek();
                    setNotAttendee(true);
                  }}
                />
              ))}
            </ul>
          ) : (
            <p className="m-0 mt-2 text-sm text-muted">Nothing on this day.</p>
          )}
        </DayPopover>
      ) : null}

      {/* The picked day in full (tablet and up), or the whole month as a list (phones). */}
      {picked ? (
        <Card aria-label={dayLabel(picked)} className="hidden md:block">
          <h2 className="m-0 text-sm font-bold">{dayLabel(picked)}</h2>
          {pickedEvents.length ? (
            <ul className="m-0 list-none divide-y divide-ink/10 p-0">
              {pickedEvents.map((e) => (
                <EventRow key={e.id} e={e} onDelete={onDelete} onMeeting={onMeeting} hasDetails={hasDetails} onEditTime={canEditSchedules ? onEditTime : undefined} onNotAttendee={() => setNotAttendee(true)} />
              ))}
            </ul>
          ) : (
            <p className="m-0 mt-2 text-sm text-muted">Nothing on this day.</p>
          )}
        </Card>
      ) : null}
      <div className="grid gap-3 md:hidden">
        {monthDays.length === 0 ? <p className="m-0 text-sm text-muted">Nothing on your calendar in {monthLabel(month)}.</p> : null}
        {monthDays.map((d) => (
          <Card key={d}>
            <h2 className="m-0 text-sm font-bold">
              {dayLabel(d)}
              {d === today ? <span className="ml-2 text-xs font-normal text-muted">Today</span> : null}
            </h2>
            <ul className="m-0 list-none divide-y divide-ink/10 p-0">
              {(byDay.get(d) ?? []).map((e) => (
                <EventRow key={e.id} e={e} onDelete={onDelete} onMeeting={onMeeting} hasDetails={hasDetails} onEditTime={canEditSchedules ? onEditTime : undefined} onNotAttendee={() => setNotAttendee(true)} />
              ))}
            </ul>
          </Card>
        ))}
      </div>

      {notAttendee ? (
        <Card role="alert" aria-label="Not an attendee">
          <div className="flex items-start gap-2">
            <p className="m-0 flex-1 text-sm font-semibold">{NOT_ATTENDEE}</p>
            <button type="button" onClick={() => setNotAttendee(false)} className="rounded px-2 py-1 text-sm" aria-label="Close">
              ✕
            </button>
          </div>
        </Card>
      ) : null}

      {opened ? (
        <div ref={panelRef}>
          <MeetingPanel
            key={opens}
            meeting={opened}
            date={openDate}
            startEditing={editOnOpen}
            canEdit={canEditSchedules}
            save={saveSchedule}
            saveOccurrence={saveOccurrence}
            onSaved={() => reload()}
            onClose={() => setOpenMeeting(null)}
          />
        </div>
      ) : null}

      {unscheduled.length ? (
        <Card aria-label="No day set">
          <h2 className="m-0 text-sm font-bold">No day set</h2>
          <p className="m-0 mt-1 text-xs text-muted">
            These L10s are not on the calendar until their day is set.{canEditSchedules ? " Open one to set it." : ""}
          </p>
          <ul className="m-0 mt-2 list-none divide-y divide-ink/10 p-0">
            {unscheduled.map((m) => (
              <li key={m.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                <button type="button" onClick={() => onMeeting(m.key)} className="font-semibold underline-offset-2 hover:underline" aria-label={`${m.name}: details`}>
                  {m.name}
                </button>
                <span className="text-muted">
                  {scheduleLabel(m)}
                  {" · "}{m.attendees.length} {m.attendees.length === 1 ? "attendee" : "attendees"}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <p className="m-0 text-xs text-muted">Times are Central. Hover over or click a day to see everything on it. Time-off requests are not shown here.</p>
    </div>
  );
}
