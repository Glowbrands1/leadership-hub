/**
 * The server side of L10 file attachments, as the signed-in person (never a service key). Each step takes the person's
 * Storage client, so the bucket's policies decide who may add and open files, and tests can supply a stand-in.
 *
 *   prepare  checks name, size, meeting and issue id, then asks Storage for a one-time upload address for exactly
 *            <meeting key>/<issue id>/<random>-<clean name> (the file goes from the browser straight to Storage:
 *            a serverless body is capped at 4.5 MB).
 *   finish   reads the first bytes of the stored object and refuses one that does not look like its extension, then
 *            returns the reference {name, path, size, uploadedBy} the issue keeps.
 *   open     signs a link for one hour, only for a path inside the meeting, and only if Storage lets this person read it.
 */
import { fixtureFiles } from "./files.fixture";
import {
  ISSUE_ID,
  L10_BUCKET,
  L10_LINK_SECONDS,
  L10_MAX_BYTES,
  MISSING_FILE_MESSAGE,
  buildPath,
  downloadName,
  FILE_TYPES,
  extensionOf,
  fail,
  looksLike,
  parseNewPath,
  parseOpenPath,
  validateL10Upload,
  type L10Reply,
} from "./files";
import { isMeetingKey } from "./config";
import type { IssueFile } from "./types";

export interface FilesClient {
  auth: { getUser(): PromiseLike<{ data: { user: { user_metadata?: Record<string, unknown> | null; email?: string | null } | null } }> };
  storage?: {
    from(bucket: string): {
      createSignedUploadUrl(path: string): PromiseLike<{ data: { signedUrl: string; token: string; path: string } | null; error: { message: string } | null }>;
      createSignedUrl(path: string, expiresIn: number, options?: { download?: string | boolean }): PromiseLike<{ data: { signedUrl: string } | null; error: { message: string } | null }>;
    };
  };
}

export interface Ctx {
  client: FilesClient | null;
  /** Fixture mode only (set by the Server Action from MEETINGS_DATA_SOURCE, never on production). */
  fixture: boolean;
  random?: () => string;
}

const SESSION_EXPIRED = "Your sign-in has expired. Reload the page and sign in again.";
const NO_STORAGE = "File storage is not available here. Nothing was uploaded.";
const randomPart = () => crypto.randomUUID().replace(/-/g, "").slice(0, 12);

export type Prepared =
  | { mode: "storage"; path: string; signedUrl: string; contentType: string }
  | { mode: "fixture"; path: string; contentType: string };

const storageError = (message: string | undefined, fallback: string): L10Reply<never> => {
  const m = message ?? "";
  if (/row-level security|not authorized|unauthorized|403|forbidden/i.test(m)) return fail("forbidden", "You do not have permission to add files to this meeting.");
  if (/jwt|expired/i.test(m)) return fail("signin", SESSION_EXPIRED);
  return fail("unavailable", fallback);
};

export async function prepareUpload(ctx: Ctx, input: { key: unknown; issueId: unknown; name: unknown; size: unknown }): Promise<L10Reply<Prepared>> {
  const { key, issueId, name, size } = input ?? ({} as typeof input);
  if (typeof key !== "string" || !isMeetingKey(key) || typeof issueId !== "string" || !ISSUE_ID.test(issueId)) return fail("validation", "That file could not be read. Reload the page and try again.");
  const bad = validateL10Upload(name, size);
  if (bad) return { ok: false, error: bad };
  const ext = FILE_TYPES[extensionOf(name as string) as string];
  const path = buildPath(key, issueId, (ctx.random ?? randomPart)(), name as string);
  if (!path) return fail("validation", "That file could not be read. Reload the page and try again.");
  if (ctx.fixture) return { ok: true, data: { mode: "fixture", path, contentType: ext.mime } };
  if (!ctx.client?.storage) return fail("unavailable", NO_STORAGE);
  try {
    const { data, error } = await ctx.client.storage.from(L10_BUCKET).createSignedUploadUrl(path);
    if (error || !data) return storageError(error?.message, "The file could not be uploaded. Nothing was saved; try again in a moment.");
    return { ok: true, data: { mode: "storage", path, signedUrl: data.signedUrl, contentType: ext.mime } };
  } catch {
    return fail("unavailable", "The file could not be uploaded. Nothing was saved; try again in a moment.");
  }
}

type RangeFetch = (url: string, init: { headers: Record<string, string> }) => Promise<{ ok: boolean; status?: number; headers: { get(name: string): string | null }; arrayBuffer(): Promise<ArrayBuffer> }>;

const firstName = (u: { user_metadata?: Record<string, unknown> | null; email?: string | null }): string | undefined => {
  const full = u.user_metadata?.full_name ?? u.user_metadata?.name;
  const raw = typeof full === "string" && full.trim() ? full.trim().split(/\s+/)[0] : u.email?.split("@")[0];
  return raw ? raw.slice(0, 40) : undefined;
};

export async function finishUpload(
  ctx: Ctx,
  input: { key: unknown; issueId: unknown; path: unknown; name: unknown },
  fetcher: RangeFetch = fetch as unknown as RangeFetch,
): Promise<L10Reply<IssueFile>> {
  const { key, issueId, path, name } = input ?? ({} as typeof input);
  const parsed = parseNewPath(path);
  if (!parsed || parsed.key !== key || parsed.issueId !== issueId) return fail("validation", "That file could not be read. Reload the page and try again.");
  const bad = validateL10Upload(name, 1);
  if (bad) return { ok: false, error: bad };
  const ext = FILE_TYPES[parsed.ext]?.ext as string;
  if (extensionOf(name as string) && FILE_TYPES[extensionOf(name as string) as string]?.ext !== ext) return fail("validation", "The file type does not match its name.");
  const notReceived = fail("validation", "The file was not received. Try again.");
  const notReal = fail("validation", `The file does not look like a real ${ext.toUpperCase()} file, so it was not attached.`);
  let head: Uint8Array;
  let size: number;
  let uploadedBy: string | undefined;
  try {
    if (ctx.fixture) {
      const obj = fixtureFiles().get(path as string);
      if (!obj) return notReceived;
      head = obj.bytes.slice(0, 16);
      size = obj.bytes.length;
      uploadedBy = "Test user";
    } else {
      if (!ctx.client?.storage) return fail("unavailable", NO_STORAGE);
      const {
        data: { user },
      } = await ctx.client.auth.getUser();
      if (!user) return fail("signin", SESSION_EXPIRED);
      uploadedBy = firstName(user);
      const signed = await ctx.client.storage.from(L10_BUCKET).createSignedUrl(path as string, 60);
      if (signed.error || !signed.data) return notReceived;
      const res = await fetcher(signed.data.signedUrl, { headers: { Range: "bytes=0-15" } });
      if (!res.ok) return notReceived;
      head = new Uint8Array(await res.arrayBuffer()).slice(0, 16);
      // "bytes 0-15/12345": the stored object's real size, not what the browser claimed.
      const total = Number(/\/(\d+)\s*$/.exec(res.headers.get("content-range") ?? "")?.[1]);
      if (!Number.isFinite(total) || total <= 0) return fail("validation", "The file could not be checked. Try again.");
      size = total;
    }
  } catch {
    return fail("unavailable", "The file could not be checked. Nothing was attached; try again in a moment.");
  }
  if (size > L10_MAX_BYTES) return fail("validation", "The file is larger than 25 MB.");
  if (!looksLike(ext, head)) return notReal;
  return { ok: true, data: { name: (name as string).trim(), path: path as string, size, bucket: L10_BUCKET, ...(uploadedBy ? { uploadedBy } : {}) } };
}

export type Opened = { kind: "url"; url: string } | { kind: "inline"; name: string; mime: string; base64: string };

export async function openFile(ctx: Ctx, input: { key: unknown; path: unknown; name?: unknown }, fetcher: RangeFetch = fetch as unknown as RangeFetch): Promise<L10Reply<Opened>> {
  const { key, path, name } = input ?? ({} as typeof input);
  const parsed = parseOpenPath(path);
  if (typeof key !== "string" || !parsed || parsed.key !== key) return fail("validation", "That file could not be read. Reload the page and try again.");
  // Only paths the hub itself made can be signed. A path from the old app is never sent to Storage: it is reported as not copied yet.
  if (!parseNewPath(path)) return fail("missing", MISSING_FILE_MESSAGE);
  if (ctx.fixture) {
    const obj = fixtureFiles().get(path as string);
    if (!obj) return fail("missing", MISSING_FILE_MESSAGE);
    return { ok: true, data: { kind: "inline", name: downloadName(name, path as string), mime: obj.mime, base64: Buffer.from(obj.bytes).toString("base64") } };
  }
  if (!ctx.client?.storage) return fail("unavailable", "File storage is not available here, so the file cannot be opened.");
  try {
    const { data, error } = await ctx.client.storage.from(L10_BUCKET).createSignedUrl(path as string, L10_LINK_SECONDS, { download: downloadName(name, path as string) });
    if (error || !data) {
      // Storage answers a missing object and one this person may not read in the same way (policies hide it).
      if (/not found|does not exist|no such|404/i.test(error?.message ?? "")) return fail("missing", MISSING_FILE_MESSAGE);
      if (/jwt|expired/i.test(error?.message ?? "")) return fail("signin", SESSION_EXPIRED);
      return fail("unavailable", "The file could not be opened. Try again in a moment.");
    }
    // Signing does not prove the object exists, so look for it before handing the link out: a missing file gets a plain
    // message here, not a blank page in a new tab.
    const probe = await fetcher(data.signedUrl, { headers: { Range: "bytes=0-0" } });
    if (probe.status === 404 || probe.status === 400) return fail("missing", MISSING_FILE_MESSAGE);
    if (!probe.ok) return fail("unavailable", "The file could not be opened. Try again in a moment.");
    return { ok: true, data: { kind: "url", url: data.signedUrl } };
  } catch {
    return fail("unavailable", "The file could not be opened. Try again in a moment.");
  }
}
