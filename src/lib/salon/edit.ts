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

/** A read (history, removed records): the data, or the same kind of error a save gives. */
export type Reply<T> = { ok: true; data: T } | { ok: false; error: EditError };

export interface HistoryChange {
  /** The name the edit functions use for the field (for HVAC units the database column). */
  column: string;
  before: unknown;
  after: unknown;
}

export interface HistoryEntry {
  id: number;
  at: string;
  /** Display name, or null when the person has no profile. */
  by: string | null;
  action: "insert" | "update" | "delete";
  source: "edit" | "restore" | "import";
  changes: HistoryChange[];
}

export interface HistoryData {
  entries: HistoryEntry[];
  /** The imported (source) values by field, or null when the record was added in the Hub. */
  source: Record<string, unknown> | null;
}

export interface RemovedRecord {
  audit_id: number;
  row_id: string;
  at: string;
  by: string | null;
  label: string;
  /** For a removed bed: the id of the room it was in. */
  room_row_id?: string | null;
}

/** Tables whose edits can be browsed and restored so far. */
export const HISTORY_TABLES: readonly string[] = ["hvac_units", "salons", "room_equipment", "fixtures", "doors", "legend_items", "rooms"];

export interface DbError {
  code?: string | null;
  message?: string | null;
}

/** A field as the page names it, the database name it is saved under, and how it is typed. */
export interface FieldDef {
  key: string;
  column: string;
  label: string;
  /** text; number (blank or a number); decimal (a required number); boolean; select (one of the options); lines (a list, one item per line). */
  kind: "text" | "number" | "decimal" | "boolean" | "select" | "lines";
  hint?: string;
  /** A checkbox that starts ticked when adding a new row. */
  default?: boolean;
}
export type HvacFieldDef = FieldDef;

export const HVAC_FIELDS: readonly FieldDef[] = [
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

export const SALON_FIELDS: readonly FieldDef[] = [
  { key: "brand", column: "brand_code", label: "Brand", kind: "text" },
  { key: "address", column: "address", label: "Address", kind: "text" },
  { key: "phone", column: "phone", label: "Phone", kind: "text" },
  { key: "sqft", column: "sqft", label: "Square feet", kind: "text", hint: "Like 2,800, or blank" },
  { key: "asOf", column: "as_of", label: "Sheet dated", kind: "text", hint: "A date like 10/01/2026" },
  { key: "sheet", column: "sheet", label: "Source tab", kind: "text" },
  { key: "tvCounter", column: "tv_counter", label: "TV behind counter", kind: "text", hint: 'Like 55", or blank' },
  { key: "tvLobby", column: "tv_lobby", label: "TV lobby wall", kind: "text", hint: 'Like 55", or blank' },
  { key: "tvNote", column: "tv_note", label: "TV note", kind: "text" },
  { key: "removedNote", column: "removed_note", label: "Removed-beds note", kind: "text" },
];

/** A bed in a room. `model` is picked from the known bed models, notes are one per line. */
export const BED_FIELDS: readonly FieldDef[] = [
  { key: "model", column: "model", label: "Model", kind: "select" },
  { key: "sn", column: "sn", label: "Serial number", kind: "text" },
  { key: "time", column: "time", label: "Session time", kind: "text", hint: "Like 20 min" },
  { key: "variant", column: "variant", label: "Variant", kind: "text" },
  { key: "installed", column: "installed", label: "Installed", kind: "text" },
  { key: "mfg", column: "mfg", label: "Manufactured", kind: "text" },
  { key: "article", column: "article", label: "Article", kind: "text" },
  { key: "asset", column: "asset", label: "Asset tag", kind: "text" },
  { key: "notes", column: "notes", label: "Notes", kind: "lines", hint: "One note per line" },
];

type ColumnMap = ReadonlyMap<string, string>;
const columnMap = (fields: readonly FieldDef[]): ColumnMap => new Map(fields.map((f) => [f.column, f.key]));
const COLUMN_TO_KEY = columnMap(HVAC_FIELDS);
const SALON_COLUMN_TO_KEY = columnMap(SALON_FIELDS);
export const BED_COLUMN_TO_KEY = columnMap(BED_FIELDS);
const MFG = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) [0-9]{4}$/;

export const SESSION_EXPIRED_MESSAGE = "Your session has expired. Sign in again, then retry.";

export const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

/** Turns what was typed into the value the database takes (tons: a number or ""). */
export function parseInput(field: FieldDef, raw: string | boolean): string | number | boolean | string[] {
  if (field.kind === "boolean") return raw === true;
  if (field.kind === "lines") {
    return String(raw)
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
  }
  const text = String(raw).trim();
  if (field.kind === "decimal") return /^-?[0-9]+(\.[0-9]+)?$/.test(text) ? Number(text) : text; // junk is passed on so the message comes from one place
  if (field.kind === "number") {
    if (text === "") return "";
    return /^[0-9]+(\.[0-9]+)?$/.test(text) ? Number(text) : text; // a non-number is passed on so the message comes from one place
  }
  return text;
}

export const parseHvacInput = parseInput;

const HVAC_LIMITS: Record<string, number> = { tag: 40, pos: 40, make: 60, model: 60, style: 40, sn: 60, type: 40, duct: 40, fuel: 40, location_note: 200, installed: 40, retired_date: 40 };
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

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
      if (typeof v === "number" && v > 1000) return fail("tons must be at most 1000");
    } else if (column === "retired") {
      if (typeof v !== "boolean") return fail("retired must be true or false");
    } else {
      if (typeof v !== "string") return fail(`${column} must be text`);
      const t = v.trim();
      if (column in HVAC_LIMITS && t.length > HVAC_LIMITS[column]) return fail(`${column} is too long (at most ${HVAC_LIMITS[column]} characters)`);
      if (CONTROL.test(t)) return fail(`${column} cannot contain line breaks or control characters`);
      if (column === "tag" && t === "") return fail("tag cannot be blank");
      if (column === "mfg" && v !== "" && !MFG.test(v)) return fail('mfg must look like "Mar 2019" or be blank');
    }
  }
  return null;
}

const HVAC_ADD_COLUMNS = ["tag", "pos", "make", "model", "tons", "sn", "type", "duct", "fuel", "location_note", "mfg", "installed"];

/** Rules for a new HVAC unit: a tag is required, the rest is optional, same value rules as an edit. */
export function validateHvacAdd(values: Record<string, unknown>): EditError | null {
  if (typeof values.tag !== "string" || values.tag.trim() === "") return { kind: "validation", message: "tag cannot be blank", field: "tag" };
  for (const column of Object.keys(values)) {
    if (!HVAC_ADD_COLUMNS.includes(column)) return { kind: "validation", message: `Field ${column} cannot be set on a new unit` };
  }
  return validateHvacChanges(values);
}

const BED_LIMITS: Record<string, number> = { model: 60, sn: 60, time: 40, variant: 60, installed: 40, mfg: 40, article: 60, asset: 40 };
const BED_ADD_COLUMNS = ["model", "sn", "time", "variant", "notes", "asset", "installed", "mfg", "article"];

/** The same rules, and the same words, as public.salon_update_bed. (Whether a model is a known one is the database's call.) */
export function validateBedChanges(changes: Record<string, unknown>): EditError | null {
  const entries = Object.entries(changes);
  if (!entries.length) return { kind: "validation", message: "No changes given" };
  for (const [column, v] of entries) {
    const key = BED_COLUMN_TO_KEY.get(column);
    if (!key) return { kind: "validation", message: `Field ${column} cannot be edited` };
    const fail = (message: string): EditError => ({ kind: "validation", message, field: key });
    if (column === "notes") {
      if (!Array.isArray(v) || v.some((n) => typeof n !== "string")) return fail("notes must be a list of text");
      if (v.length > 20) return fail("notes has too many items (at most 20)");
      if (v.some((n: string) => n.trim().length > 200)) return fail("notes has a note longer than 200 characters");
      if (v.some((n: string) => CONTROL.test(n))) return fail("notes cannot contain line breaks or control characters");
      continue;
    }
    if (typeof v !== "string") return fail(`${column} must be text`);
    const t = v.trim();
    if (t.length > BED_LIMITS[column]) return fail(`${column} is too long (at most ${BED_LIMITS[column]} characters)`);
    if (CONTROL.test(t)) return fail(`${column} cannot contain line breaks or control characters`);
    if (column === "model" && t === "") return fail("model cannot be blank");
  }
  return null;
}

/** A new bed needs a model; the rest is optional. */
export function validateBedAdd(values: Record<string, unknown>): EditError | null {
  if (typeof values.model !== "string" || values.model.trim() === "") return { kind: "validation", message: "model cannot be blank", field: "model" };
  for (const column of Object.keys(values)) {
    if (!BED_ADD_COLUMNS.includes(column)) return { kind: "validation", message: `Field ${column} cannot be set on a new bed` };
  }
  return validateBedChanges(values);
}

const SALON_LIMITS: Record<string, number> = { brand_code: 40, phone: 40, address: 200, sqft: 12, as_of: 40, sheet: 60, tv_counter: 12, tv_lobby: 12, tv_note: 200, removed_note: 1000 };

/** The same rules, and the same words, as public.salon_update_salon. Null when the value is fine. */
export function validateSalonChanges(changes: Record<string, unknown>): EditError | null {
  const entries = Object.entries(changes);
  if (!entries.length) return { kind: "validation", message: "No changes given" };
  for (const [column, v] of entries) {
    const key = SALON_COLUMN_TO_KEY.get(column);
    if (!key) return { kind: "validation", message: `Field ${column} cannot be edited` };
    const fail = (message: string): EditError => ({ kind: "validation", message, field: key });
    if (typeof v !== "string") return fail(`${column} must be text`);
    const t = v.trim();
    if (t.length > SALON_LIMITS[column]) return fail(`${column} is too long (at most ${SALON_LIMITS[column]} characters)`);
    if (/[\u0000-\u001f\u007f-\u009f]/.test(t)) return fail(`${column} cannot contain line breaks or control characters`);
    if ((column === "brand_code" || column === "sheet") && t === "") return fail(`${column} cannot be blank`);
    if (column === "phone" && t !== "" && t.replace(/[^0-9]/g, "").length < 7) return fail("phone must have at least 7 digits, or be blank");
    if (column === "sqft" && t !== "" && !/^([1-9][0-9]{0,2}(,[0-9]{3})+|[1-9][0-9]*)$/.test(t)) return fail("sqft must be a whole number like 2,800, or blank");
    if ((column === "tv_counter" || column === "tv_lobby") && t !== "" && !/^[0-9]{1,3}(\.[0-9])?"$/.test(t)) return fail(`${column} must be a size like 55" or blank`);
  }
  return null;
}

/** What a database error means for the person, in words that are never "no access" unless access is the problem. */
export function mapRpcError(error: DbError | null | undefined, columns: ColumnMap = COLUMN_TO_KEY): EditError {
  const code = error?.code ?? "";
  const message = error?.message ?? "";
  if (code === "22023") {
    const used = /^(\w+) .*is already used/.exec(message)?.[1];
    if (used) return { kind: "validation", message, field: columns.get(used) };
    // "tons must be a number or blank", "tag cannot be blank", "Field age cannot be edited", ...
    const named = /^Field (\w+) cannot be edited/.exec(message)?.[1] ?? /^(\w+) (must|cannot|is|has)\b/.exec(message)?.[1];
    return { kind: "validation", message, field: named ? columns.get(named) : undefined };
  }
  if (code === "SL409") return { kind: "conflict", message: CONFLICT_MESSAGE };
  if (code === "SL404") return { kind: "gone", message: "That item no longer exists. Reload the page." };
  if (code === "42501") return { kind: "forbidden", message: "You do not have permission to edit Salon Details." };
  if (code === "PGRST301" || code === "PGRST303" || /jwt/i.test(message)) {
    return { kind: "signin", message: SESSION_EXPIRED_MESSAGE };
  }
  return { kind: "unavailable", message: "Could not reach the database. Nothing was saved; try again in a moment." };
}

export const SALON_CODE = /^[A-Za-z0-9-]{2,12}$/;
export { SALON_COLUMN_TO_KEY };

const BED_LEVELS = ["l4", "vpro", "l3", "l2", "l1", "spa"];

/**
 * Beds only show on the Equipment tab in bed rooms (levels Level 4, Versa Pro, Level 3, 2, 1, Spa).
 * A room listed as Empty or Utility has no card there, so a bed cannot be added to it yet. Same
 * words as public.salon_add_bed. Null when beds can be added.
 */
export function bedRoomProblem(roomId: string | null | undefined, level: string): string | null {
  if (BED_LEVELS.includes(level)) return null;
  const label = level === "empty" ? "Empty" : level === "util" ? "Utility" : level || "unknown";
  return `${roomId ? `Rm ${roomId}` : "This space"} is listed as ${label} on the plan. Change the room first (Floor Plan editing is coming), then add the bed.`;
}

// ---- Fixtures, doors and legend items (Safety & Systems) ---------------------------------------------

export type RowKind = "fixture" | "door" | "legend" | "room";

export const FIXTURE_FIELDS: readonly FieldDef[] = [
  { key: "key", column: "fixture_key", label: "Type", kind: "select" },
  { key: "what", column: "what", label: "Name", kind: "text" },
  { key: "x", column: "x", label: "Map x", kind: "decimal", hint: "-1000 to 5000" },
  { key: "y", column: "y", label: "Map y", kind: "decimal", hint: "-1000 to 5000" },
  { key: "inside", column: "inside", label: "Inside the salon", kind: "boolean", default: true },
];
export const DOOR_FIELDS: readonly FieldDef[] = [
  { key: "label", column: "label", label: "Label", kind: "text" },
  { key: "x", column: "x", label: "Map x", kind: "decimal", hint: "-1000 to 5000" },
  { key: "y", column: "y", label: "Map y", kind: "decimal", hint: "-1000 to 5000" },
  { key: "w", column: "w", label: "Width", kind: "decimal", hint: "1 to 5000" },
  { key: "h", column: "h", label: "Height", kind: "decimal", hint: "1 to 5000" },
];
export const LEGEND_FIELDS: readonly FieldDef[] = [{ key: "item", column: "item", label: "Legend text", kind: "text" }];

/** A room on the floor plan. Level is picked from the known levels. */
export const ROOM_FIELDS: readonly FieldDef[] = [
  { key: "roomId", column: "room_id", label: "Room number", kind: "text", hint: "Letters or digits, up to 8" },
  { key: "level", column: "level", label: "Level", kind: "select" },
  { key: "label", column: "label", label: "Label", kind: "text" },
  { key: "dims", column: "dims", label: "Dimensions", kind: "text", hint: "As written on the sheet" },
  { key: "mapLabel", column: "map_label", label: "Map label", kind: "text" },
  { key: "x", column: "x", label: "Map x", kind: "decimal", hint: "-1000 to 5000" },
  { key: "y", column: "y", label: "Map y", kind: "decimal", hint: "-1000 to 5000" },
  { key: "w", column: "w", label: "Width", kind: "decimal", hint: "1 to 5000" },
  { key: "h", column: "h", label: "Height", kind: "decimal", hint: "1 to 5000" },
  { key: "standUp", column: "stand_up", label: "Stand-up", kind: "boolean" },
  { key: "inactive", column: "inactive", label: "Inactive", kind: "boolean" },
];
const ROOM_LEVELS = ["l1", "l2", "l3", "l4", "vpro", "spa", "empty", "util"];

const FIXTURE_COLUMNS = columnMap(FIXTURE_FIELDS);
const ROOM_COLUMNS = columnMap(ROOM_FIELDS);
const DOOR_COLUMNS = columnMap(DOOR_FIELDS);
const LEGEND_COLUMNS = columnMap(LEGEND_FIELDS);

function checkText(column: string, v: unknown, max: number, required: boolean, key?: string): EditError | null {
  const fail = (message: string): EditError => ({ kind: "validation", message, field: key });
  if (typeof v !== "string") return fail(`${column} must be text`);
  const t = v.trim();
  if (t.length > max) return fail(`${column} is too long (at most ${max} characters)`);
  if (CONTROL.test(t)) return fail(`${column} cannot contain line breaks or control characters`);
  if (required && t === "") return fail(`${column} cannot be blank`);
  return null;
}

function checkNumber(column: string, v: unknown, lo: number, hi: number, key?: string): EditError | null {
  const fail = (message: string): EditError => ({ kind: "validation", message, field: key });
  if (typeof v !== "number" || !Number.isFinite(v) || v < lo || v > hi) return fail(`${column} must be a number between ${lo} and ${hi}`);
  if (Math.round(v * 1000) / 1000 !== v) return fail(`${column} can have at most 3 decimals`);
  return null;
}

function validateWith(changes: Record<string, unknown>, columns: ReadonlyMap<string, string>, check: (column: string, v: unknown, key: string) => EditError | null): EditError | null {
  const entries = Object.entries(changes);
  if (!entries.length) return { kind: "validation", message: "No changes given" };
  for (const [column, v] of entries) {
    const key = columns.get(column);
    if (!key) return { kind: "validation", message: `Field ${column} cannot be edited` };
    const err = check(column, v, key);
    if (err) return err;
  }
  return null;
}

/** The same rules, and the same words, as public.salon_update_fixture. */
export const validateFixtureChanges = (changes: Record<string, unknown>) =>
  validateWith(changes, FIXTURE_COLUMNS, (c, v, key) => {
    if (c === "fixture_key") return checkText(c, v, 6, true, key) ?? (/^[A-Za-z0-9/]+$/.test((v as string).trim()) ? null : { kind: "validation", message: "fixture_key must be letters or digits, like EX, F or mw", field: key });
    if (c === "what") return checkText(c, v, 60, true, key);
    if (c === "inside") return typeof v === "boolean" ? null : { kind: "validation", message: "inside must be true or false", field: key };
    return checkNumber(c, v, -1000, 5000, key);
  });

export const validateDoorChanges = (changes: Record<string, unknown>) =>
  validateWith(changes, DOOR_COLUMNS, (c, v, key) => (c === "label" ? checkText(c, v, 40, true, key) : checkNumber(c, v, c === "w" || c === "h" ? 1 : -1000, 5000, key)));

/** The same rules, and the same words, as public.salon_update_room (the bed-count rules are the database's, see roomProblem). */
export const validateRoomChanges = (changes: Record<string, unknown>) =>
  validateWith(changes, ROOM_COLUMNS, (c, v, key) => {
    if (c === "room_id") return checkText(c, v, 8, false, key) ?? (typeof v === "string" && v.trim() !== "" && !/^[A-Za-z0-9]+$/.test(v.trim()) ? { kind: "validation", message: "room_id must be letters or digits, or blank", field: key } : null);
    if (c === "level") return checkText(c, v, 8, true, key) ?? (ROOM_LEVELS.includes((v as string).trim()) ? null : { kind: "validation", message: "level must be one of l1, l2, l3, l4, vpro, spa, empty, util", field: key });
    if (c === "label" || c === "dims" || c === "map_label") return checkText(c, v, 40, false, key);
    if (c === "stand_up" || c === "inactive") return typeof v === "boolean" ? null : { kind: "validation", message: `${c} must be true or false`, field: key };
    return checkNumber(c, v, c === "w" || c === "h" ? 1 : -1000, 5000, key);
  });

/**
 * What the database would say about a room that ends up with this number and level, given how many beds it
 * has: a room cannot be Empty/Support while it has beds, and a bed room needs a number. Null when fine.
 */
export function roomProblem(roomId: string | null | undefined, level: string, beds: number): EditError | null {
  const label = roomId ? `Rm ${roomId}` : "This room";
  if ((level === "empty" || level === "util") && beds > 0) {
    return { kind: "validation", field: "level", message: `${label} has ${beds} bed${beds === 1 ? "" : "s"}. Remove them first, then set the room to ${level === "empty" ? "Empty" : "Utility"}.` };
  }
  if (level !== "empty" && level !== "util" && !roomId) return { kind: "validation", field: "roomId", message: "A bed room needs a room number." };
  return null;
}

export const validateLegendChanges = (changes: Record<string, unknown>) => validateWith(changes, LEGEND_COLUMNS, (c, v, key) => checkText(c, v, 200, true, key));

function requireAll(values: Record<string, unknown>, required: string[], kind: string, others: readonly FieldDef[]): EditError | null {
  for (const r of required) if (!(r in values)) return { kind: "validation", message: `${r} is required`, field: others.find((f) => f.column === r)?.key };
  for (const c of Object.keys(values)) if (!others.some((f) => f.column === c)) return { kind: "validation", message: `Field ${c} cannot be set on a new ${kind}` };
  return null;
}

export const validateRoomAdd = (v: Record<string, unknown>) => {
  const base = requireAll(v, ["level", "x", "y", "w", "h"], "room", ROOM_FIELDS) ?? validateRoomChanges(v);
  if (base) return base;
  const id = typeof v.room_id === "string" ? v.room_id.trim() : "";
  return roomProblem(id || null, String(v.level).trim(), 0);
};
export const validateFixtureAdd = (v: Record<string, unknown>) => requireAll(v, ["fixture_key", "x", "y"], "fixture", FIXTURE_FIELDS) ?? validateFixtureChanges(v);
export const validateDoorAdd = (v: Record<string, unknown>) => requireAll(v, ["label", "x", "y", "w", "h"], "door", DOOR_FIELDS) ?? validateDoorChanges(v);
export const validateLegendAdd = (v: Record<string, unknown>) => requireAll(v, ["item"], "legend item", LEGEND_FIELDS) ?? validateLegendChanges(v);

/** What each kind of row is called in the database and in the page. */
export interface RowKindDef {
  kind: RowKind;
  table: string;
  noun: string;
  plural: string;
  updateRpc: string;
  addRpc: string;
  removeRpc: string;
  fields: readonly FieldDef[];
  columns: ReadonlyMap<string, string>;
  validateChanges: (c: Record<string, unknown>) => EditError | null;
  validateAdd: (c: Record<string, unknown>) => EditError | null;
}

export const ROW_KINDS: Record<RowKind, RowKindDef> = {
  fixture: { kind: "fixture", table: "fixtures", noun: "fixture", plural: "fixtures", updateRpc: "salon_update_fixture", addRpc: "salon_add_fixture", removeRpc: "salon_remove_fixture", fields: FIXTURE_FIELDS, columns: FIXTURE_COLUMNS, validateChanges: validateFixtureChanges, validateAdd: validateFixtureAdd },
  door: { kind: "door", table: "doors", noun: "door", plural: "doors", updateRpc: "salon_update_door", addRpc: "salon_add_door", removeRpc: "salon_remove_door", fields: DOOR_FIELDS, columns: DOOR_COLUMNS, validateChanges: validateDoorChanges, validateAdd: validateDoorAdd },
  room: { kind: "room", table: "rooms", noun: "room", plural: "rooms", updateRpc: "salon_update_room", addRpc: "salon_add_room", removeRpc: "salon_remove_room", fields: ROOM_FIELDS, columns: ROOM_COLUMNS, validateChanges: validateRoomChanges, validateAdd: validateRoomAdd },
  legend: { kind: "legend", table: "legend_items", noun: "legend item", plural: "legend items", updateRpc: "salon_update_legend_item", addRpc: "salon_add_legend_item", removeRpc: "salon_remove_legend_item", fields: LEGEND_FIELDS, columns: LEGEND_COLUMNS, validateChanges: validateLegendChanges, validateAdd: validateLegendAdd },
};

export const ROW_KIND_BY_TABLE: Record<string, RowKindDef> = Object.fromEntries(Object.values(ROW_KINDS).map((k) => [k.table, k]));
