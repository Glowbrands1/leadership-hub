import type { BookOption, BookStore, LeaseBookData } from "../data/lease-book";

/**
 * Keeping the BCS Lease Book in sync with the signed documents. When a hub admin uploads a lease document, Claude reads
 * it on the server and proposes changes to the fields below (and only these); an admin approves or rejects each one on
 * the Lease documents tab, and approved changes are saved as a new version of the book in the database.
 *
 * Pure functions: no I/O, so the rules can be tested with plain data.
 */
export type SyncFieldKind = "text" | "number" | "date" | "options" | "step";

export const SYNC_FIELDS = {
  landlord: { label: "Landlord", kind: "text" },
  sf: { label: "Square feet", kind: "number" },
  mo: { label: "Monthly base rent", kind: "number" },
  psf: { label: "Base rent per sq ft per year", kind: "number" },
  termStart: { label: "Current term start", kind: "date" },
  exp: { label: "Current term ends", kind: "date" },
  noticeDays: {
    label: "Notice period (days before term ends)",
    kind: "number",
  },
  noticeDeadline: { label: "Option notice deadline", kind: "date" },
  options: { label: "Remaining renewal options", kind: "options" },
  step: { label: "Next scheduled rent step", kind: "step" },
  nextAction: { label: "Next move", kind: "text" },
  guarantor: { label: "Guarantor", kind: "text" },
} as const satisfies Record<string, { label: string; kind: SyncFieldKind }>;

export type SyncField = keyof typeof SYNC_FIELDS;
export const SYNC_FIELD_KEYS = Object.keys(SYNC_FIELDS) as SyncField[];

export type SyncValue =
  | string
  | number
  | null
  | BookOption[]
  | { date: string; psf: number; mo: number };

export interface LeaseChange {
  field: SyncField;
  label: string;
  current: SyncValue;
  proposed: SyncValue;
  /** Where in the document the new value is, e.g. "p.2 §3". */
  page: string;
  /** Why it changes, in a sentence. */
  reason: string;
}

/** What Claude returns for one change (before checking). */
export interface RawChange {
  field: string;
  value?: string | number | null;
  options?:
    | {
        start: string;
        end: string;
        rentPerSqFt: number;
        monthlyRent: number;
        note?: string | null;
      }[]
    | null;
  step?: { date: string; rentPerSqFt: number; monthlyRent: number } | null;
  page?: string | null;
  reason?: string | null;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const validDate = (s: unknown): s is string =>
  typeof s === "string" &&
  ISO.test(s) &&
  !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) &&
  // A real calendar day (JavaScript turns "02-30" into March 2).
  new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const num = (v: unknown) =>
  typeof v === "number"
    ? v
    : typeof v === "string"
      ? Number(v.replace(/[$,\s]/g, ""))
      : NaN;
const round2 = (n: number) => Math.round(n * 100) / 100;

/** The current value of a field in the book. */
export function currentValue(
  book: LeaseBookData,
  store: string,
  field: SyncField,
): SyncValue {
  const s = book.stores[store];
  if (field === "guarantor")
    return (book.abstracts[store]?.guarantor as string | undefined) ?? null;
  if (field === "step") return s.step ?? null;
  if (field === "options") return s.options;
  return (s[field] as string | number | undefined) ?? null;
}

const same = (a: SyncValue, b: SyncValue) =>
  JSON.stringify(a) === JSON.stringify(b);

/**
 * Checks what Claude proposed: known fields only, real dates and positive numbers, and drops anything that equals the
 * current value. Returns the changes with the current value filled in from the book.
 */
export function normalizeChanges(
  book: LeaseBookData,
  store: string,
  raw: readonly RawChange[],
): LeaseChange[] {
  if (!book.stores[store]) return [];
  const out: LeaseChange[] = [];
  const seen = new Set<string>();
  for (const r of raw) {
    if (
      !r ||
      typeof r.field !== "string" ||
      !(r.field in SYNC_FIELDS) ||
      seen.has(r.field)
    )
      continue;
    const field = r.field as SyncField;
    const kind = SYNC_FIELDS[field].kind;
    let proposed: SyncValue;
    if (kind === "date") {
      if (!validDate(r.value)) continue;
      proposed = r.value;
    } else if (kind === "number") {
      const n = num(r.value);
      if (!Number.isFinite(n) || n <= 0 || n > 10_000_000) continue;
      proposed =
        field === "sf" || field === "noticeDays" ? Math.round(n) : round2(n);
    } else if (kind === "text") {
      if (typeof r.value !== "string" || !r.value.trim()) continue;
      proposed = r.value.trim().slice(0, 600);
    } else if (kind === "options") {
      if (!Array.isArray(r.options)) continue;
      const opts: BookOption[] = [];
      let bad = false;
      for (const o of r.options) {
        const psf = num(o?.rentPerSqFt);
        const mo = num(o?.monthlyRent);
        if (
          !validDate(o?.start) ||
          !validDate(o?.end) ||
          o.end <= o.start ||
          !(psf > 0) ||
          !(mo > 0)
        ) {
          bad = true;
          break;
        }
        opts.push({
          s: o.start,
          e: o.end,
          psf: round2(psf),
          mo: round2(mo),
          ...(o.note ? { note: String(o.note).slice(0, 300) } : {}),
        });
      }
      if (bad || opts.length > 6) continue;
      proposed = opts.sort((a, b) => a.s.localeCompare(b.s));
    } else {
      if (r.step === null) proposed = null;
      else {
        const psf = num(r.step?.rentPerSqFt);
        const mo = num(r.step?.monthlyRent);
        if (!validDate(r.step?.date) || !(psf > 0) || !(mo > 0)) continue;
        proposed = { date: r.step!.date, psf: round2(psf), mo: round2(mo) };
      }
    }
    const current = currentValue(book, store, field);
    if (same(current, proposed)) continue;
    seen.add(field);
    out.push({
      field,
      label: SYNC_FIELDS[field].label,
      current,
      proposed,
      page: String(r.page ?? "").slice(0, 120),
      reason: String(r.reason ?? "").slice(0, 600),
    });
  }
  return out;
}

/** ISO date minus N days. */
export function minusDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

/**
 * A new copy of the book with the approved changes applied to one store. Mirrors the summary fields into the lease
 * abstract, recomputes the notice deadline when the term end or notice period changes (unless the document gave a
 * deadline), keeps "how long we can hold the site" in step with the options, and notes the update and its source.
 */
export function applyChanges(
  book: LeaseBookData,
  store: string,
  changes: readonly LeaseChange[],
  source: { document: string; today: string },
): LeaseBookData {
  const next: LeaseBookData = structuredClone(book);
  const s = next.stores[store];
  const a = (next.abstracts[store] ??= {});
  if (!s) return next;
  const by = new Map(changes.map((c) => [c.field, c.proposed]));
  for (const [field, value] of by) {
    if (field === "guarantor") a.guarantor = value;
    else if (field === "step")
      s.step = (value as BookStore["step"]) ?? undefined;
    else if (field === "options") s.options = value as BookOption[];
    else (s as unknown as Record<string, unknown>)[field] = value;
  }
  if (by.has("exp")) a.current_term_expiration = s.exp;
  if (by.has("mo")) a.current_monthly_base_rent = s.mo;
  if (by.has("psf")) a.current_annual_psf = s.psf;
  if (by.has("sf")) a.sq_ft = s.sf;
  if (by.has("landlord")) a.landlord_current = s.landlord;
  if (by.has("options")) a.options_remaining_count = s.options.length;
  if ((by.has("exp") || by.has("noticeDays")) && !by.has("noticeDeadline"))
    s.noticeDeadline = minusDays(s.exp, s.noticeDays);
  if (by.has("exp") || by.has("options")) {
    s.runway = s.options.length ? s.options[s.options.length - 1].e : s.exp;
    s.runwayIfLost = s.exp;
  }
  const summary = changes
    .map((c) => `${c.label}: ${display(c.current)} → ${display(c.proposed)}`)
    .join("; ");
  const notes = Array.isArray(a.data_quality_notes)
    ? (a.data_quality_notes as string[])
    : [];
  a.data_quality_notes = [
    ...notes,
    `Updated ${source.today} from "${source.document}" (approved by a hub admin): ${summary}.`,
  ];
  const sources = Array.isArray(a.sources)
    ? (a.sources as { fact: string; doc: string; page_or_section: string }[])
    : [];
  a.sources = [
    ...sources,
    ...changes.map((c) => ({
      fact: `${c.label}: ${display(c.proposed)}`,
      doc: source.document,
      page_or_section: c.page || "—",
    })),
  ];
  next.builtOn = source.today;
  return next;
}

/** A change's value as one line of text, for the review panel and the notes. */
export function display(v: SyncValue): string {
  if (v == null) return "none";
  if (typeof v === "number")
    return v >= 1000
      ? v.toLocaleString("en-US", { maximumFractionDigits: 2 })
      : String(v);
  if (typeof v === "string") return v;
  if (Array.isArray(v))
    return v.length
      ? v
          .map(
            (o) =>
              `${o.s} to ${o.e} at $${o.psf.toFixed(2)}/sf ($${o.mo.toLocaleString("en-US")}/mo)`,
          )
          .join("; ")
      : "none";
  return `${v.date}: $${v.psf.toFixed(2)}/sf ($${v.mo.toLocaleString("en-US")}/mo)`;
}
