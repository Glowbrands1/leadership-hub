import "server-only";

import { isUuid, mapRpcError, validateHvacChanges, type DbError, type EditResult } from "./edit";

export interface HvacUpdateInput {
  id: string;
  expectedVersion: number;
  changes: Record<string, unknown>;
}

/** The parts of a Supabase client the edit path uses, so tests can supply a stand-in. */
export interface SalonEditClient {
  auth: { getUser(): PromiseLike<{ data: { user: unknown } }> };
  rpc(fn: "salon_update_hvac_unit", args: { p_id: string; p_expected_version: number; p_changes: Record<string, unknown> }): PromiseLike<{
    data: unknown;
    error: DbError | null;
  }>;
}

/**
 * Saves one HVAC unit change as the signed-in person. Everything arrives from the
 * browser, so the shape is checked again here; the database then checks the role, the
 * version and each value. Never uses a service key: the person's own session is what the
 * database sees, which is also what the audit log records.
 */
export async function applyHvacUpdate(client: SalonEditClient, input: HvacUpdateInput): Promise<EditResult> {
  const { id, expectedVersion, changes } = (input ?? {}) as Partial<HvacUpdateInput>;
  if (!isUuid(id) || !Number.isInteger(expectedVersion) || (expectedVersion as number) < 1) {
    return { ok: false, error: { kind: "validation", message: "That change could not be read. Reload the page and try again." } };
  }
  if (!changes || typeof changes !== "object" || Array.isArray(changes)) {
    return { ok: false, error: { kind: "validation", message: "No changes given" } };
  }
  const invalid = validateHvacChanges(changes);
  if (invalid) return { ok: false, error: invalid };

  try {
    const {
      data: { user },
    } = await client.auth.getUser();
    if (!user) return { ok: false, error: { kind: "signin", message: "Your session has expired. Sign in again, then retry." } };
    const { data, error } = await client.rpc("salon_update_hvac_unit", { p_id: id, p_expected_version: expectedVersion as number, p_changes: changes });
    if (error) return { ok: false, error: mapRpcError(error) };
    const version = (data as { version?: unknown } | null)?.version;
    return typeof version === "number" ? { ok: true, version } : { ok: false, error: mapRpcError({ code: "", message: "unexpected reply" }) };
  } catch (e) {
    // The database could not be reached (network, DNS, timeout): a temporary problem, never "no access".
    return { ok: false, error: mapRpcError({ code: "", message: e instanceof Error ? e.message : "" }) };
  }
}
