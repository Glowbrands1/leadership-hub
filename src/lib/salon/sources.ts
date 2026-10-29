import type { EditError } from "./edit";

/** The source files of a rebuild (administrators upload them; the Python function reads them with the caller's token). */
export const SOURCE_BUCKET = "salon-sources";
export const SOURCE_MAX_BYTES = 26_214_400;

export type SourceKind = "salon" | "assets" | "leases" | "hvacref" | "docs";

const PATTERNS: [SourceKind, RegExp][] = [
  ["salon", /^SALON DETAILS.*\.xlsx$/i],
  ["assets", /^Assets Export.*\.csv$/i],
  ["leases", /^Lease_Portfolio_Master.*\.xlsx$/i],
  ["hvacref", /^HVAC Quick Reference.*\.xlsx$/i],
  ["docs", /^lease_docs\.json$/i],
];

export const SOURCE_LABELS: Record<SourceKind, string> = {
  salon: "SALON DETAILS workbook (.xlsx)",
  assets: "Assets Export (.csv)",
  leases: "Lease_Portfolio_Master (.xlsx)",
  hvacref: "HVAC Quick Reference (.xlsx)",
  docs: "lease_docs.json (optional)",
};

export const SOURCE_REQUIRED: SourceKind[] = ["salon", "assets", "leases", "hvacref"];
export const SOURCE_ACCEPT = ".xlsx,.csv,.json";
const NAME_OK = /^[A-Za-z0-9 ()_.,&-]{1,120}$/;
export const SOURCE_PATH = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[A-Za-z0-9 ()_.,&-]{1,120}$/;

export const sourceKind = (name: string): SourceKind | null => PATTERNS.find(([, re]) => re.test(name))?.[0] ?? null;

/** Names the parser can find: one of each kind. */
export function validateSourceFiles(files: readonly { name: unknown; size: unknown }[]): EditError | null {
  const seen = new Set<SourceKind>();
  for (const f of files) {
    if (typeof f.name !== "string" || !NAME_OK.test(f.name)) return { kind: "validation", message: "A file name has characters the importer does not accept (use letters, numbers, spaces and ( ) _ - . only)" };
    const k = sourceKind(f.name);
    if (!k) return { kind: "validation", message: `${f.name} is not one of the source files (SALON DETAILS*.xlsx, Assets Export*.csv, Lease_Portfolio_Master*.xlsx, HVAC Quick Reference*.xlsx, lease_docs.json)` };
    if (seen.has(k)) return { kind: "validation", message: `More than one file for ${SOURCE_LABELS[k]}. Keep exactly one.` };
    seen.add(k);
    if (typeof f.size !== "number" || !Number.isFinite(f.size) || f.size <= 0) return { kind: "validation", message: `${f.name} is empty` };
    if (f.size > SOURCE_MAX_BYTES) return { kind: "validation", message: `${f.name} is too large (at most 25 MB)` };
  }
  const missing = SOURCE_REQUIRED.filter((k) => !seen.has(k));
  if (missing.length) return { kind: "validation", message: `Missing: ${missing.map((k) => SOURCE_LABELS[k]).join(", ")}` };
  return null;
}

export const SOURCE_TYPES: Record<string, string> = { xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", csv: "text/csv", json: "application/json" };
