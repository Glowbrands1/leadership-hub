/**
 * L10 file attachments: the rules shared by the browser, the Server Actions and the tests.
 * Lovable's bucket was 'ids-files' (any type, any member could delete). The hub's is the private 'l10-files', with the
 * same 25 MB limit and the five document types the Salon documents already accept. The same words are in
 * supabase/migrations/20261118120000_l10_files.sql (the database checks again).
 */
import { FILE_ACCEPT, FILE_NAME_MAX, FILE_TYPES, extensionOf, formatBytes, looksLike } from "@/lib/salon/files";
import { isMeetingKey } from "./config";

export const L10_BUCKET = "l10-files";
export const L10_MAX_BYTES = 26_214_400;
export const L10_LINK_SECONDS = 3600;
export const L10_FILE_ACCEPT = FILE_ACCEPT;
export const L10_TYPE_MESSAGE = "Only PDF, Word (docx), Excel (xlsx), PNG and JPG files can be added.";
export { extensionOf, formatBytes, looksLike };

export type L10FileError = {
  kind: "validation" | "forbidden" | "signin" | "unavailable" | "missing";
  message: string;
};
export type L10Reply<T> = { ok: true; data: T } | { ok: false; error: L10FileError };

export const fail = (kind: L10FileError["kind"], message: string): { ok: false; error: L10FileError } => ({ ok: false, error: { kind, message } });

/** Issue ids are short random strings (Lovable and the hub both make them from letters and digits). */
export const ISSUE_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** The checks the browser and the Server Action make before anything is uploaded (the bucket checks size and type again). */
export function validateL10Upload(name: unknown, size: unknown): L10FileError | null {
  if (typeof name !== "string" || name.trim() === "") return { kind: "validation", message: "The file needs a name." };
  const nm = name.trim();
  if (nm.length > FILE_NAME_MAX) return { kind: "validation", message: `The file name is too long (at most ${FILE_NAME_MAX} characters).` };
  if (/[\u0000-\u001f\u007f-\u009f]/.test(nm) || /[/\\]/.test(nm)) return { kind: "validation", message: "The file name cannot contain slashes, line breaks or control characters." };
  const ext = extensionOf(nm);
  if (nm.replace(/\.[A-Za-z0-9]+$/, "").trim() === "") return { kind: "validation", message: "The file needs a name before its type (for example Plan.pdf)." };
  if (!ext || !FILE_TYPES[ext]) return { kind: "validation", message: L10_TYPE_MESSAGE };
  if (typeof size !== "number" || !Number.isFinite(size) || size <= 0) return { kind: "validation", message: "The file is empty." };
  if (size > L10_MAX_BYTES) return { kind: "validation", message: `The file is larger than 25 MB (it is ${formatBytes(size)}).` };
  return null;
}

/** A name safe to put in a storage path: letters, digits, '_', '.', '-' only, no '..', at most 120 characters, extension kept. */
export function sanitiseName(name: string): string {
  const ext = (extensionOf(name) ?? "").replace(/[^a-z0-9]/g, "");
  const stem = name.trim().replace(/\.[A-Za-z0-9]+$/, "").normalize("NFKD").replace(/[^\w-]+/g, "_").replace(/_+/g, "_").replace(/^[_-]+|[_-]+$/g, "").slice(0, 100) || "file";
  return `${stem}.${ext}`;
}

/** <meeting key>/<issue id>/<random>-<sanitised name>. Null when the key or issue id is not acceptable. */
export function buildPath(key: string, issueId: string, random: string, name: string): string | null {
  if (!isMeetingKey(key) || !ISSUE_ID.test(issueId) || !/^[A-Za-z0-9]{6,40}$/.test(random)) return null;
  return `${key}/${issueId}/${random}-${sanitiseName(name)}`;
}

const NEW_PATH = /^([a-z0-9-]{1,40})\/([A-Za-z0-9_-]{1,64})\/([A-Za-z0-9]{6,40})-([A-Za-z0-9_.-]{1,120})\.(pdf|docx|xlsx|png|jpg|jpeg)$/;
/** A path the hub itself made (what an upload may create). */
export function parseNewPath(path: unknown): { key: string; issueId: string; ext: string } | null {
  if (typeof path !== "string" || path.length > 300 || path.includes("..")) return null;
  const m = NEW_PATH.exec(path);
  return m && isMeetingKey(m[1]) ? { key: m[1], issueId: m[2], ext: m[5] } : null;
}

const ANY_PATH = /^([a-z0-9-]{1,40})\/([A-Za-z0-9_-]{1,64})\/([A-Za-z0-9_.-]{1,200})$/;
/** Any path an issue may point to, including the ones Lovable made (opened read-only). Never contains '..' or an extra folder. */
export function parseOpenPath(path: unknown): { key: string; issueId: string } | null {
  if (typeof path !== "string" || path.length > 300 || path.includes("..")) return null;
  const m = ANY_PATH.exec(path);
  return m && isMeetingKey(m[1]) ? { key: m[1], issueId: m[2] } : null;
}

export const MISSING_FILE_MESSAGE =
  "This file is listed on the issue, but it has not been copied into the new file storage yet, so it cannot be opened for now. Nothing is lost: it is still in the old app.";
