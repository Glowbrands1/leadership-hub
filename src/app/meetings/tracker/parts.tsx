"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Card, cx, inputClass } from "@/components/ui";
import { STATUSES, STATUS_LABEL, type Status, type TrackerV2 } from "@/lib/tracker/v2";

/** Tighter cells for the wide tracker tables (the shared table style pads 16px a side). */
export const TIGHT = "[&_:is(th,td)]:px-3! [&_:is(th,td)]:first:pl-4! [&_:is(th,td)]:last:pr-4!";

/** "2026-03-31" → "03/31" (the year is the measurable's, shown next to its name; the full date is in the tooltip). */
export const shortDay = (d: string) => d.slice(5).replace("-", "/");

/**
 * A card that scrolls its table sideways when the screen is too narrow, and says so: a "Scroll sideways" cue and a
 * fade on the right edge appear only while there is more to the right.
 */
export function ScrollCard({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => setMore(el.scrollWidth - el.clientWidth - el.scrollLeft > 4);
    check();
    el.addEventListener("scroll", check, { passive: true });
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(check);
    ro?.observe(el);
    return () => {
      el.removeEventListener("scroll", check);
      ro?.disconnect();
    };
  }, []);
  return (
    <Card className="relative p-0">
      {more && (
        <p className="m-0 px-4 pt-3 text-xs font-semibold text-bronze-deep" data-testid="scroll-cue">
          Scroll sideways to see every column →
        </p>
      )}
      <div ref={ref} className="overflow-x-auto" role="region" aria-label={`${label}, scrollable`} tabIndex={more ? 0 : undefined}>
        {children}
      </div>
      {more && <div aria-hidden className="pointer-events-none absolute inset-y-0 right-0 w-10 rounded-r-[inherit] bg-gradient-to-l from-white/80 to-transparent" />}
    </Card>
  );
}


/* ── Shared bits for the tracker tabs ───────────────────────────────────── */


/** Hub tones for the tracker's statuses. */
export const STATUS_TONE: Record<Status, string> = {
  on: "bg-ok text-[#111111]",
  off: "bg-bad text-[#111111]",
  done: "border border-[#1b5e2a] bg-[#e1f1e4] text-[#154a21]",
  hold: "bg-cream text-muted ring-1 ring-line",
};

export function StatusChip({ status, label }: { status: Status; label?: string }) {
  return <span className={cx("inline-flex items-center rounded-full px-2.5 py-1 text-xs font-bold whitespace-nowrap", STATUS_TONE[status])}>{label ?? STATUS_LABEL[status]}</span>;
}

/** Read: the chip. Edit: a select styled as the chip (keyboard and screen readers pick from the list). */
export function StatusField({ status, onChange, label, options = STATUSES, names = STATUS_LABEL }: { status: Status; onChange?: (s: Status) => void; label: string; options?: readonly Status[]; names?: Record<string, string> }) {
  if (!onChange) return <StatusChip status={status} label={names[status]} />;
  return (
    <select aria-label={label} value={status} onChange={(e) => onChange(e.target.value as Status)} className={cx("min-h-11 cursor-pointer rounded-full border-0 px-3 text-xs font-bold", STATUS_TONE[status])}>
      {options.map((s) => (
        <option key={s} value={s}>
          {names[s]}
        </option>
      ))}
    </select>
  );
}

/** The tracker app's progress bar (width = min(100, pct)%). */
export function Bar({ pct }: { pct: number | null }) {
  if (pct === null) return null;
  return (
    <span aria-hidden className="mt-1 block h-1.5 w-full max-w-40 overflow-hidden rounded-full bg-line/60">
      <span className={cx("block h-full rounded-full", pct >= 100 ? "bg-[#1b5e2a]" : "bg-gold")} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
    </span>
  );
}

const memory = new Map<string, string>();
const listeners = new Set<() => void>();
function subscribe(cb: () => void) {
  listeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}
/** Browser storage, or (only when storage is blocked) this page's memory. */
function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return memory.get(key) ?? null;
  }
}

/**
 * A choice remembered per viewer in this browser. The server and the first browser render use the fallback (so they
 * match); the stored choice follows. If storage is unavailable the choice still works, it is just not remembered.
 */
export function useRemembered<T extends string>(key: string, fallback: T, valid: (v: string) => boolean): [T, (v: T) => void] {
  const stored = useSyncExternalStore(
    subscribe,
    () => readStored(key),
    () => null,
  );
  const value = (stored !== null && valid(stored) ? stored : fallback) as T;
  const set = (v: T) => {
    try {
      window.localStorage.setItem(key, v);
    } catch {
      memory.set(key, v); // storage blocked: kept for this page only
    }
    listeners.forEach((l) => l());
  };
  return [value, set];
}

export const smallInput = cx(inputClass, "min-h-10 text-sm");

/** Up / down / delete for an item in edit mode. Delete asks first. */
export function ItemTools({ label, onUp, onDown, onDelete }: { label: string; onUp?: () => void; onDown?: () => void; onDelete: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const btn = "inline-flex min-h-11 min-w-11 items-center justify-center rounded-full text-sm font-semibold text-bronze-deep hover:bg-white/70 disabled:opacity-30";
  if (confirm) {
    return (
      <span role="group" aria-label={`Confirm delete ${label}`} className="flex items-center gap-1">
        <span className="text-xs font-semibold text-red-700">Delete?</span>
        <button type="button" className={cx(btn, "px-2 text-red-700")} onClick={onDelete} aria-label={`Yes, delete ${label}`}>
          Yes
        </button>
        <button type="button" className={cx(btn, "px-2")} onClick={() => setConfirm(false)} autoFocus>
          No
        </button>
      </span>
    );
  }
  return (
    <span className="flex items-center">
      <button type="button" className={btn} onClick={onUp} disabled={!onUp} aria-label={`Move ${label} up`}>
        ↑
      </button>
      <button type="button" className={btn} onClick={onDown} disabled={!onDown} aria-label={`Move ${label} down`}>
        ↓
      </button>
      <button type="button" className={cx(btn, "px-2 text-red-700")} onClick={() => setConfirm(true)} aria-label={`Delete ${label}`}>
        Delete
      </button>
    </span>
  );
}

/** Moves item `id` one place up or down within `ids` (the group's order) and renumbers `order`. */
export function move<T extends { id: string; order: number }>(all: T[], groupIds: string[], id: string, dir: -1 | 1): T[] {
  const i = groupIds.indexOf(id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= groupIds.length) return all;
  const ids = [...groupIds];
  [ids[i], ids[j]] = [ids[j], ids[i]];
  const rank = new Map(ids.map((x, k) => [x, k + 1]));
  return all.map((x) => (rank.has(x.id) ? { ...x, order: rank.get(x.id)! } : x));
}

/** Changes the draft (edit mode only). */
export type EditFn = (f: (d: TrackerV2) => TrackerV2) => void;
export interface TabProps {
  doc: TrackerV2;
  /** Present only while an admin is editing. */
  edit?: EditFn;
  /** YYYY-MM-DD (business day). */
  today: string;
}

/** The quarter picker shared by Overview and Rocks (remembered in this browser). */
export function QuarterSelect({ ids, value, onChange, labelOf }: { ids: string[]; value: string; onChange: (v: string) => void; labelOf: (id: string) => string }) {
  return (
    <label className="flex items-center gap-2 text-[13px] font-semibold text-muted">
      Quarter
      <select className={cx(inputClass, "min-h-11 w-auto")} value={value} onChange={(e) => onChange(e.target.value)}>
        {ids.map((id) => (
          <option key={id} value={id}>
            {labelOf(id)}
          </option>
        ))}
      </select>
    </label>
  );
}

/** A number field that keeps what is being typed ("4." on the way to "4.1") and reports the number (or null). */
export function NumInput({ value, onChange, className, ...rest }: { value: number | null; onChange: (v: number | null) => void; className?: string } & Omit<React.ComponentProps<"input">, "value" | "onChange">) {
  const [textValue, setTextValue] = useState(value === null ? "" : String(value));
  // Follow a change made elsewhere (another field, a reload) unless it is just this field's own number.
  const parsed = textValue.trim() === "" || !Number.isFinite(Number(textValue)) ? null : Number(textValue);
  const shown = parsed === value ? textValue : value === null ? "" : String(value);
  return (
    <input
      {...rest}
      className={className}
      inputMode="decimal"
      value={shown}
      onChange={(e) => {
        setTextValue(e.target.value);
        const t = e.target.value.trim();
        onChange(t === "" || !Number.isFinite(Number(t)) ? null : Number(t));
      }}
    />
  );
}
