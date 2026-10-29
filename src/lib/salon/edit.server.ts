import "server-only";

import {
  SALON_CODE,
  SALON_COLUMN_TO_KEY,
  SESSION_EXPIRED_MESSAGE,
  isUuid,
  mapRpcError,
  validateHvacChanges,
  validateSalonChanges,
  type DbError,
  type EditError,
  type EditResult,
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
  auth: { getUser(): PromiseLike<{ data: { user: unknown } }> };
  rpc(fn: "salon_update_hvac_unit" | "salon_update_salon", args: Record<string, unknown>): PromiseLike<{ data: unknown; error: DbError | null }>;
}

const unreadable: EditResult = { ok: false, error: { kind: "validation", message: "That change could not be read. Reload the page and try again." } };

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
