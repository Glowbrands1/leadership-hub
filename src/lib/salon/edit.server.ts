import "server-only";

import { FILE_BUCKET, SIGNED_URL_SECONDS, FILE_TYPES, extensionOf, looksLike, validateFileUpload, type FileHistoryEntry, type SalonFile } from "./files";
import {
  DISCREPANCY_ACTIONS,
  validateDiscrepancyAction,
  validateStaleYear,
  validateComputedGaps,
  BED_COLUMN_TO_KEY,
  HISTORY_TABLES,
  ROW_KINDS,
  ROW_KIND_BY_TABLE,
  type RowKind,
  SALON_CODE,
  MODEL_KEY,
  SALON_COLUMN_TO_KEY,
  SESSION_EXPIRED_MESSAGE,
  isUuid,
  mapRpcError,
  validateBedAdd,
  validateBedChanges,
  validateHvacAdd,
  validateHvacChanges,
  validateSalonChanges,
  type DbError,
  type EditError,
  type EditResult,
  type HistoryData,
  type RemovedRecord,
  type Reply,
} from "./edit";

export interface HvacUpdateInput {
  id: string;
  expectedVersion: number;
  changes: Record<string, unknown>;
}

export interface SalonUpdateInput {
  code: string;
  expectedVersion: number;
  changes: Record<string, unknown>;
}

/** The parts of a Supabase client the edit path uses, so tests can supply a stand-in. */
export interface SalonEditClient {
  auth: { getUser(): PromiseLike<{ data: { user: unknown } }>; getSession?(): PromiseLike<{ data: { session: { access_token: string } | null } }> };
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: DbError | null }>;
  /** Storage as the signed-in person (documents). */
  storage?: {
    from(bucket: string): {
      createSignedUploadUrl(path: string): PromiseLike<{ data: { signedUrl: string; token: string; path: string } | null; error: { message: string } | null }>;
      createSignedUrl(path: string, expiresIn: number, options?: { download?: string | boolean }): PromiseLike<{ data: { signedUrl: string } | null; error: { message: string } | null }>;
    };
  };
}

const unreadable: { ok: false; error: EditError } = { ok: false, error: { kind: "validation", message: "That change could not be read. Reload the page and try again." } };

/**
 * Saves one change as the signed-in person. Everything arrives from the browser, so the
 * shape is checked again here; the database then checks the role, the version and each
 * value. Never uses a service key: the person's own session is what the database sees,
 * which is also what the audit log records.
 */
async function run(
  client: SalonEditClient,
  fn: "salon_update_hvac_unit" | "salon_update_salon",
  args: Record<string, unknown>,
  invalid: EditError | null,
  columns?: ReadonlyMap<string, string>,
): Promise<EditResult> {
  if (invalid) return { ok: false, error: invalid };
  try {
    const {
      data: { user },
    } = await client.auth.getUser();
    if (!user) return { ok: false, error: { kind: "signin", message: SESSION_EXPIRED_MESSAGE } };
    const { data, error } = await client.rpc(fn, args);
    if (error) return { ok: false, error: mapRpcError(error, columns) };
    const version = (data as { version?: unknown } | null)?.version;
    return typeof version === "number" ? { ok: true, version } : { ok: false, error: mapRpcError({ code: "", message: "unexpected reply" }) };
  } catch (e) {
    // The database could not be reached (network, DNS, timeout): a temporary problem, never "no access".
    return { ok: false, error: mapRpcError({ code: "", message: e instanceof Error ? e.message : "" }) };
  }
}

const goodVersion = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1;
const goodChanges = (c: unknown): c is Record<string, unknown> => !!c && typeof c === "object" && !Array.isArray(c);

export async function applyHvacUpdate(client: SalonEditClient, input: HvacUpdateInput): Promise<EditResult> {
  const { id, expectedVersion, changes } = (input ?? {}) as Partial<HvacUpdateInput>;
  if (!isUuid(id) || !goodVersion(expectedVersion)) return unreadable;
  if (!goodChanges(changes)) return { ok: false, error: { kind: "validation", message: "No changes given" } };
  return run(client, "salon_update_hvac_unit", { p_id: id, p_expected_version: expectedVersion, p_changes: changes }, validateHvacChanges(changes));
}

export async function applySalonUpdate(client: SalonEditClient, input: SalonUpdateInput): Promise<EditResult> {
  const { code, expectedVersion, changes } = (input ?? {}) as Partial<SalonUpdateInput>;
  if (typeof code !== "string" || !SALON_CODE.test(code) || !goodVersion(expectedVersion)) return unreadable;
  if (!goodChanges(changes)) return { ok: false, error: { kind: "validation", message: "No changes given" } };
  return run(client, "salon_update_salon", { p_code: code, p_expected_version: expectedVersion, p_changes: changes }, validateSalonChanges(changes), SALON_COLUMN_TO_KEY);
}

// ---- History and restore -----------------------------------------------------------------

type Rpc = string;

async function call(client: SalonEditClient, fn: Rpc, args: Record<string, unknown>, columns?: ReadonlyMap<string, string>): Promise<Reply<unknown>> {
  try {
    const {
      data: { user },
    } = await client.auth.getUser();
    if (!user) return { ok: false, error: { kind: "signin", message: SESSION_EXPIRED_MESSAGE } };
    const { data, error } = await client.rpc(fn as never, args);
    if (error) return { ok: false, error: mapRpcError(error, columns) };
    return { ok: true, data };
  } catch (e) {
    return { ok: false, error: mapRpcError({ code: "", message: e instanceof Error ? e.message : "" }) };
  }
}

const asVersion = (r: Reply<unknown>): EditResult => {
  if (!r.ok) return r;
  const version = (r.data as { version?: unknown } | null)?.version;
  return typeof version === "number" ? { ok: true, version } : { ok: false, error: mapRpcError({ code: "", message: "unexpected reply" }) };
};

const goodTable = (t: unknown): t is string => typeof t === "string" && HISTORY_TABLES.includes(t);
const goodRowId = (id: unknown): id is string => typeof id === "string" && id.length > 0 && id.length <= 80;
const goodAudit = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) > 0;
const columnsOf = (table: string) => (table === "salons" ? SALON_COLUMN_TO_KEY : table === "room_equipment" ? BED_COLUMN_TO_KEY : ROW_KIND_BY_TABLE[table]?.columns);
const RECORD_TABLES = ["equipment_models", "hvac_units", "room_equipment", "fixtures", "doors", "legend_items", "rooms", "lease_documents", "lease_actions", "billbacks", "manual_gap_notes", "gap_resolutions"];

export interface HistoryInput {
  table: string;
  rowId: string;
}

export async function applyHistory(client: SalonEditClient, input: HistoryInput): Promise<Reply<HistoryData>> {
  const { table, rowId } = (input ?? {}) as Partial<HistoryInput>;
  if (!goodTable(table) || !goodRowId(rowId)) return unreadable;
  const r = await call(client, "salon_history", { p_table: table, p_row_id: rowId });
  if (!r.ok) return r;
  const d = r.data as Partial<HistoryData> | null;
  return d && Array.isArray(d.entries) ? { ok: true, data: { entries: d.entries, source: d.source ?? null } } : { ok: false, error: mapRpcError({ code: "", message: "unexpected reply" }) };
}

export interface RestoreValueInput {
  table: string;
  id: string;
  expectedVersion: number;
  column: string;
  auditId: number;
}

export async function applyRestoreValue(client: SalonEditClient, input: RestoreValueInput): Promise<EditResult> {
  const { table, id, expectedVersion, column, auditId } = (input ?? {}) as Partial<RestoreValueInput>;
  if (!goodTable(table) || !goodRowId(id) || !goodVersion(expectedVersion) || typeof column !== "string" || !/^\w{1,40}$/.test(column) || !goodAudit(auditId)) return unreadable;
  return asVersion(await call(client, "salon_restore_value", { p_table: table, p_id: id, p_expected_version: expectedVersion, p_column: column, p_audit_id: auditId }, columnsOf(table)));
}

export type RevertInput = Omit<RestoreValueInput, "auditId">;

export async function applyRevertToSource(client: SalonEditClient, input: RevertInput): Promise<EditResult> {
  const { table, id, expectedVersion, column } = (input ?? {}) as Partial<RevertInput>;
  if (!goodTable(table) || !goodRowId(id) || !goodVersion(expectedVersion) || typeof column !== "string" || !/^\w{1,40}$/.test(column)) return unreadable;
  return asVersion(await call(client, "salon_revert_to_source", { p_table: table, p_id: id, p_expected_version: expectedVersion, p_column: column }, columnsOf(table)));
}

export interface AddHvacInput {
  code: string;
  values: Record<string, unknown>;
}

export async function applyAddHvacUnit(client: SalonEditClient, input: AddHvacInput): Promise<EditResult> {
  const { code, values } = (input ?? {}) as Partial<AddHvacInput>;
  if (typeof code !== "string" || !SALON_CODE.test(code) || !goodChanges(values)) return unreadable;
  const invalid = validateHvacAdd(values);
  if (invalid) return { ok: false, error: invalid };
  return asVersion(await call(client, "salon_add_hvac_unit", { p_code: code, p_values: values }));
}

export interface RemoveHvacInput {
  id: string;
  expectedVersion: number;
}

export async function applyRemoveHvacUnit(client: SalonEditClient, input: RemoveHvacInput): Promise<EditResult> {
  const { id, expectedVersion } = (input ?? {}) as Partial<RemoveHvacInput>;
  if (!isUuid(id) || !goodVersion(expectedVersion)) return unreadable;
  const r = await call(client, "salon_remove_hvac_unit", { p_id: id, p_expected_version: expectedVersion });
  return r.ok ? { ok: true, version: expectedVersion } : r;
}

export interface RestoreRecordInput {
  table: string;
  auditId: number;
}

export async function applyRestoreRecord(client: SalonEditClient, input: RestoreRecordInput): Promise<EditResult> {
  const { table, auditId } = (input ?? {}) as Partial<RestoreRecordInput>;
  if (typeof table !== "string" || !RECORD_TABLES.includes(table) || !goodAudit(auditId)) return unreadable;
  return asVersion(await call(client, "salon_restore_row", { p_table: table, p_audit_id: auditId }));
}

export interface RemovedInput {
  table: string;
  code: string;
}

export async function applyRemovedRecords(client: SalonEditClient, input: RemovedInput): Promise<Reply<RemovedRecord[]>> {
  const { table, code } = (input ?? {}) as Partial<RemovedInput>;
  if (typeof table !== "string" || !RECORD_TABLES.includes(table) || typeof code !== "string" || !(SALON_CODE.test(code) || code === "*")) return unreadable;
  const r = await call(client, "salon_removed_records", { p_table: table, p_salon_code: code });
  return r.ok && Array.isArray(r.data) ? { ok: true, data: r.data as RemovedRecord[] } : r.ok ? { ok: false, error: mapRpcError({ code: "", message: "unexpected reply" }) } : r;
}

// ---- Beds in rooms ---------------------------------------------------------------------------

export interface BedUpdateInput {
  id: string;
  expectedVersion: number;
  changes: Record<string, unknown>;
}

export async function applyBedUpdate(client: SalonEditClient, input: BedUpdateInput): Promise<EditResult> {
  const { id, expectedVersion, changes } = (input ?? {}) as Partial<BedUpdateInput>;
  if (!isUuid(id) || !goodVersion(expectedVersion)) return unreadable;
  if (!goodChanges(changes)) return { ok: false, error: { kind: "validation", message: "No changes given" } };
  const invalid = validateBedChanges(changes);
  if (invalid) return { ok: false, error: invalid };
  return asVersion(await call(client, "salon_update_bed", { p_id: id, p_expected_version: expectedVersion, p_changes: changes }, BED_COLUMN_TO_KEY));
}

export interface BedAddInput {
  roomId: string;
  values: Record<string, unknown>;
}

export async function applyBedAdd(client: SalonEditClient, input: BedAddInput): Promise<EditResult> {
  const { roomId, values } = (input ?? {}) as Partial<BedAddInput>;
  if (!isUuid(roomId) || !goodChanges(values)) return unreadable;
  const invalid = validateBedAdd(values);
  if (invalid) return { ok: false, error: invalid };
  return asVersion(await call(client, "salon_add_bed", { p_room_id: roomId, p_values: values }, BED_COLUMN_TO_KEY));
}

export async function applyBedRemove(client: SalonEditClient, input: RemoveHvacInput): Promise<EditResult> {
  const { id, expectedVersion } = (input ?? {}) as Partial<RemoveHvacInput>;
  if (!isUuid(id) || !goodVersion(expectedVersion)) return unreadable;
  const r = await call(client, "salon_remove_bed", { p_id: id, p_expected_version: expectedVersion });
  return r.ok ? { ok: true, version: expectedVersion } : r;
}

// ---- Fixtures, doors, legend items: one set of calls for the three kinds ----------------------------------

const goodKind = (k: unknown): k is RowKind => typeof k === "string" && Object.prototype.hasOwnProperty.call(ROW_KINDS, k);

export interface RowUpdateInput {
  kind: RowKind;
  id: string;
  expectedVersion: number;
  changes: Record<string, unknown>;
}

export async function applyRowUpdate(client: SalonEditClient, input: RowUpdateInput): Promise<EditResult> {
  const { kind, id, expectedVersion, changes } = (input ?? {}) as Partial<RowUpdateInput>;
  if (!goodKind(kind) || !goodVersion(expectedVersion)) return unreadable;
  const def = ROW_KINDS[kind];
  if (!def.updateRpc) return unreadable;
  const byCode = def.idKind === "code";
  const byKey = def.idKind === "key";
  if (typeof id !== "string" || !(byKey ? MODEL_KEY.test(id) : byCode ? SALON_CODE.test(id) : isUuid(id))) return unreadable;
  if (!goodChanges(changes)) return { ok: false, error: { kind: "validation", message: "No changes given" } };
  const invalid = def.validateChanges(changes);
  if (invalid) return { ok: false, error: invalid };
  return asVersion(await call(client, def.updateRpc, { [byKey ? "p_key" : byCode ? "p_code" : "p_id"]: id, p_expected_version: expectedVersion, p_changes: changes }, def.columns));
}

export interface RowAddInput {
  kind: RowKind;
  code: string;
  values: Record<string, unknown>;
}

export async function applyRowAdd(client: SalonEditClient, input: RowAddInput): Promise<EditResult> {
  const { kind, code, values } = (input ?? {}) as Partial<RowAddInput>;
  if (!goodKind(kind) || !goodChanges(values)) return unreadable;
  const def = ROW_KINDS[kind];
  if (!def.addRpc) return unreadable;
  const perSalon = def.addArg !== "none";
  if (perSalon && (typeof code !== "string" || !SALON_CODE.test(code))) return unreadable;
  const invalid = def.validateAdd(values);
  if (invalid) return { ok: false, error: invalid };
  return asVersion(await call(client, def.addRpc, perSalon ? { p_code: code, p_values: values } : { p_values: values }, def.columns));
}

export interface RowRemoveInput {
  kind: RowKind;
  id: string;
  expectedVersion: number;
}

export async function applyRowRemove(client: SalonEditClient, input: RowRemoveInput): Promise<EditResult> {
  const { kind, id, expectedVersion } = (input ?? {}) as Partial<RowRemoveInput>;
  if (!goodKind(kind) || !goodVersion(expectedVersion)) return unreadable;
  const def = ROW_KINDS[kind];
  const byKey = def.idKind === "key";
  if (byKey ? typeof id !== "string" || !MODEL_KEY.test(id) : !isUuid(id)) return unreadable;
  const removeRpc = def.removeRpc;
  if (!removeRpc) return unreadable;
  const r = await call(client, removeRpc, { [byKey ? "p_key" : "p_id"]: id, p_expected_version: expectedVersion });
  return r.ok ? { ok: true, version: expectedVersion } : r;
}

// ---- Discrepancy register actions and the stale-year setting ------------------------------------------------------

export interface DiscrepancyActionInput {
  id: string;
  expectedVersion: number;
  action: (typeof DISCREPANCY_ACTIONS)[number];
  note: string;
}

export async function applyResolveDiscrepancy(client: SalonEditClient, input: DiscrepancyActionInput): Promise<EditResult> {
  const { id, expectedVersion, action, note } = (input ?? {}) as Partial<DiscrepancyActionInput>;
  if (typeof id !== "string" || !/^[A-Za-z0-9-]{1,20}$/.test(id) || !goodVersion(expectedVersion)) return unreadable;
  const invalid = validateDiscrepancyAction(action, note);
  if (invalid) return { ok: false, error: invalid };
  return asVersion(await call(client, "salon_resolve_discrepancy", { p_id: id, p_expected_version: expectedVersion, p_action: action, p_note: note }));
}

export interface SettingInput {
  key: string;
  expectedVersion: number;
  value: string;
}

export async function applyUpdateSetting(client: SalonEditClient, input: SettingInput): Promise<EditResult> {
  const { key, expectedVersion, value } = (input ?? {}) as Partial<SettingInput>;
  if ((key !== "stale_year" && key !== "computed_gaps") || !goodVersion(expectedVersion)) return unreadable;
  const invalid = key === "stale_year" ? validateStaleYear(value) : validateComputedGaps(value);
  if (invalid) return { ok: false, error: invalid };
  return asVersion(await call(client, "salon_update_setting", { p_key: key, p_expected_version: expectedVersion, p_value: value }));
}

// ---- Documents (Phase 3) ------------------------------------------------------------------------------------------

const noStorage: { ok: false; error: EditError } = { ok: false, error: { kind: "unavailable", message: "File storage is not available here. Nothing was uploaded." } };

export interface PreparedUpload {
  /** Where the browser puts the file. */
  path: string;
  /** The upload address and token Storage issued for exactly that path. */
  signedUrl: string;
  token: string;
  contentType: string;
}

/**
 * Step 1 of an upload. Checks the name and size, then asks Storage (as the signed-in person) for a one-time upload
 * address for <salon code>/<uuid>.<ext>. The file itself never passes through the app: a serverless request body is
 * capped far below 25 MB, so the browser sends it straight to Storage.
 */
export async function applyFilePrepare(client: SalonEditClient, input: { code: unknown; name: unknown; size: unknown }): Promise<Reply<PreparedUpload>> {
  const { code, name, size } = (input ?? {}) as { code?: unknown; name?: unknown; size?: unknown };
  if (typeof code !== "string" || !SALON_CODE.test(code)) return unreadable;
  const bad = validateFileUpload(name, size);
  if (bad) return { ok: false, error: bad };
  if (!client.storage) return noStorage;
  try {
    const {
      data: { user },
    } = await client.auth.getUser();
    if (!user) return { ok: false, error: { kind: "signin", message: SESSION_EXPIRED_MESSAGE } };
    const type = FILE_TYPES[extensionOf(name as string) as string];
    const path = `${code}/${crypto.randomUUID()}.${type.ext}`;
    const { data, error } = await client.storage.from(FILE_BUCKET).createSignedUploadUrl(path);
    if (error || !data) {
      if (/row-level security|not authorized|unauthorized|403/i.test(error?.message ?? "")) return { ok: false, error: { kind: "forbidden", message: "You do not have permission to add files." } };
      if (/jwt|expired/i.test(error?.message ?? "")) return { ok: false, error: { kind: "signin", message: SESSION_EXPIRED_MESSAGE } };
      return { ok: false, error: { kind: "unavailable", message: "The file could not be uploaded. Nothing was saved; try again in a moment." } };
    }
    return { ok: true, data: { path, signedUrl: data.signedUrl, token: data.token, contentType: type.mime } };
  } catch {
    return { ok: false, error: mapRpcError({ code: "", message: "" }) };
  }
}

type RangeFetch = (url: string, init: { headers: Record<string, string> }) => Promise<{ ok: boolean; arrayBuffer(): Promise<ArrayBuffer> }>;

/**
 * Step 2, after the browser has uploaded. Reads the first bytes of the stored object (a ranged read through a short
 * signed link) and refuses a file whose content does not match its extension (it stays unregistered and invisible),
 * then registers it; the database reads the size and type from the stored object itself and checks them again.
 */
export async function applyFileFinish(client: SalonEditClient, input: { code: unknown; path: unknown; name: unknown }, fetcher: RangeFetch = fetch as unknown as RangeFetch): Promise<EditResult> {
  const { code, path, name } = (input ?? {}) as { code?: unknown; path?: unknown; name?: unknown };
  if (typeof code !== "string" || !SALON_CODE.test(code) || typeof path !== "string" || !path.startsWith(`${code}/`) || !/^[\w-]+\/[0-9a-f-]{36}\.[a-z]+$/.test(path)) return unreadable;
  const bad = validateFileUpload(name, 1);
  if (bad) return { ok: false, error: bad };
  if (!client.storage) return noStorage;
  try {
    const {
      data: { user },
    } = await client.auth.getUser();
    if (!user) return { ok: false, error: { kind: "signin", message: SESSION_EXPIRED_MESSAGE } };
    const ext = extensionOf(path) as string;
    const signed = await client.storage.from(FILE_BUCKET).createSignedUrl(path, 60);
    if (signed.error || !signed.data) return { ok: false, error: { kind: "validation", message: "The file was not received. Try again." } };
    const res = await fetcher(signed.data.signedUrl, { headers: { Range: "bytes=0-15" } });
    if (!res.ok) return { ok: false, error: { kind: "validation", message: "The file was not received. Try again." } };
    const head = new Uint8Array(await res.arrayBuffer()).slice(0, 16);
    if (!looksLike(ext, head)) return { ok: false, error: { kind: "validation", message: "The file does not look like a real " + ext.toUpperCase() + " file" } };
    const { data, error } = await client.rpc("salon_register_file", { p_code: code, p_path: path, p_name: (name as string).trim() });
    if (error) return { ok: false, error: mapRpcError(error) };
    const version = (data as { version?: unknown } | null)?.version;
    return typeof version === "number" ? { ok: true, version } : { ok: false, error: mapRpcError({ code: "", message: "unexpected reply" }) };
  } catch (e) {
    return { ok: false, error: mapRpcError({ code: "", message: e instanceof Error ? e.message : "" }) };
  }
}

export async function applyFileList(client: SalonEditClient, input: { code: unknown; removed?: unknown }): Promise<Reply<SalonFile[]>> {
  const { code, removed } = (input ?? {}) as { code?: unknown; removed?: unknown };
  if (typeof code !== "string" || !SALON_CODE.test(code)) return unreadable;
  const r = await call(client, "salon_files", { p_code: code, p_removed: removed === true });
  if (!r.ok) return r;
  return Array.isArray(r.data) ? { ok: true, data: r.data as SalonFile[] } : { ok: false, error: mapRpcError({ code: "", message: "unexpected reply" }) };
}

export async function applyFileHistory(client: SalonEditClient, input: { code: unknown }): Promise<Reply<FileHistoryEntry[]>> {
  const { code } = (input ?? {}) as { code?: unknown };
  if (typeof code !== "string" || !SALON_CODE.test(code)) return unreadable;
  const r = await call(client, "salon_file_history", { p_code: code });
  if (!r.ok) return r;
  return Array.isArray(r.data) ? { ok: true, data: r.data as FileHistoryEntry[] } : { ok: false, error: mapRpcError({ code: "", message: "unexpected reply" }) };
}

export async function applyFileRemove(client: SalonEditClient, input: { id: unknown; expectedVersion: unknown }): Promise<EditResult> {
  const { id, expectedVersion } = (input ?? {}) as { id?: unknown; expectedVersion?: unknown };
  if (!isUuid(id) || !goodVersion(expectedVersion)) return unreadable;
  const r = await call(client, "salon_remove_file", { p_id: id, p_expected_version: expectedVersion });
  return r.ok ? asVersion(r) : r;
}

export async function applyFileRestore(client: SalonEditClient, input: { id: unknown; expectedVersion: unknown }): Promise<EditResult> {
  const { id, expectedVersion } = (input ?? {}) as { id?: unknown; expectedVersion?: unknown };
  if (!isUuid(id) || !goodVersion(expectedVersion)) return unreadable;
  const r = await call(client, "salon_restore_file", { p_id: id, p_expected_version: expectedVersion });
  return r.ok ? asVersion(r) : r;
}

/** A link that works for five minutes, signed for the person who asked (the database says whether they may). */
export async function applyFileUrl(client: SalonEditClient, input: { id: unknown }): Promise<Reply<{ url: string }>> {
  const { id } = (input ?? {}) as { id?: unknown };
  if (!isUuid(id)) return unreadable;
  if (!client.storage) return noStorage;
  const found = await call(client, "salon_file_path", { p_id: id });
  if (!found.ok) return found;
  const f = found.data as { path?: unknown; name?: unknown } | null;
  if (!f || typeof f.path !== "string" || typeof f.name !== "string") return { ok: false, error: mapRpcError({ code: "", message: "unexpected reply" }) };
  try {
    const { data, error } = await client.storage.from(FILE_BUCKET).createSignedUrl(f.path, SIGNED_URL_SECONDS, { download: f.name });
    if (error || !data) return { ok: false, error: { kind: "unavailable", message: "The file could not be opened. Try again in a moment." } };
    return { ok: true, data: { url: data.signedUrl } };
  } catch {
    return { ok: false, error: { kind: "unavailable", message: "The file could not be opened. Try again in a moment." } };
  }
}
