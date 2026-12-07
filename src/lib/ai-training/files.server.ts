/**
 * The server side of files attached to an AI Training submission, as the signed-in person (never a service key). Each
 * step takes the person's Storage client, so the bucket's policies decide who may add and open files (the author in
 * their own folder; AI Training reviewers read every file), and tests can supply a stand-in. Modelled on the L10 files
 * (src/lib/meetings/files.server.ts).
 *
 *   prepare  checks name and size, then asks Storage for a one-time upload address for exactly
 *            <the person's user id>/<random>-<clean name> (the file goes from the browser straight to Storage: a
 *            serverless body is capped at 4.5 MB).
 *   finish   reads the first bytes of the stored object and refuses one that does not look like its extension, then
 *            returns {name, path, size} for the form to send with the submission (the database re-checks the path and
 *            takes the size from Storage).
 *   open     signs a link for one hour, only if Storage lets this person read the object.
 */
import { fixtureFiles } from "@/lib/meetings/files.fixture";
import {
  FILE_TYPES,
  TRAINING_FILES_BUCKET,
  TRAINING_FILE_LINK_SECONDS,
  TRAINING_FILE_MAX_BYTES,
  buildTrainingPath,
  extensionOf,
  fail,
  looksLike,
  parseTrainingPath,
  trainingDownloadName,
  validateTrainingUpload,
  type SubmissionFile,
  type TrainingFileReply,
} from "./files";

export interface TrainingFilesClient {
  auth: { getUser(): PromiseLike<{ data: { user: { id: string } | null } }> };
  storage?: {
    from(bucket: string): {
      createSignedUploadUrl(path: string): PromiseLike<{ data: { signedUrl: string; token: string; path: string } | null; error: { message: string } | null }>;
      createSignedUrl(path: string, expiresIn: number, options?: { download?: string | boolean }): PromiseLike<{ data: { signedUrl: string } | null; error: { message: string } | null }>;
    };
  };
}

export interface TrainingFilesCtx {
  client: TrainingFilesClient | null;
  /** Fixture mode only (never on production): an in-memory store, and this stands in for the signed-in person's id. */
  fixtureUserId?: string;
  random?: () => string;
}

const SESSION_EXPIRED = "Your sign-in has expired. Reload the page and sign in again.";
const NO_STORAGE = "File storage is not available here. Nothing was uploaded.";
const UNREADABLE = "That file could not be read. Reload the page and try again.";
const randomPart = () => crypto.randomUUID().replace(/-/g, "").slice(0, 12);

export type PreparedTrainingUpload =
  | { mode: "storage"; path: string; signedUrl: string; contentType: string }
  | { mode: "fixture"; path: string; contentType: string };

async function userId(ctx: TrainingFilesCtx): Promise<string | null> {
  if (ctx.fixtureUserId) return ctx.fixtureUserId;
  const {
    data: { user },
  } = await (ctx.client as TrainingFilesClient).auth.getUser();
  return user?.id ?? null;
}

export async function prepareTrainingUpload(ctx: TrainingFilesCtx, input: { name: unknown; size: unknown }): Promise<TrainingFileReply<PreparedTrainingUpload>> {
  const { name, size } = input ?? ({} as typeof input);
  const bad = validateTrainingUpload(name, size);
  if (bad) return fail(bad);
  const mime = FILE_TYPES[extensionOf(name as string) as string].mime;
  if (!ctx.fixtureUserId && !ctx.client?.storage) return fail(NO_STORAGE);
  try {
    const me = await userId(ctx);
    if (!me) return fail(SESSION_EXPIRED);
    const path = buildTrainingPath(me, (ctx.random ?? randomPart)(), name as string);
    if (!path) return fail(UNREADABLE);
    if (ctx.fixtureUserId) return { ok: true, data: { mode: "fixture", path, contentType: mime } };
    const { data, error } = await ctx.client!.storage!.from(TRAINING_FILES_BUCKET).createSignedUploadUrl(path);
    if (error || !data) {
      const m = error?.message ?? "";
      if (/row-level security|not authorized|unauthorized|403|forbidden/i.test(m)) return fail("You cannot attach files here. Ask an AI Training editor if you think you should.");
      if (/jwt|expired/i.test(m)) return fail(SESSION_EXPIRED);
      return fail("The file could not be uploaded. Nothing was attached; try again in a moment.");
    }
    return { ok: true, data: { mode: "storage", path, signedUrl: data.signedUrl, contentType: mime } };
  } catch {
    return fail("The file could not be uploaded. Nothing was attached; try again in a moment.");
  }
}

type RangeFetch = (url: string, init: { headers: Record<string, string> }) => Promise<{ ok: boolean; status?: number; headers: { get(name: string): string | null }; arrayBuffer(): Promise<ArrayBuffer> }>;

export async function finishTrainingUpload(
  ctx: TrainingFilesCtx,
  input: { path: unknown; name: unknown },
  fetcher: RangeFetch = fetch as unknown as RangeFetch,
): Promise<TrainingFileReply<SubmissionFile>> {
  const { path, name } = input ?? ({} as typeof input);
  const parsed = parseTrainingPath(path);
  if (!parsed) return fail(UNREADABLE);
  const bad = validateTrainingUpload(name, 1);
  if (bad) return fail(bad);
  if (FILE_TYPES[extensionOf(name as string) as string]?.ext !== parsed.ext) return fail("The file type does not match its name.");
  const notReceived = fail("The file was not received. Try again.");
  let head: Uint8Array;
  let size: number;
  try {
    const me = await userId(ctx);
    if (!me) return fail(SESSION_EXPIRED);
    if (parsed.owner !== me) return fail(UNREADABLE);
    if (ctx.fixtureUserId) {
      const obj = fixtureFiles().get(path as string);
      if (!obj) return notReceived;
      head = obj.bytes.slice(0, 16);
      size = obj.bytes.length;
    } else {
      if (!ctx.client?.storage) return fail(NO_STORAGE);
      const signed = await ctx.client.storage.from(TRAINING_FILES_BUCKET).createSignedUrl(path as string, 60);
      if (signed.error || !signed.data) return notReceived;
      const res = await fetcher(signed.data.signedUrl, { headers: { Range: "bytes=0-15" } });
      if (!res.ok) return notReceived;
      head = new Uint8Array(await res.arrayBuffer()).slice(0, 16);
      // "bytes 0-15/12345": the stored object's real size, not what the browser claimed.
      const total = Number(/\/(\d+)\s*$/.exec(res.headers.get("content-range") ?? "")?.[1]);
      if (!Number.isFinite(total) || total <= 0) return fail("The file could not be checked. Try again.");
      size = total;
    }
  } catch {
    return fail("The file could not be checked. Nothing was attached; try again in a moment.");
  }
  if (size > TRAINING_FILE_MAX_BYTES) return fail("The file is larger than 25 MB.");
  if (!looksLike(parsed.ext, head)) return fail(`The file does not look like a real ${parsed.ext.toUpperCase()} file, so it was not attached.`);
  return { ok: true, data: { name: (name as string).trim(), path: path as string, size } };
}

export type OpenedTrainingFile = { kind: "url"; url: string } | { kind: "inline"; name: string; mime: string; base64: string };

export async function openTrainingFile(
  ctx: TrainingFilesCtx,
  input: { path: unknown; name?: unknown },
  fetcher: RangeFetch = fetch as unknown as RangeFetch,
  canSeeAll = false,
): Promise<TrainingFileReply<OpenedTrainingFile>> {
  const { path, name } = input ?? ({} as typeof input);
  const parsed = parseTrainingPath(path);
  if (!parsed) return fail(UNREADABLE);
  const missing = fail("That file could not be found. It may not have finished uploading.");
  if (ctx.fixtureUserId) {
    if (parsed.owner !== ctx.fixtureUserId && !canSeeAll) return fail("You do not have access to this file.");
    const obj = fixtureFiles().get(path as string);
    if (!obj) return missing;
    return { ok: true, data: { kind: "inline", name: trainingDownloadName(name, path as string), mime: obj.mime, base64: Buffer.from(obj.bytes).toString("base64") } };
  }
  if (!ctx.client?.storage) return fail("File storage is not available here, so the file cannot be opened.");
  try {
    const { data, error } = await ctx.client.storage
      .from(TRAINING_FILES_BUCKET)
      .createSignedUrl(path as string, TRAINING_FILE_LINK_SECONDS, { download: trainingDownloadName(name, path as string) });
    if (error || !data) {
      // Storage answers a missing object and one this person may not read in the same way (policies hide it).
      if (/not found|does not exist|no such|404/i.test(error?.message ?? "")) return missing;
      if (/jwt|expired/i.test(error?.message ?? "")) return fail(SESSION_EXPIRED);
      return fail("The file could not be opened. Try again in a moment.");
    }
    // Signing does not prove the object exists, so look for it before handing the link out.
    const probe = await fetcher(data.signedUrl, { headers: { Range: "bytes=0-0" } });
    if (probe.status === 404 || probe.status === 400) return missing;
    if (!probe.ok) return fail("The file could not be opened. Try again in a moment.");
    return { ok: true, data: { kind: "url", url: data.signedUrl } };
  } catch {
    return fail("The file could not be opened. Try again in a moment.");
  }
}
