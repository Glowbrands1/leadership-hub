/**
 * Files attached to an AI Training submission: the rules shared by the browser, the Server Actions and the tests.
 * The same words are in supabase/migrations/20261228120000_ai_training_submission_files.sql (the database checks again).
 *
 * A manager, 7 Dec 2026: "I can see the option to submit, but I cannot attach a document." A response now takes written
 * text, a link and/or up to 5 files: PDF, Word, Excel, PowerPoint, PNG or JPG, 25 MB each. Ask Sunny and Ask Bubbles take
 * the same.
 */
import { FILE_TYPES, L10_MAX_BYTES, looksLike, sanitiseName } from "@/lib/meetings/files";
import { FILE_NAME_MAX, extensionOf, formatBytes } from "@/lib/salon/files";

export const TRAINING_FILES_BUCKET = "ai-training-files";
export const TRAINING_FILE_MAX_BYTES = L10_MAX_BYTES;
export const TRAINING_FILES_MAX = 5;
export const TRAINING_FILE_LINK_SECONDS = 3600;
export const TRAINING_FILE_ACCEPT = ".pdf,.docx,.xlsx,.pptx,.png,.jpg,.jpeg";
export const TRAINING_FILE_HINT = "PDF, Word, Excel, PowerPoint, PNG or JPG, up to 25 MB each, 5 files at most.";
export const TRAINING_TYPE_MESSAGE = "Only PDF, Word (docx), Excel (xlsx), PowerPoint (pptx), PNG and JPG files can be attached.";
export { FILE_TYPES, extensionOf, formatBytes, looksLike };

/** A file on a submission, as the database keeps it. */
export interface SubmissionFile {
  name: string;
  path: string;
  size: number;
}

export type TrainingFileReply<T> = { ok: true; data: T } | { ok: false; message: string };
export const fail = (message: string): { ok: false; message: string } => ({ ok: false, message });

/** The checks the browser and the Server Action make before anything is uploaded (the bucket checks size and type again). */
export function validateTrainingUpload(name: unknown, size: unknown): string | null {
  if (typeof name !== "string" || name.trim() === "") return "The file needs a name.";
  const nm = name.trim();
  if (nm.length > FILE_NAME_MAX) return `The file name is too long (at most ${FILE_NAME_MAX} characters).`;
  if (/[\u0000-\u001f\u007f-\u009f]/.test(nm) || /[/\\]/.test(nm)) return "The file name cannot contain slashes, line breaks or control characters.";
  if (nm.replace(/\.[A-Za-z0-9]+$/, "").trim() === "") return "The file needs a name before its type (for example Lesson 4.docx).";
  const ext = extensionOf(nm);
  if (!ext || !FILE_TYPES[ext]) return TRAINING_TYPE_MESSAGE;
  if (typeof size !== "number" || !Number.isFinite(size) || size <= 0) return "The file is empty.";
  if (size > TRAINING_FILE_MAX_BYTES) return `The file is larger than 25 MB (it is ${formatBytes(size)}).`;
  return null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const PATH = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/([A-Za-z0-9]{6,40})-([A-Za-z0-9_.-]{1,120})\.(pdf|docx|xlsx|pptx|png|jpg)$/;

/** <the author's user id>/<random>-<sanitised name>. Null when the user id or random part is not acceptable. */
export function buildTrainingPath(userId: string, random: string, name: string): string | null {
  if (!UUID.test(userId) || !/^[A-Za-z0-9]{6,40}$/.test(random)) return null;
  const path = `${userId}/${random}-${sanitiseName(name)}`;
  return parseTrainingPath(path) ? path : null;
}

/** A path this feature made: its owner's id and its type. Never contains '..' or an extra folder. */
export function parseTrainingPath(path: unknown): { owner: string; ext: string } | null {
  if (typeof path !== "string" || path.length > 300 || path.includes("..")) return null;
  const m = PATH.exec(path);
  return m ? { owner: m[1], ext: m[4] } : null;
}

/** The file name a download is saved under: the name shown (what the person attached), with the stored file's type. */
export function trainingDownloadName(displayName: unknown, path: string): string {
  const stored = path.split("/").pop() ?? "file";
  const fallback = stored.replace(/^[A-Za-z0-9]{6,40}-/, "");
  const ext = /\.([A-Za-z0-9]+)$/.exec(stored)?.[1]?.toLowerCase() ?? "";
  let name = typeof displayName === "string" ? displayName : "";
  name = name.replace(/[\u0000-\u001f\u007f\\/:*?"<>|;]+/g, "_").replace(/\s+/g, " ").trim().replace(/^[. _]+/, "").slice(0, 120);
  if (!name) return fallback;
  if (ext && !new RegExp(`\\.${ext === "jpg" ? "(jpg|jpeg)" : ext}$`, "i").test(name)) name = `${name}.${ext}`;
  return name;
}

/** The files a submit or edit sends: {name, path} for each, at most 5, every path one this feature made. */
export function cleanSubmissionFiles(value: unknown): { name: string; path: string }[] | string {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) return "The attached files could not be read. Reload the page and try again.";
  if (value.length > TRAINING_FILES_MAX) return `Attach ${TRAINING_FILES_MAX} files at most.`;
  const out: { name: string; path: string }[] = [];
  for (const f of value) {
    const name = typeof f?.name === "string" ? f.name.trim() : "";
    if (!parseTrainingPath(f?.path) || !name || name.length > 200) return "An attached file could not be read. Remove it and attach it again.";
    if (!out.some((x) => x.path === f.path)) out.push({ name, path: f.path });
  }
  return out;
}

/** The database's list of files, read defensively. */
export function toSubmissionFiles(value: unknown): SubmissionFile[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((f): f is Record<string, unknown> => !!f && typeof f === "object" && typeof (f as Record<string, unknown>).path === "string")
    .map((f) => ({ name: typeof f.name === "string" && f.name ? f.name : String(f.path).split("/").pop() ?? "file", path: String(f.path), size: typeof f.size === "number" ? f.size : Number(f.size) || 0 }));
}
