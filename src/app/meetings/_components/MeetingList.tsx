"use client";

import Link from "next/link";
import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { cx, inputClass } from "@/components/ui";
import { MEMBERS, cadenceLabel, isMeetingKey, pickerEntries } from "@/lib/meetings/config";
import { displayName } from "@/lib/meetings/doc";
import { listedNames, type Additions, type Removals } from "@/lib/meetings/removals";
import type { MeetingInfo } from "@/lib/meetings/types";

/** How many attendee avatars a row shows before "+N". */
export const MAX_AVATARS = 4;

const LockIcon = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="flex-none">
    <rect x="4.5" y="10.5" width="15" height="10" rx="2.5" />
    <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
  </svg>
);

const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((n) => n[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();

/** A meeting's attendees as full names: its member list (public, the same names the cards showed before). */
function attendeesOf(key: string, removed?: string[], added?: string[]): string[] {
  return isMeetingKey(key) ? listedNames(MEMBERS[key].map(displayName), added, removed) : [];
}

interface Row {
  info: MeetingInfo;
  locked: boolean;
  attendees: string[];
}

/**
 * The Meetings panel, laid out like Bloom Growth's (the owner's request, 15 Nov 2026) in the Hub's own look: a search by
 * title or attendee, "My meetings" and (when there are any) "Others" tabs, an A–Z toggle, and one row per meeting with
 * its attendees' initials. The database decides which meetings this person can open; those link to the meeting as
 * before. The others are listed without a link at all (the row words are public text; no meeting data is passed in).
 */
export function MeetingList({
  meetings,
  variant = "page",
  query: outerQuery,
  removals,
  additions,
}: {
  meetings: MeetingInfo[];
  /** People taken off a meeting: not among its attendees. */
  removals?: Removals;
  /** People put on a meeting from the People page. */
  additions?: Additions;
  /**
   * "flyout": the sidebar pop-up's compact list (the owner's feedback, 15 Nov 2026): no card of its own (the pop-up is
   * the card), tighter padding and rows, and the search box lives in the pop-up's header (pass `query`).
   */
  variant?: "page" | "flyout";
  /** The search text when the search box is outside the list (the pop-up's header). */
  query?: string;
}) {
  const [ownQuery, setQuery] = useState("");
  const query = outerQuery ?? ownQuery;
  const compact = variant === "flyout";
  const [tab, setTab] = useState<"mine" | "others">("mine");
  const [az, setAz] = useState(false);
  const ids = useId();
  const rows: Row[] = useMemo(() => pickerEntries(meetings).map(({ info, locked }) => ({ info, locked, attendees: attendeesOf(info.key, removals?.[info.key], additions?.[info.key]) })), [meetings, removals, additions]);
  if (rows.length === 0) return null;

  const q = query.trim().toLowerCase();
  const matches = (r: Row) => !q || r.info.name.toLowerCase().includes(q) || r.attendees.some((a) => a.toLowerCase().includes(q)) || (isMeetingKey(r.info.key) && MEMBERS[r.info.key].some((a) => r.attendees.includes(displayName(a)) && a.toLowerCase().includes(q)));
  const sorted = (list: Row[]) => (az ? [...list].sort((a, b) => a.info.name.localeCompare(b.info.name)) : list);
  const mine = sorted(rows.filter((r) => !r.locked && matches(r)));
  const others = sorted(rows.filter((r) => r.locked && matches(r)));
  const hasOthers = rows.some((r) => r.locked);
  const current = hasOthers && tab === "others" ? "others" : "mine";
  const shown = current === "mine" ? mine : others;
  const title = current === "mine" ? "My meetings" : "Others";

  return (
    <section aria-labelledby={`${ids}-h`} className={compact ? "flex flex-col gap-2 px-4 py-3" : "glass flex flex-col gap-4 rounded-3xl p-5"}>
      {/* The page header (or the pop-up's) already says "Meetings" in large type; this names the panel for screen readers. */}
      <h2 id={`${ids}-h`} className="sr-only">
        Meetings
      </h2>
      {outerQuery === undefined && (
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex-1" />
          <input type="search" aria-label="Search by title or attendee" placeholder="Search by title or attendee" value={query} onChange={(e) => setQuery(e.target.value)} className={cx(inputClass, "w-full sm:w-72")} />
        </div>
      )}
      {hasOthers && (
        <div role="tablist" aria-label="Meeting lists" className="flex gap-1 border-b border-line">
          {(
            [
              ["mine", `My meetings (${mine.length})`],
              ["others", `Others (${others.length})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              id={`${ids}-tab-${key}`}
              aria-selected={current === key}
              aria-controls={`${ids}-panel`}
              onClick={() => setTab(key)}
              className={cx("-mb-px min-h-11 border-b-2 px-3 text-sm font-semibold", current === key ? "border-bronze text-ink" : "border-transparent text-muted hover:text-ink")}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <div id={`${ids}-panel`} role={hasOthers ? "tabpanel" : undefined} aria-labelledby={hasOthers ? `${ids}-tab-${current}` : undefined} className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <h3 className={cx("m-0 flex-1 font-bold tracking-[0.06em] text-muted uppercase", compact ? "text-xs" : "text-sm")}>{title}</h3>
          <button type="button" aria-pressed={az} onClick={() => setAz((v) => !v)} title={az ? "Back to the usual order" : "Sort A–Z"} className={cx("rounded-lg px-2.5 text-xs font-bold", compact ? "min-h-8" : "min-h-9", az ? "bg-ink text-gold-head" : "bg-cream text-muted hover:text-ink")}>
            A–Z
          </button>
        </div>
        {current === "others" && <p className="m-0 text-sm text-muted">Only the meetings you&apos;re a member of are unlocked.</p>}
        {shown.length === 0 ? (
          <p className="m-0 py-3 text-sm text-muted">{q ? "No meetings match your search." : "None."}</p>
        ) : (
          <ul aria-label={title} className="m-0 flex list-none flex-col p-0">
            {shown.map((r) => (
              <MeetingRow key={r.info.key} row={r} compact={compact} />
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function MeetingRow({ row: { info: m, locked, attendees }, compact = false }: { row: Row; compact?: boolean }) {
  return (
    <li data-locked={locked ? "true" : undefined} className={cx("flex items-center gap-3 border-t border-rule first:border-t-0", compact ? "py-2" : "py-2.5", locked && "text-muted")}>
      <div className="min-w-0 flex-1">
        {locked ? (
          <span className="flex items-center gap-2 font-semibold">
            <LockIcon />
            {m.name}
            <span className="sr-only"> (locked: you are not a member of this meeting)</span>
          </span>
        ) : (
          <Link href={`/meetings/${m.key}`} className="font-semibold text-ink hover:text-bronze-deep hover:underline">
            {m.name}
          </Link>
        )}
        <p className="m-0 truncate text-xs text-muted">
          {m.team} · {cadenceLabel(m.key, m.cadence)}
        </p>
      </div>
      {attendees.length > 0 && <Attendees meeting={m.name} names={attendees} />}
    </li>
  );
}

/** Height of the "+N" list before it scrolls (max-h-64), and the gap to its button. */
const LIST_MAX = 256;
const GAP = 4;

/**
 * Up to four initials avatars (the full name on hover), then "+N", which opens the full list on hover, click or keyboard.
 *
 * The list is rendered through a portal and positioned `fixed` next to its button: inside the panel it was clipped by
 * the glass card below it (the owner's report, 15 Nov 2026), and a z-index cannot lift it out of a stacking context.
 * It opens below the button, or above it when there is not room below, and scrolls inside when it is long.
 */
function Attendees({ meeting, names }: { meeting: string; names: string[] }) {
  // "hover": open while the pointer is over "+N"; "pinned": opened by a click or the keyboard, open until closed.
  const [mode, setMode] = useState<null | "hover" | "pinned">(null);
  const open = mode !== null;
  const setOpen = (v: boolean) => setMode(v ? "pinned" : null);
  const button = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const [place, setPlace] = useState<{ right: number; top?: number; bottom?: number } | null>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      const r = button.current?.getBoundingClientRect();
      if (!r) return;
      const wanted = Math.min(LIST_MAX, names.length * 36 + 16);
      const below = window.innerHeight - r.bottom - GAP;
      const right = Math.max(8, window.innerWidth - r.right);
      setPlace(below >= wanted || below >= r.top - GAP ? { right, top: r.bottom + GAP } : { right, bottom: window.innerHeight - r.top + GAP });
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [open, names.length]);
  const shown = names.slice(0, MAX_AVATARS);
  const more = names.length - shown.length;
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape" && open) {
      e.stopPropagation();
      setOpen(false);
      button.current?.focus();
    }
  };
  return (
    <div className="relative flex flex-none items-center" onKeyDown={onKeyDown}>
      <ul aria-label={`Attendees of ${meeting}`} className="m-0 flex list-none p-0">
        {shown.map((n) => (
          <li key={n} title={n} aria-label={n} className="-ml-1.5 flex size-8 items-center justify-center rounded-full bg-cream text-[11px] font-bold text-ink ring-2 ring-white first:ml-0">
            <span aria-hidden>{initials(n)}</span>
          </li>
        ))}
      </ul>
      {more > 0 && (
        <div
          className="relative ml-1"
          onMouseEnter={() => setMode((m) => m ?? "hover")}
          onMouseLeave={() => setMode((m) => (m === "hover" ? null : m))}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false);
          }}
        >
          <button
            ref={button}
            type="button"
            aria-label={`Show all ${names.length} attendees of ${meeting}`}
            aria-expanded={open}
            aria-controls={listId}
            onClick={() => setMode((m) => (m === "pinned" ? null : "pinned"))}
            className="flex size-8 items-center justify-center rounded-full bg-white text-[11px] font-bold text-muted ring-1 ring-line hover:text-ink"
          >
            +{more}
          </button>
          {open &&
            place &&
            createPortal(
              <ul
                id={listId}
                aria-label={`All attendees of ${meeting}`}
                data-placement={place.top !== undefined ? "below" : "above"}
                style={{ position: "fixed", right: place.right, top: place.top, bottom: place.bottom }}
                onMouseEnter={() => setMode((m) => m ?? "hover")}
                onMouseLeave={() => setMode((m) => (m === "hover" ? null : m))}
                onKeyDown={onKeyDown}
                className="z-[70] m-0 max-h-64 w-56 list-none overflow-y-auto overscroll-contain rounded-xl border border-line bg-white p-2 text-sm text-ink shadow-lg"
              >
                {names.map((n) => (
                  <li key={n} className="flex items-center gap-2 rounded-lg px-2 py-1.5">
                    <span aria-hidden className="flex size-6 flex-none items-center justify-center rounded-full bg-cream text-[10px] font-bold">
                      {initials(n)}
                    </span>
                    {n}
                  </li>
                ))}
              </ul>,
              document.body,
            )}
        </div>
      )}
    </div>
  );
}
