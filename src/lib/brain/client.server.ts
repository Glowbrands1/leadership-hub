import "server-only";

import type { BrainRole, OpsBrand } from "./autofill";

/**
 * The Company Brain's admin API: POST {BRAIN_URL}/api/admin with the leadership key in the body. Server only. The key,
 * and any personal key the brain sends back in a list, never leave this file; only a newly created link is returned.
 */
type Env = Record<string, string | undefined>;
type Failure = { ok: false; message: string };

export function brainConfig(env: Env = process.env): { url: string; key: string } | null {
  const key = env.BRAIN_LEADERSHIP_KEY?.trim();
  try {
    const url = new URL(env.BRAIN_URL?.trim() ?? "");
    const local = env.NODE_ENV !== "production" && url.protocol === "http:" && url.hostname === "localhost";
    if (!key || (url.protocol !== "https:" && !local)) return null;
    return { url: (url.origin + url.pathname).replace(/\/+$/, ""), key };
  } catch {
    return null;
  }
}

async function call(body: Record<string, unknown>): Promise<{ ok: true; data: Record<string, unknown> } | Failure> {
  const config = brainConfig();
  if (!config) return { ok: false, message: "Company Brain is not connected: BRAIN_URL and BRAIN_LEADERSHIP_KEY are not set." };
  let res: Response;
  let data: unknown;
  try {
    res = await fetch(`${config.url}/api/admin`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...body, key: config.key }),
      cache: "no-store",
      // Never carry the leadership key to another address.
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
    data = await res.json().catch(() => null);
  } catch {
    return { ok: false, message: "Company Brain did not answer. Please try again in a minute." };
  }
  // The brain's own text is not repeated: it could echo a key.
  if (res.status === 401 || res.status === 403) return { ok: false, message: "Company Brain refused the Hub's leadership key (BRAIN_LEADERSHIP_KEY)." };
  if (!res.ok || !isRecord(data) || data.error || data.ok === false) return { ok: false, message: `Company Brain could not do that (status ${res.status}).` };
  return { ok: true, data };
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const idOf = (v: Record<string, unknown>) => ((typeof v.id === "string" && v.id) || typeof v.id === "number" ? String(v.id) : null);

/** The answer did not look as expected: log its field names (never values) so the mapping can be corrected. */
function unexpected(action: string, value: unknown): Failure {
  console.error(`Company Brain "${action}": unexpected answer, fields: ${isRecord(value) ? Object.keys(value).join(", ") : typeof value}`);
  return { ok: false, message: "Company Brain answered in a form the Hub does not recognise." };
}

export interface BrainKey {
  id: string;
  name: string;
  live: boolean;
}

/** Every key the brain knows: id, name and whether it works. Anything else it sends is dropped here. */
export async function listBrainKeys(): Promise<{ ok: true; keys: BrainKey[] } | Failure> {
  const res = await call({ action: "list" });
  if (!res.ok) return res;
  if (!Array.isArray(res.data.keys)) return unexpected("list", res.data);
  const keys: BrainKey[] = [];
  for (const k of res.data.keys) {
    const id = isRecord(k) ? idOf(k) : null;
    if (!isRecord(k) || !id) return unexpected("list", k);
    const revoked = !!(k.revoked || k.revokedAt || k.revoked_at) || k.active === false || k.status === "revoked";
    keys.push({ id, name: typeof k.name === "string" ? k.name : "Unnamed", live: !revoked });
  }
  return { ok: true, keys };
}

export interface NewBrainKey {
  name: string;
  role: BrainRole;
  opsBrand: OpsBrand;
  hubAccess: boolean;
  hubMemberName: string;
}

export async function createBrainKey(input: NewBrainKey): Promise<{ ok: true; id: string; url: string } | Failure> {
  const { name, role, opsBrand, hubAccess, hubMemberName } = input;
  const res = await call({ action: "create", name, role, opsBrand, hubAccess, hubMemberName });
  if (!res.ok) return res;
  const created = res.data.key;
  const id = isRecord(created) ? idOf(created) : null;
  if (!isRecord(created) || !id) return unexpected("create", created);
  const secret = [created.key, created.token, created.secret].find((v): v is string => typeof v === "string" && v.length > 0);
  if (!secret) {
    // A key nobody can be given is only a risk: take it back.
    await revokeBrainKey(id);
    return unexpected("create", created);
  }
  return { ok: true, id, url: `${brainConfig()!.url}/mcp/${encodeURIComponent(secret)}` };
}

export async function revokeBrainKey(id: string): Promise<{ ok: true } | Failure> {
  const res = await call({ action: "revoke", id });
  return res.ok ? { ok: true } : res;
}
