// Small helpers for the meeting pages laid out like Bloom Growth's (the DM L10s; see config.ts bloomStyle).

/** "MM-DD-YYYY", as Bloom shows dates. A plain date ("2026-11-03") is taken as it is; a time is read in Central. */
export function mmddyyyy(value: string | null | undefined): string {
  if (!value) return "";
  const plain = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (plain) return `${plain[2]}-${plain[3]}-${plain[1]}`;
  const slash = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  if (slash) return `${slash[1].padStart(2, "0")}-${slash[2].padStart(2, "0")}-${slash[3]}`;
  const t = Date.parse(value);
  if (Number.isNaN(t)) return value;
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(t));
  const get = (k: string) => parts.find((p) => p.type === k)?.value ?? "";
  return `${get("month")}-${get("day")}-${get("year")}`;
}

/** Up to two initials from a full name ("Avery Quill" → "AQ"). */
export function initials(name: string): string {
  return name
    .split(/\s+/)
    .map((n) => n[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

/** "1h 5m" / "42m" / "—". */
export function durationLabel(seconds: number | null | undefined): string {
  if (!seconds || seconds <= 0) return "—";
  const m = Math.round(seconds / 60);
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A week ending "MM/DD/YYYY" as Bloom heads its column: "2 Nov / 8 Nov" (the six days before it, then the day). */
export function weekRange(ending: string | undefined): string {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(ending ?? "");
  if (!m) return ending ?? "";
  const end = new Date(Date.UTC(Number(m[3]), Number(m[1]) - 1, Number(m[2])));
  const start = new Date(end.getTime() - 6 * 86_400_000);
  const day = (d: Date) => `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
  return `${day(start)} / ${day(end)}`;
}

/** A week's first and last day ("9 Nov", "15 Nov"), for the scorecard's two-line week headers; null if unreadable. */
export function weekBounds(ending: string | undefined): { start: string; end: string } | null {
  const range = weekRange(ending);
  const parts = range.split(" / ");
  return parts.length === 2 ? { start: parts[0], end: parts[1] } : null;
}

/** How many colours the owners' avatars cycle through (globals.css --owner-1 … --owner-6). */
export const OWNER_COLORS = 6;

/**
 * An owner's avatar colour, 1 to 6, picked by a hash of the name so the same person always gets the same colour,
 * everywhere (the owner's request, 15 Nov 2026, as in Bloom Growth). Case and spacing do not change it.
 */
export function ownerColor(name: string): number {
  const key = name.trim().replace(/\s+/g, " ").toLowerCase();
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % OWNER_COLORS) + 1;
}

/** Whether "YYYY-MM-DD" falls in the week ending "MM/DD/YYYY" (that day and the six before it). */
export function inWeek(ending: string | undefined, today: string): boolean {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(ending ?? "");
  const t = /^(\d{4})-(\d{2})-(\d{2})$/.exec(today);
  if (!m || !t) return false;
  const end = Date.UTC(Number(m[3]), Number(m[1]) - 1, Number(m[2]));
  const day = Date.UTC(Number(t[1]), Number(t[2]) - 1, Number(t[3]));
  return day <= end && day > end - 7 * 86_400_000;
}

/** How a store scorecard says which store a row is for (config.ts scorecardByLocation). */
export type LocationMode = "metric" | "owner";

/** "<store> · <metric>", with any spacing around the dot. */
const STORE_PREFIX = /^\s*(.+?)\s*·\s*(.+?)\s*$/;
const tidy = (s: string) => s.replace(/\s+/g, " ").trim();
const nameKey = (s: string) => tidy(s).toLowerCase();

export interface ScorecardGroup<R> {
  /** The divider's title: the store, "District", or (a person's rows on the BCS GM L10) their name. */
  label: string;
  /** A store's rows (sorted by name, after the others). */
  store: boolean;
  rows: R[];
}

/**
 * A store scorecard's rows, one group per store (Pau, 7 Dec 2026: "create dividers between stores ... these are set up
 * by location"; QA, 7 Dec 2026: no divider named after the DM, a stable order sorted by store name, and spacing or case
 * in the store's name never splits a store in two).
 *   "metric" (the STC SD L10s): the store is the part of the metric before " · " ("Omaha Maple · YOY Revenue"); a
 *            metric with none is a district figure, under "District".
 *   "owner"  (the BCS GM L10): the store is the row's owner ("BCS Bellevue"); rows owned by one of the meeting's people
 *            (the DMs' district rows) are grouped under that person.
 * The groups that are not stores come first, in the order they appear; then the stores, sorted by name.
 */
export function scorecardGroups<R extends { metric: string; owner: string }>(rows: R[], mode: LocationMode, people: string[] = []): ScorecardGroup<R>[] {
  const groups = new Map<string, ScorecardGroup<R>>();
  const isPerson = (owner: string) => people.some((p) => nameKey(p) === nameKey(owner));
  for (const r of rows) {
    let label: string;
    let store: boolean;
    if (mode === "metric") {
      const m = STORE_PREFIX.exec(r.metric);
      label = m ? tidy(m[1]) : "District";
      store = !!m;
    } else {
      label = tidy(r.owner);
      store = !isPerson(r.owner);
    }
    const key = `${store ? "s" : "o"}:${nameKey(label)}`;
    const g = groups.get(key);
    if (g) {
      g.rows.push(r);
      // The divider shows a capitalised spelling over an all-lowercase one ("Alder Street", not "alder street").
      if (g.label === g.label.toLowerCase() && label !== label.toLowerCase()) g.label = label;
    } else groups.set(key, { label, store, rows: [r] });
  }
  const all = [...groups.values()];
  return [...all.filter((g) => !g.store), ...all.filter((g) => g.store).sort((a, b) => a.label.localeCompare(b.label, "en", { sensitivity: "base" }))];
}

/** The metric's name under its store's divider: without the store in front ("Omaha Maple · PPTA" → "PPTA"). */
export function metricUnderLocation(row: { metric: string }, location: string): string {
  const m = STORE_PREFIX.exec(row.metric);
  return m && nameKey(m[1]) === nameKey(location) ? m[2] : row.metric;
}
