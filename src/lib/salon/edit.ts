/**
 * Editing rules shared by the page (to catch mistakes before they leave the browser) and
 * the Server Action (which re-checks them). The database function is the authority: it
 * repeats every check and its messages are what people see when it refuses a change.
 */

export const CONFLICT_MESSAGE = "Someone else changed this. Review and retry.";

export type EditErrorKind = "validation" | "conflict" | "forbidden" | "gone" | "signin" | "unavailable";

export interface EditError {
  kind: EditErrorKind;
  message: string;
  /** The page's name for the field the message is about, when there is one. */
  field?: string;
}

export type EditResult = { ok: true; version: number } | { ok: false; error: EditError };

export interface DbError {
  code?: string | null;
  message?: string | null;
}

/** An HVAC field as the page names it, the database column it is stored in, and how it is typed. */
export interface HvacFieldDef {
  key: "tag" | "pos" | "make" | "model" | "tons" | "type" | "duct" | "fuel" | "where" | "sn" | "mfg" | "installed" | "retired" | "retiredDate";
  column: string;
  label: string;
  kind: "text" | "number" | "boolean";
  hint?: string;
}

export const HVAC_FIELDS: readonly HvacFieldDef[] = [
  { key: "tag", column: "tag", label: "Tag", kind: "text" },
  { key: "pos", column: "pos", label: "Position", kind: "text" },
  { key: "make", column: "make", label: "Make", kind: "text" },
  { key: "model", column: "model", label: "Model", kind: "text" },
  { key: "tons", column: "tons", label: "Tons", kind: "number", hint: "A number, or blank" },
  { key: "type", column: "type", label: "Type", kind: "text" },
  { key: "duct", column: "duct", label: "Duct", kind: "text" },
  { key: "fuel", column: "fuel", label: "Fuel", kind: "text" },
  { key: "where", column: "location_note", label: "Where", kind: "text" },
  { key: "sn", column: "sn", label: "Serial number", kind: "text" },
  { key: "mfg", column: "mfg", label: "Manufactured", kind: "text", hint: "Like Mar 2019, or blank" },
  { key: "installed", column: "installed", label: "Installed", kind: "text" },
  { key: "retired", column: "retired", label: "Retired", kind: "boolean" },
  { key: "retiredDate", column: "retired_date", label: "Retired date", kind: "text" },
];

const COLUMN_TO_KEY = new Map(HVAC_FIELDS.map((f) => [f.column, f.key]));
const MFG = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) [0-9]{4}$/;

export const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

/** Turns what was typed into the value the database takes (tons: a number or ""). */
export function parseHvacInput(field: HvacFieldDef, raw: string | boolean): string | number | boolean {
  if (field.kind === "boolean") return raw === true;
  const text = String(raw).trim();
  if (field.kind === "number") {
    if (text === "") return "";
    return /^[0-9]+(\.[0-9]+)?$/.test(text) ? Number(text) : text; // a non-number is passed on so the message comes from one place
  }
  return text;
}

/** The same rules, and the same words, as public.salon_update_hvac_unit. Null when the value is fine. */
export function validateHvacChanges(changes: Record<string, unknown>): EditError | null {
  const entries = Object.entries(changes);
  if (!entries.length) return { kind: "validation", message: "No changes given" };
  for (const [column, v] of entries) {
    const key = COLUMN_TO_KEY.get(column);
    if (!key) return { kind: "validation", message: `Field ${column} cannot be edited` };
    const fail = (message: string): EditError => ({ kind: "validation", message, field: key });
    if (column === "tons") {
      if (!((typeof v === "number" && Number.isFinite(v) && v >= 0) || v === "")) return fail("tons must be a number or blank");
    } else if (column === "retired") {
      if (typeof v !== "boolean") return fail("retired must be true or false");
    } else {
      if (typeof v !== "string") return fail(`${column} must be text`);
      if (column === "tag" && v.trim() === "") return fail("tag cannot be blank");
      if (column === "mfg" && v !== "" && !MFG.test(v)) return fail('mfg must look like "Mar 2019" or be blank');
    }
  }
  return null;
}

/** What a database error means for the person, in words that are never "no access" unless access is the problem. */
export function mapRpcError(error: DbError | null | undefined): EditError {
  const code = error?.code ?? "";
  const message = error?.message ?? "";
  if (code === "22023") {
    // "tons must be a number or blank", "tag cannot be blank", "Field age cannot be edited", ...
    const named = /^Field (\w+) cannot be edited/.exec(message)?.[1] ?? /^(\w+) (must|cannot)\b/.exec(message)?.[1];
    return { kind: "validation", message, field: named ? COLUMN_TO_KEY.get(named) : undefined };
  }
  if (code === "SL409") return { kind: "conflict", message: CONFLICT_MESSAGE };
  if (code === "SL404") return { kind: "gone", message: "That item no longer exists. Reload the page." };
  if (code === "42501") return { kind: "forbidden", message: "You do not have permission to edit Salon Details." };
  if (code === "PGRST301" || code === "PGRST303" || /jwt/i.test(message)) {
    return { kind: "signin", message: "Your session has expired. Sign in again, then retry." };
  }
  return { kind: "unavailable", message: "Could not reach the database. Nothing was saved; try again in a moment." };
}
