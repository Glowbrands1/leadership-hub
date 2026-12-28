"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { MeetingList } from "@/app/meetings/_components/MeetingList";
import { cx, inputClass } from "@/components/ui";
import type { Additions, Removals } from "@/lib/meetings/removals";
import type { MeetingInfo } from "@/lib/meetings/types";

export type MeetingsLoader = () => Promise<{ ok: true; meetings: MeetingInfo[]; removals?: Removals; additions?: Additions } | { ok: false }>;

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * The sidebar's Meetings pop-up (the owner's request, 15 Nov 2026), like Bloom Growth's Meetings flyout: the meetings
 * list in a panel that slides out from the sidebar's right edge over the current page, which stays visible behind a
 * light dim and blur. A meeting link goes to the meeting and closes it; the close button, Esc and the dimmed background
 * close it too. It is a modal dialog: focus moves in when it opens, stays inside, and goes back to the sidebar's
 * Meetings link when it closes. On a phone it is a full-screen sheet. /meetings stays a page for links and bookmarks.
 *
 * Compact (the owner's feedback, 15 Nov 2026: "takes too much space, so much white space"): about 440px wide, starting
 * level with the Meetings item and only as tall as its rows (scrolling inside past the window's height), the search on
 * the header row, the list without a card of its own, and only the page to the right of the sidebar dimmed and blurred,
 * so the navigation stays readable.
 */
export function MeetingsFlyout({ left, top = 12, load, onClose }: { /** The sidebar's right edge, in px (desktop). */ left: number; /** Where the panel starts, in px from the top (desktop): level with the Meetings item. */ top?: number; load: MeetingsLoader; onClose: () => void }) {
  const [state, setState] = useState<{ kind: "loading" } | { kind: "ready"; meetings: MeetingInfo[]; removals?: Removals; additions?: Additions } | { kind: "failed" }>({ kind: "loading" });
  const [query, setQuery] = useState("");
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let live = true;
    load()
      .then((r) => live && setState(r.ok ? { kind: "ready", meetings: r.meetings, removals: r.removals, additions: r.additions } : { kind: "failed" }))
      .catch(() => live && setState({ kind: "failed" }));
    return () => {
      live = false;
    };
  }, [load]);
  // Focus the first control (the close button until the list loads, then the search box).
  useEffect(() => {
    const search = panel.current?.querySelector<HTMLElement>('input[type="search"]');
    (search ?? panel.current?.querySelector<HTMLElement>(FOCUSABLE))?.focus();
  }, [state.kind]);
  const onKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key !== "Tab" || !panel.current) return;
      // Keep Tab inside the dialog.
      const items = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (items.length === 0) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    },
    [onClose],
  );
  return createPortal(
    <div className="fixed inset-0 z-[60] print:hidden" data-testid="meetings-flyout">
      {/* A click anywhere outside the panel (the sidebar too) closes it; only the page right of the sidebar is dimmed. */}
      <button type="button" aria-label="Close meetings" tabIndex={-1} onClick={onClose} data-testid="meetings-flyout-backdrop" className="absolute inset-0 h-full w-full cursor-default bg-transparent" />
      <div aria-hidden="true" data-testid="meetings-flyout-dim" style={{ left }} className="pointer-events-none absolute inset-y-0 right-0 bg-ink/20 backdrop-blur-sm max-[847px]:!left-0" />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="meetings-flyout-title"
        onKeyDown={onKeyDown}
        // A meeting link navigates; the pop-up closes as it does.
        onClick={(e) => (e.target as Element).closest("a[href]") && onClose()}
        style={{ left, top, ["--flyout-left" as string]: `${left}px`, ["--flyout-top" as string]: `${top}px` }}
        className="absolute ml-2 flex max-h-[calc(100dvh-var(--flyout-top,12px)-12px)] w-[min(440px,calc(100vw-var(--flyout-left,0px)-16px))] flex-col overflow-hidden rounded-2xl border border-line bg-white shadow-2xl motion-safe:animate-[flyout-in_160ms_ease-out] max-[847px]:!inset-0 max-[847px]:ml-0 max-[847px]:max-h-none max-[847px]:w-full max-[847px]:rounded-none max-[847px]:border-0"
      >
        <div className="flex items-center gap-2 border-b border-line px-4 py-2">
          <h2 id="meetings-flyout-title" className="m-0 text-lg font-bold">
            Meetings
          </h2>
          <span className="flex-1" />
          {state.kind === "ready" && state.meetings.length > 0 && (
            <input type="search" aria-label="Search by title or attendee" placeholder="Search by title or attendee" value={query} onChange={(e) => setQuery(e.target.value)} className={cx(inputClass, "min-h-9 w-56 min-w-0 flex-shrink py-1.5")} />
          )}
          <button type="button" aria-label="Close meetings" onClick={onClose} className="inline-flex size-11 items-center justify-center rounded-xl text-lg text-muted hover:bg-cream hover:text-ink">
            ✕
          </button>
        </div>
        <div className="min-h-0 overflow-y-auto overscroll-contain max-[847px]:flex-1">
          {state.kind === "loading" ? (
            <p className="m-0 px-4 py-3 text-sm text-muted">Loading your meetings…</p>
          ) : state.kind === "failed" ? (
            <p className="m-0 px-4 py-3 text-sm">The meetings could not be loaded just now. Please try again in a minute.</p>
          ) : state.meetings.length === 0 ? (
            <p className="m-0 px-4 py-3 text-sm">You are not on any meeting yet. Ask a Leadership Hub admin to add you.</p>
          ) : (
            <MeetingList meetings={state.meetings} removals={state.removals} additions={state.additions} variant="flyout" query={query} />
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
