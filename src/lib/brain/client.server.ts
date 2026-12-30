import "server-only";

import { MAX_HISTORY, parseHistory, parsePending, plainMessage, type HistoryItem, type Pending } from "./approvals";
import { BRAIN_ROLES, OPS_BRANDS, type Access, type Catalog } from "./autofill";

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

async function call(body: Record<string, unknown>, timeoutMs = 15_000): Promise<{ ok: true; data: Record<string, unknown> } | Failure> {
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
      signal: AbortSignal.timeout(timeoutMs),
    });
    data = await res.json().catch(() => null);
  } catch {
    return { ok: false, message: "Company Brain did not answer. Please try again in a minute." };
  }
  if (res.status === 401 || res.status === 403) return { ok: false, message: "Company Brain refused the Hub's leadership key (BRAIN_LEADERSHIP_KEY)." };
  if (res.status === 400 && isRecord(data) && data.error === "Unknown action.") return { ok: false, message: "This version of Company Brain does not offer that yet. It needs updating first." };
  // Nothing to undo, already decided, changed since: said in the brain's words, unless they hold a key.
  if ([400, 404, 409].includes(res.status) && isRecord(data) && typeof data.error === "string" && !data.error.includes(config.key) && !/\bgb_/.test(data.error)) {
    return { ok: false, message: `Company Brain: ${plainMessage(data.error).slice(0, 300)}` };
  }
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

/**
 * The brain's departments, which of them are private, and which one each L10 room belongs to.
 */
export async function getBrainDepartments(): Promise<({ ok: true } & Catalog) | Failure> {
  const res = await call({ action: "departments" });
  if (!res.ok) return res;
  const departments = texts(res.data.departments);
  // Without the private ones named, a leader's own folder would be suggested to other leaders.
  if (!departments.length || !Array.isArray(res.data.privateDepartments) || !isRecord(res.data.roomDepartment)) return unexpected("departments", res.data);
  const rooms = Object.fromEntries(Object.entries(res.data.roomDepartment).filter((e): e is [string, string] => typeof e[1] === "string"));
  return { ok: true, departments, private: texts(res.data.privateDepartments), rooms };
}

export interface BrainKey {
  id: string;
  name: string;
  live: boolean;
  /** One of the brain's own (Leadership, District manager, Demo): nobody's link. Only its confidential flag can change. */
  builtIn: boolean;
  access: Access;
}

/** Each person's own notes folder. Always theirs, so the page does not show it. */
const ownNotes = (name: string) => `Notes: ${name.trim()}`;
const isOwnNotes = (d: string) => d.startsWith("Notes:");
const texts = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

function accessOf(k: Record<string, unknown>): Access {
  const brands = OPS_BRANDS.filter((b) => texts(k.brands).includes(b));
  return {
    role: BRAIN_ROLES.find((r) => r === k.role) ?? "staff",
    company: brands.length === 2 ? "both" : (brands[0] ?? null),
    departments: texts(k.read_departments).filter((d) => !isOwnNotes(d)),
    writes: texts(k.write_departments).filter((d) => !isOwnNotes(d)),
    stores: texts(k.stores),
    hub: k.role === "leadership" || k.hub_access === true,
    confidential: k.confidential === true,
  };
}

/** Every key the brain knows: whose it is, whether it works and what it allows. Anything else it sends is dropped here. */
export async function listBrainKeys(): Promise<{ ok: true; keys: BrainKey[] } | Failure> {
  const res = await call({ action: "list" });
  if (!res.ok) return res;
  if (!Array.isArray(res.data.keys)) return unexpected("list", res.data);
  const keys: BrainKey[] = [];
  for (const k of res.data.keys) {
    const id = isRecord(k) ? idOf(k) : null;
    if (!isRecord(k) || !id) return unexpected("list", k);
    keys.push({ id, name: typeof k.name === "string" ? k.name : "Unnamed", live: !k.revoked_at, builtIn: k.managed === "env", access: accessOf(k) });
  }
  return { ok: true, keys };
}

/**
 * Access in the brain's words. The departments replace the key's whole list there, so the person's own notes folder goes
 * along.
 */
function toFields(name: string, a: Access, hubMemberName: string) {
  const own = ownNotes(name);
  // opsBrand takes one brand, so it is left out for both: the departments say so.
  return { role: a.role, ...(a.company && a.company !== "both" ? { opsBrand: a.company } : {}), readDepartments: [...a.departments, own], writeDepartments: [...a.writes, own], stores: a.stores, hubAccess: a.hub, hubMemberName, confidential: a.confidential };
}

const same = (a: unknown, b: unknown) => JSON.stringify(Array.isArray(a) ? [...a].sort() : a) === JSON.stringify(Array.isArray(b) ? [...b].sort() : b);

/** True when a key allows more than was asked for, or lacks the confidential setting or stores that were. */
const differs = (asked: Access, got: Access) =>
  got.role !== asked.role ||
  got.confidential !== asked.confidential ||
  !same(got.stores, asked.stores) ||
  (asked.role !== "leadership" &&
    ((got.hub && !asked.hub) || got.departments.some((d) => !asked.departments.includes(d)) || got.writes.some((d) => !asked.writes.includes(d))));

export async function createBrainKey(name: string, access: Access, hubMemberName: string): Promise<{ ok: true; id: string; url: string; access: Access } | Failure> {
  const res = await call({ action: "create", name, ...toFields(name, access, hubMemberName) });
  if (!res.ok) return res;
  const created = res.data.key;
  const id = isRecord(created) ? idOf(created) : null;
  if (!isRecord(created) || !id) return unexpected("create", created);
  // AccessKeyRecord in the brain's src/lib/access-keys.ts.
  const secret = created.key_value;
  if (typeof secret !== "string" || !secret) {
    // A key nobody can be given is only a risk: take it back.
    await revokeBrainKey(id);
    return unexpected("create", created);
  }
  const got = accessOf(created);
  // An older brain ignores stores, and a link without them shows every store.
  if ((Array.isArray(created.read_departments) && differs(access, got)) || !same(got.stores, access.stores)) {
    const undone = await revokeBrainKey(id);
    return { ok: false, message: undone.ok ? "Company Brain did not apply the access you chose, so the link was cancelled." : `Company Brain did not apply the access you chose, and the link could not be cancelled. Revoke key ${id} in Company Brain.` };
  }
  return { ok: true, id, url: `${brainConfig()!.url}/mcp/${encodeURIComponent(secret)}`, access: Array.isArray(created.read_departments) ? got : access };
}

/** Changes what an existing key allows, sending only what changed. The link stays the same. */
export async function updateBrainKey({ id, name, access: before }: Pick<BrainKey, "id" | "name" | "access">, after: Access, hubMemberName: string): Promise<{ ok: true; access: Access } | Failure> {
  const was = toFields(name, before, hubMemberName) as Record<string, unknown>;
  const wanted = toFields(name, after, hubMemberName);
  const changed: Record<string, unknown> = Object.fromEntries(Object.entries(wanted).filter(([k, v]) => !same(v, was[k])));
  // On its own, a new role resets the departments to that role's defaults, and new departments make the brain work the
  // brand out again. So these always go together.
  // A change to both brands shows only in the departments: there is no opsBrand for it.
  if (changed.role || changed.readDepartments || changed.writeDepartments || after.company !== before.company) {
    const { readDepartments, writeDepartments, opsBrand } = wanted;
    Object.assign(changed, { readDepartments, writeDepartments }, opsBrand && { opsBrand });
  }
  // Turning L10 rooms on needs to say whose.
  if (changed.hubAccess) changed.hubMemberName = hubMemberName;
  if (Object.keys(changed).length === 0) return { ok: true, access: before };
  const res = await call({ action: "update", id, ...changed });
  if (!res.ok) return res;
  const listed = await listBrainKeys();
  const now = listed.ok ? listed.keys.find((k) => k.id === id)?.access : undefined;
  if (!now) return { ok: false, message: "Company Brain took the change, but could not show the result. Refresh the page to check it." };
  const applied = (Object.keys(after) as (keyof Access)[]).every((k) => same(now[k], after[k]));
  return !applied ? { ok: false, message: "Company Brain did not apply all of that. Refresh the page to see what the link allows now." } : { ok: true, access: now };
}

/** The only thing that can change on a built-in key. */
export async function setBuiltInConfidential(id: string, confidential: boolean): Promise<{ ok: true } | Failure> {
  const res = await call({ action: "update", id, confidential });
  if (!res.ok) return res;
  return isRecord(res.data.key) && res.data.key.confidential === confidential ? { ok: true } : { ok: false, message: "Company Brain did not apply that. Refresh the page." };
}

export async function revokeBrainKey(id: string): Promise<{ ok: true } | Failure> {
  const res = await call({ action: "revoke", id });
  return res.ok ? { ok: true } : res;
}

/* ── Approvals. Always read from the brain, never stored here: Claude, ChatGPT and Grok work the same list. ── */

/** Listing first imports new drafts from the brain's GitHub repository. */
const READ_TIMEOUT = 45_000;
/** Decisions queue behind each other there and write to GitHub; the brain gives itself 120 seconds. */
const DECIDE_TIMEOUT = 125_000;

export async function listPending(): Promise<({ ok: true } & Pending) | Failure> {
  const res = await call({ action: "pending" }, READ_TIMEOUT);
  if (!res.ok) return res;
  const pending = parsePending(res.data);
  return pending ? { ok: true, ...pending } : unexpected("pending", res.data);
}

export async function listHistory(): Promise<{ ok: true; items: HistoryItem[] } | Failure> {
  const res = await call({ action: "history", limit: MAX_HISTORY }, READ_TIMEOUT);
  if (!res.ok) return res;
  const items = parseHistory(res.data);
  return items ? { ok: true, items } : unexpected("history", res.data);
}

export type Decision =
  | { action: "approve"; id: string }
  | { action: "skip"; id: string; reason?: string }
  | { action: "edit"; id: string; text: string }
  | { action: "undo" }
  | { action: "set_auto_approve"; department: string; on: boolean };

/** `actor` is the signed-in leader's name, which the brain records. `undone` is the history id an undo took back. */
export async function decide(decision: Decision, actor: string): Promise<{ ok: true; undone: string | null } | Failure> {
  const res = await call({ ...decision, actor }, DECIDE_TIMEOUT);
  if (!res.ok) return res;
  return { ok: true, undone: isRecord(res.data.undone) ? idOf(res.data.undone) : null };
}
