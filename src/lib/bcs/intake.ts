import { createHash, timingSafeEqual } from "node:crypto";
import type { BcsParsed } from "./parse";
import { MAX_BCS_FILE_BYTES, prepareBcsFile } from "./prepare";

/**
 * THE NIGHTLY BCS REPORT BUILD UPLOADS ITS WORKBOOK (POST /api/reporting/bcs-intake).
 *
 * Machine to machine: the report server has no Hub session, so the sign-in proxy leaves exactly this path alone
 * (src/proxy.ts) and this handler guards it, in order, before anything is read or written:
 *  1. configured: BCS_INTAKE_SECRET (32+ characters) and the Hub's database settings; else 404, as if the route did not exist;
 *  2. too many wrong keys lately from this caller: 429 (per server instance, like src/lib/assistant/ratelimit.ts);
 *  3. `Authorization: Bearer <key>`, compared constant-time on SHA-256 digests: else 401;
 *  4. the body, capped while it is read (413), as multipart/form-data (field "file") or a raw body named by X-File-Name;
 *  5. prepareBcsFile: the SAME checks and parser as a hub admin's Import on Financials (.xlsx, 3 MB, zip/macro guard,
 *     workbook reader, BCS parser, the seven stores): a refused file is 422 with the parser's own message;
 *  6. ONE database call, public.bcs_figures_import_machine (service role): the same validation and duplicate check as
 *     the admin import. The same file again answers "duplicate" and changes nothing.
 * The key is never logged or echoed; a response never carries a figure. Pure apart from the injected store.
 */

export const MIN_BCS_INTAKE_SECRET_LENGTH = 32;
/** Multipart framing around the file: boundaries, part headers, a file name. */
const MULTIPART_OVERHEAD = 64 * 1024;
/** Wrong keys allowed per caller in the window before it is refused outright (429). */
export const MAX_FAILED_KEYS = 10;
export const FAILED_KEY_WINDOW_MS = 15 * 60 * 1000;

type Env = Record<string, string | undefined>;

export interface BcsIntakeConfig {
  key: string;
}

/** Null (the route is off: 404) unless the secret is long enough and the Hub can reach its database (`storeReady`). */
export function bcsIntakeConfig(env: Env, storeReady: boolean): BcsIntakeConfig | null {
  const key = (env.BCS_INTAKE_SECRET ?? "").trim();
  if (key.length < MIN_BCS_INTAKE_SECRET_LENGTH || !storeReady) return null;
  return { key };
}

/** What public.bcs_figures_import_machine answers. `refused`: the database's own validation (22023), with its message. */
export type BcsStoreResult = { ok: true; status: "imported" | "duplicate" } | { ok: false; refused?: string };

export interface BcsSaveInput {
  fileName: string;
  sha256: string;
  parsed: BcsParsed;
}

export interface BcsIntakeDeps {
  config: BcsIntakeConfig | null;
  store: (input: BcsSaveInput) => Promise<BcsStoreResult>;
  now?: () => number;
}

export type BcsIntakeBody =
  | { ok: true; status: "imported" | "duplicate"; asOf: string; sheets: string[]; stores: number; skipped: string[] }
  | { ok: false; error: string };
export type BcsIntakeStatus = 200 | 400 | 401 | 404 | 413 | 422 | 429 | 500;
export interface BcsIntakeResult {
  status: BcsIntakeStatus;
  body: BcsIntakeBody | { ok: true; secretSet: boolean; databaseSet: boolean };
  retryAfterSec?: number;
}

/* ── Wrong-key limiter (per instance; a rough brake on guessing, the 32+ character key is the real protection) ── */
const failures = new Map<string, number[]>();

export function resetBcsIntakeLimiter() {
  failures.clear();
}

function callerOf(headers: Headers): string {
  return (headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || headers.get("x-real-ip")?.trim() || "unknown";
}

function blockedFor(caller: string, now: number): number | null {
  const recent = (failures.get(caller) ?? []).filter((t) => now - t < FAILED_KEY_WINDOW_MS);
  failures.set(caller, recent);
  if (recent.length === 0) failures.delete(caller);
  return recent.length >= MAX_FAILED_KEYS ? Math.ceil((recent[0] + FAILED_KEY_WINDOW_MS - now) / 1000) : null;
}

function recordFailure(caller: string, now: number) {
  failures.set(caller, [...(failures.get(caller) ?? []), now]);
  if (failures.size > 5000) for (const [k, v] of failures) if (!v.some((t) => now - t < FAILED_KEY_WINDOW_MS)) failures.delete(k);
}

const digest = (value: string) => createHash("sha256").update(value).digest();

function keyMatches(headers: Headers, key: string): boolean {
  const presented = /^Bearer\s+(.+)$/i.exec(headers.get("authorization") ?? "")?.[1]?.trim() ?? "";
  // Comparing fixed-length digests keeps the comparison constant-time whatever was presented.
  return presented.length > 0 && timingSafeEqual(digest(presented), digest(key));
}

const refuse = (status: BcsIntakeStatus, error: string, retryAfterSec?: number): BcsIntakeResult => ({ status, body: { ok: false, error }, retryAfterSec });

/** Steps 1–3, shared by POST and GET. Null when the caller may go on. */
function gate(req: Request, deps: BcsIntakeDeps): BcsIntakeResult | null {
  if (!deps.config) return refuse(404, "not found");
  const now = (deps.now ?? Date.now)();
  const caller = callerOf(req.headers);
  const wait = blockedFor(caller, now);
  if (wait !== null) return refuse(429, "too many attempts with a wrong key; try again later", wait);
  if (!keyMatches(req.headers, deps.config.key)) {
    recordFailure(caller, now);
    return refuse(401, "the intake key was not accepted");
  }
  return null;
}

/** Reads the body, stopping as soon as it passes `limit` bytes. Null when it is larger. */
async function readCapped(req: Request, limit: number): Promise<Uint8Array | null> {
  const declared = Number(req.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > limit) return null;
  if (!req.body) return new Uint8Array();
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}

const TOO_LARGE = "The file is larger than 3 MB, which a BCS report never is. Nothing was imported.";

/** The file's name and bytes from a multipart body (field "file") or a raw body named by X-File-Name. */
async function readFile(req: Request): Promise<{ name: string; bytes: Uint8Array } | BcsIntakeResult> {
  const type = (req.headers.get("content-type") ?? "").toLowerCase();
  const multipart = type.startsWith("multipart/form-data");
  const raw = await readCapped(req, MAX_BCS_FILE_BYTES + (multipart ? MULTIPART_OVERHEAD : 0));
  if (raw === null) return refuse(413, TOO_LARGE);
  if (multipart) {
    let form: FormData;
    try {
      form = await new Response(raw as BodyInit, { headers: { "content-type": req.headers.get("content-type") ?? "" } }).formData();
    } catch {
      return refuse(400, "the upload could not be read as multipart/form-data");
    }
    const files = form.getAll("file").filter((f): f is File => typeof f === "object" && f !== null && "arrayBuffer" in f);
    if (files.length !== 1) return refuse(400, 'send exactly one file in the form field "file"');
    if (files[0].size > MAX_BCS_FILE_BYTES) return refuse(413, TOO_LARGE);
    return { name: files[0].name, bytes: new Uint8Array(await files[0].arrayBuffer()) };
  }
  let name = "";
  try {
    name = decodeURIComponent(req.headers.get("x-file-name") ?? "").trim();
  } catch {
    name = "";
  }
  if (!name) return refuse(400, "name the file in the X-File-Name header (or send multipart/form-data with the field \"file\")");
  return { name, bytes: raw };
}

export async function receiveBcsIntake(req: Request, deps: BcsIntakeDeps): Promise<BcsIntakeResult> {
  const stop = gate(req, deps);
  if (stop) return stop;

  const upload = await readFile(req);
  if ("status" in upload) return upload;
  // Strip any folder part and control characters from the name; the database checks it again.
  const name = upload.name.split(/[\\/]/).pop()!.replace(/[\u0000-\u001f\u007f]/g, "");

  const prep = await prepareBcsFile(name, upload.bytes);
  if (!prep.ok) return refuse(prep.reason === "too_large" ? 413 : 422, prep.message);

  let stored: BcsStoreResult;
  try {
    stored = await deps.store({ fileName: prep.file, sha256: prep.sha256, parsed: prep.parsed });
  } catch {
    stored = { ok: false };
  }
  if (!stored.ok) {
    return stored.refused
      ? refuse(422, `The report was refused: ${stored.refused}`)
      : refuse(500, "The report could not be saved just now. Nothing was imported; try again in a minute.");
  }
  const p = prep.parsed;
  return { status: 200, body: { ok: true, status: stored.status, asOf: p.asOf, sheets: prep.sheets, stores: prep.stores, skipped: p.skipped } };
}

/**
 * GET: whether the route is set up, for the report server to check before its first upload. Behind the same key, so it
 * needs BCS_INTAKE_SECRET to be set; with the secret unset it answers 404 like POST. True/false only, never a value.
 */
export async function bcsIntakeStatus(req: Request, env: Env, storeReady: boolean, now?: () => number): Promise<BcsIntakeResult> {
  const key = (env.BCS_INTAKE_SECRET ?? "").trim();
  const secretSet = key.length >= MIN_BCS_INTAKE_SECRET_LENGTH;
  const stop = gate(req, { config: secretSet ? { key } : null, store: async () => ({ ok: false }), now });
  if (stop) return stop;
  return { status: 200, body: { ok: true, secretSet, databaseSet: storeReady } };
}
