import type { EditError } from "./edit";

/** Upload-to-rebuild: what the review shows and what the reviewer decides (the database does the comparing). */
export type ImportOp = "add" | "update" | "snapshot" | "conflict" | "remove" | "conflict_remove" | "kept_removed";

export interface ImportCol {
  col: string;
  base?: unknown;
  cur?: unknown;
  cand?: unknown;
  in_cand?: boolean;
  /** take: the source changed and the Hub did not; same: both now agree; conflict: both changed, differently. */
  st?: "take" | "same" | "conflict";
}

export interface ImportItem {
  item: string;
  table: string;
  key: string;
  op: ImportOp;
  salon: string | null;
  cols: ImportCol[];
  problems: { col: string; message: string }[];
}

export interface ImportSummary {
  byTable: Record<string, Partial<Record<ImportOp, number>>>;
  bySalon: Record<string, number>;
  ops: Partial<Record<ImportOp, number>>;
  conflicts: number;
  blocked: number;
  missingSalons: string[];
  documentsCompared: boolean;
}

export interface ImportPreview {
  review: string;
  sha256: string;
  summary: ImportSummary;
  items: ImportItem[];
}

export interface ImportBatch {
  id: string;
  at: string;
  by: string | null;
  note: string;
  summary: { changes?: Record<string, Partial<Record<ImportOp, number>>> };
  undoneAt: string | null;
}

export type Side = "hub" | "source";
/** Per record: skip it, or one side for all its conflicts, or a side per field. */
export type ImportChoices = Record<string, "skip" | Side | Record<string, Side>>;

export const IMPORT_MAX_TEXT = 4_000_000;

export const TABLE_LABELS: Record<string, string> = {
  equipment_models: "Bed models",
  salons: "Salon details",
  rooms: "Rooms",
  room_equipment: "Beds",
  hvac_units: "HVAC units",
  removed_beds: "Removed beds",
  fixtures: "Fixtures",
  doors: "Doors",
  legend_items: "Legend",
  data_gaps: "Data gaps",
  leases: "Leases",
  lease_documents: "Lease document names",
  lease_actions: "Actions",
  billbacks: "Billbacks",
};

export const OP_LABELS: Record<ImportOp, string> = {
  add: "New",
  update: "Changed in your files",
  snapshot: "Same value",
  conflict: "Both changed, you choose",
  remove: "No longer in your files",
  conflict_remove: "No longer in your files, but edited in the Hub",
  kept_removed: "Removed in the Hub on purpose (stays removed)",
};

/** Is this item's whole-record decision made? */
export function decisionOf(choices: ImportChoices, item: ImportItem): ImportChoices[string] | undefined {
  return choices[item.item];
}

/** How many conflicts still need a side (skipped records need none). */
export function undecidedConflicts(items: readonly ImportItem[], choices: ImportChoices): number {
  let n = 0;
  for (const it of items) {
    const c = choices[it.item];
    if (c === "skip") continue;
    if (it.op === "conflict_remove") {
      if (c !== "hub" && c !== "source") n += 1;
    } else if (it.op === "conflict") {
      for (const col of it.cols) {
        if (col.st !== "conflict") continue;
        const side = typeof c === "string" ? c : c?.[col.col];
        if (side !== "hub" && side !== "source") n += 1;
      }
    }
  }
  return n;
}

/** Records that fail the edit rules and have not been skipped (they block the apply). */
export function blockedNotSkipped(items: readonly ImportItem[], choices: ImportChoices): number {
  return items.filter((it) => it.problems.length > 0 && ["add", "update", "conflict"].includes(it.op) && choices[it.item] !== "skip").length;
}

/** What applying would do, by operation, with skipped records left out. */
export function applyCounts(items: readonly ImportItem[], choices: ImportChoices): Partial<Record<ImportOp, number>> {
  const out: Partial<Record<ImportOp, number>> = {};
  for (const it of items) {
    if (it.op === "kept_removed" || choices[it.item] === "skip") continue;
    if (it.op === "conflict_remove" && choices[it.item] !== "source") continue;
    const op = it.op === "conflict_remove" ? "remove" : it.op === "conflict" ? "update" : it.op;
    out[op] = (out[op] ?? 0) + 1;
  }
  return out;
}

/** The checks before anything is sent. The database checks the shape again. */
export function validateCandidateText(text: string): EditError | null {
  if (text.length === 0) return { kind: "validation", message: "That file is empty" };
  if (text.length > IMPORT_MAX_TEXT) return { kind: "validation", message: "That file is too large (at most 4 MB)" };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { kind: "validation", message: "That file is not valid JSON. Use the dataset file the source parser wrote." };
  }
  const salons = (parsed as { SALONS?: unknown } | null)?.SALONS;
  if (!parsed || typeof parsed !== "object" || !salons || typeof salons !== "object" || Array.isArray(salons)) {
    return { kind: "validation", message: "That file is not a Salon Details dataset (it needs SALONS)" };
  }
  return null;
}

/** A value for the review table. */
export function showValue(v: unknown): string {
  if (v === undefined) return "—";
  if (v === null || v === "") return "(blank)";
  if (typeof v === "string") return v;
  if (typeof v === "boolean") return v ? "Yes" : "No";
  return JSON.stringify(v);
}

// ---- Safe defaults and bulk choices ------------------------------------------------------------------------------------
// Sources can be older than what the Hub already shows. A change that would CLEAR a value, remove a record, or add stored
// data-gap findings is therefore skipped unless the reviewer decides otherwise.

const isEmpty = (v: unknown) => v === null || v === undefined || v === "";

/** Fields of a changed record where the upload is empty or absent but the Hub shows a value. */
export function clearingCols(it: ImportItem): string[] {
  if (it.op !== "update" && it.op !== "conflict") return [];
  return it.cols.filter((c) => c.st !== "same" && (c.in_cand === false || isEmpty(c.cand)) && !isEmpty(c.cur)).map((c) => c.col);
}

export const isClearing = (it: ImportItem) => it.op === "remove" || it.op === "conflict_remove" || clearingCols(it).length > 0;
export const isGapAdd = (it: ImportItem) => it.table === "data_gaps" && it.op === "add";
export type Group = "clearing" | "gaps" | "table";
export const groupOf = (it: ImportItem): Group => (isClearing(it) ? "clearing" : isGapAdd(it) ? "gaps" : "table");

/** What a fresh review starts with: nothing is skipped except what could silently erase newer content. */
export function defaultChoices(items: readonly ImportItem[]): ImportChoices {
  const out: ImportChoices = {};
  for (const it of items) {
    if (it.op === "kept_removed" || it.op === "snapshot") continue;
    if (isGapAdd(it) || it.op === "remove" || it.op === "conflict_remove") out[it.item] = "skip";
    else {
      const cols = clearingCols(it);
      if (cols.length) out[it.item] = Object.fromEntries(cols.map((c) => [c, "hub" as Side]));
    }
  }
  return out;
}

const decidable = (it: ImportItem) => it.op !== "kept_removed" && it.op !== "snapshot";

/** Skip the records matching `pick` (leaving every other choice as it is). */
export function skipWhere(items: readonly ImportItem[], choices: ImportChoices, pick: (it: ImportItem) => boolean): ImportChoices {
  const out = { ...choices };
  for (const it of items) if (decidable(it) && pick(it)) out[it.item] = "skip";
  return out;
}

/** Keep the Hub's value in every field an upload would clear (the records themselves still take their other changes). */
export function skipClearing(items: readonly ImportItem[], choices: ImportChoices): ImportChoices {
  const out = { ...choices };
  for (const it of items) {
    if (!decidable(it)) continue;
    if (it.op === "remove" || it.op === "conflict_remove") out[it.item] = "skip";
    else {
      const cols = clearingCols(it);
      if (cols.length && out[it.item] !== "skip") {
        const cur = out[it.item];
        out[it.item] = { ...(cur && typeof cur === "object" ? cur : {}), ...Object.fromEntries(cols.map((c) => [c, "hub" as Side])) };
      }
    }
  }
  return out;
}

/** A record is skipped when it is skipped outright or every field it would change keeps the Hub value. */
export function itemSkipped(it: ImportItem, choices: ImportChoices): boolean {
  const c = choices[it.item];
  if (c === "skip") return true;
  if (it.op === "conflict_remove") return c !== "source";
  if (it.op === "remove") return false;
  if (it.op === "update" || it.op === "conflict") {
    const fields = it.cols.filter((x) => x.st !== "same");
    return fields.length > 0 && fields.every((x) => (typeof c === "string" ? c === "hub" : c?.[x.col] === "hub"));
  }
  return false;
}

/** Per table: how many records the apply will write and how many are skipped. */
export function tableCounts(items: readonly ImportItem[], choices: ImportChoices): Record<string, { apply: number; skipped: number }> {
  const out: Record<string, { apply: number; skipped: number }> = {};
  for (const it of items) {
    if (!decidable(it)) continue;
    const row = (out[it.table] ??= { apply: 0, skipped: 0 });
    if (itemSkipped(it, choices)) row.skipped += 1;
    else row.apply += 1;
  }
  return out;
}
