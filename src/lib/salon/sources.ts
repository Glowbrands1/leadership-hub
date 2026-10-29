import type { EditError } from "./edit";

/** The source files of a rebuild (administrators upload them; the Python function reads them with the caller's token). */
export const SOURCE_BUCKET = "salon-sources";
export const SOURCE_MAX_BYTES = 26_214_400;

export type SourceKind = "salon" | "assets" | "leases" | "hvacref" | "docs";

// Spaces and underscores are interchangeable in a name ("Lease Portfolio Master" = "Lease_Portfolio_Master"): people save
// files both ways. The parser looks for the underscore spelling of two of them, so a file is stored under its canonical name.
const PATTERNS: [SourceKind, RegExp, (rest: string) => string][] = [
  ["salon", /^SALON[ _]DETAILS(.*\.xlsx)$/i, (r) => `SALON DETAILS${r}`],
  ["assets", /^Assets[ _]Export(.*\.csv)$/i, (r) => `Assets Export${r}`],
  ["leases", /^Lease[ _]Portfolio[ _]Master(.*\.xlsx)$/i, (r) => `Lease_Portfolio_Master${r}`],
  ["hvacref", /^HVAC[ _]Quick[ _]Reference(.*\.xlsx)$/i, (r) => `HVAC Quick Reference${r}`],
  ["docs", /^lease[ _]docs()\.json$/i, () => "lease_docs.json"],
];

/** Plain names, for people who have never seen a file pattern. */
export const SOURCE_LABELS: Record<SourceKind, string> = {
  salon: "Salon Details workbook (Excel)",
  assets: "Equipment export (CSV)",
  leases: "Lease portfolio master (Excel)",
  hvacref: "HVAC quick reference (Excel)",
  docs: "Lease document list (optional)",
};

export const SOURCE_REQUIRED: SourceKind[] = ["salon", "assets", "leases", "hvacref"];
export const SOURCE_ACCEPT = ".xlsx,.csv,.json";
const NAME_OK = /^[A-Za-z0-9 ()_.,&-]{1,120}$/;
export const SOURCE_PATH = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[A-Za-z0-9 ()_.,&-]{1,120}$/;

export const sourceKind = (name: string): SourceKind | null => PATTERNS.find(([, re]) => re.test(name))?.[0] ?? null;

/** The name a source file is stored under (what the parser looks for). */
export function canonicalName(name: string): string {
  for (const [, re, make] of PATTERNS) {
    const m = re.exec(name);
    if (m) return make(m[1] ?? "");
  }
  return name;
}

export interface SourceCheck {
  /** Per kind: the file chosen for it, if any. */
  found: Partial<Record<SourceKind, string>>;
  missing: SourceKind[];
  /** Files that are not one of the five (not needed). */
  extra: string[];
  /** Kinds given more than once. */
  duplicate: SourceKind[];
  ok: boolean;
}

/** The checklist shown once files are chosen. */
export function checkSources(names: readonly string[]): SourceCheck {
  const found: Partial<Record<SourceKind, string>> = {};
  const extra: string[] = [];
  const duplicate: SourceKind[] = [];
  for (const n of names) {
    const k = sourceKind(n);
    if (!k) extra.push(n);
    else if (found[k]) duplicate.push(k);
    else found[k] = n;
  }
  const missing = SOURCE_REQUIRED.filter((k) => !found[k]);
  return { found, missing, extra, duplicate, ok: missing.length === 0 && duplicate.length === 0 };
}

/** Names the parser can find: one of each kind. */
export function validateSourceFiles(files: readonly { name: unknown; size: unknown }[]): EditError | null {
  const seen = new Set<SourceKind>();
  for (const f of files) {
    if (typeof f.name !== "string" || !NAME_OK.test(f.name)) return { kind: "validation", message: "A file name has characters the importer does not accept (use letters, numbers, spaces and ( ) _ - . only)" };
    const k = sourceKind(f.name);
    if (!k) return { kind: "validation", message: `${f.name} is not one of the files we need. We need: ${SOURCE_REQUIRED.map((x) => SOURCE_LABELS[x]).join(", ")}.` };
    if (seen.has(k)) return { kind: "validation", message: `You chose more than one file for the ${SOURCE_LABELS[k]}. Choose just one.` };
    seen.add(k);
    if (typeof f.size !== "number" || !Number.isFinite(f.size) || f.size <= 0) return { kind: "validation", message: `${f.name} is empty` };
    if (f.size > SOURCE_MAX_BYTES) return { kind: "validation", message: `${f.name} is too large (at most 25 MB)` };
  }
  const missing = SOURCE_REQUIRED.filter((k) => !seen.has(k));
  if (missing.length) return { kind: "validation", message: `Still missing: ${missing.map((k) => SOURCE_LABELS[k]).join(", ")}` };
  return null;
}

export const SOURCE_TYPES: Record<string, string> = { xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", csv: "text/csv", json: "application/json" };
