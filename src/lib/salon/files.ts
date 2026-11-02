import type { EditError } from "./edit";

/** Documents uploaded to the Hub (Phase 3). Same words as public.salon_register_file. */
export const FILE_BUCKET = "salon-documents";
export const FILE_MAX_BYTES = 26_214_400;
export const FILE_NAME_MAX = 120;
export const SIGNED_URL_SECONDS = 300;

export const FILE_TYPES: Readonly<Record<string, { ext: string; mime: string; magic: readonly number[] }>> = {
  pdf: { ext: "pdf", mime: "application/pdf", magic: [0x25, 0x50, 0x44, 0x46] },
  docx: { ext: "docx", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", magic: [0x50, 0x4b] },
  xlsx: { ext: "xlsx", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", magic: [0x50, 0x4b] },
  png: { ext: "png", mime: "image/png", magic: [0x89, 0x50, 0x4e, 0x47] },
  jpg: { ext: "jpg", mime: "image/jpeg", magic: [0xff, 0xd8, 0xff] },
  jpeg: { ext: "jpg", mime: "image/jpeg", magic: [0xff, 0xd8, 0xff] },
};

export const FILE_ACCEPT = ".pdf,.docx,.xlsx,.png,.jpg,.jpeg";
export const FILE_TYPE_MESSAGE = "Only PDF, Word (docx), Excel (xlsx), PNG and JPG files can be added";

export interface SalonFile {
  id: string;
  name: string;
  size: number;
  mime: string;
  version: number;
  uploaded_at: string;
  /** Editors only. */
  uploaded_by?: string | null;
  removed_at?: string | null;
  removed_by?: string | null;
}

export interface FileHistoryEntry {
  id: number;
  at: string;
  by: string | null;
  action: "uploaded" | "removed" | "restored" | "changed";
  name: string;
  file: string;
}

export const extensionOf = (name: string): string | null => /\.([A-Za-z0-9]+)$/.exec(name.trim())?.[1]?.toLowerCase() ?? null;

const invalid = (message: string): EditError => ({ kind: "validation", message });

/** The checks the browser and the Server Action make before anything is uploaded (the database checks again). */
export function validateFileUpload(name: unknown, size: unknown): EditError | null {
  if (typeof name !== "string" || name.trim() === "") return invalid("name cannot be blank");
  const nm = name.trim();
  if (nm.length > FILE_NAME_MAX) return invalid(`name is too long (at most ${FILE_NAME_MAX} characters)`);
  if (/[\u0000-\u001f\u007f-\u009f]/.test(nm) || /[/\\]/.test(nm)) return invalid("name cannot contain line breaks, slashes or control characters");
  const ext = extensionOf(nm);
  if (!ext || !FILE_TYPES[ext]) return invalid(FILE_TYPE_MESSAGE);
  if (typeof size !== "number" || !Number.isFinite(size) || size <= 0) return invalid("The file is empty");
  if (size > FILE_MAX_BYTES) return invalid("The file is too large (at most 25 MB)");
  return null;
}

/** Does the start of the file look like its extension says? (Catches a renamed file; not a virus scan.) */
export function looksLike(ext: string, head: Uint8Array): boolean {
  const t = FILE_TYPES[ext];
  return !!t && head.length >= t.magic.length && t.magic.every((b, i) => head[i] === b);
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}
