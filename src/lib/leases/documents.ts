import type { EditError } from "../salon/edit";

/** The BCS stores that can hold lease documents. Same list as the 'bcs-lease-documents' path check in the database. */
export const LEASE_STORES = [
  "dodge",
  "grand-island",
  "bellevue",
  "lees-summit",
  "kearney",
  "empire",
  "dawley",
] as const;
export const LEASE_FILE_MAX_BYTES = 26_214_400;
export const LEASE_NAME_MAX = 120;

export interface UploadedLeaseDocument {
  id: string;
  store: string;
  name: string;
  size: number;
  version: number;
  uploaded_at: string;
}

export interface LeaseDocumentsData {
  canUpload: boolean;
  documents: UploadedLeaseDocument[];
}

const invalid = (message: string): EditError => ({
  kind: "validation",
  message,
});

/** The checks the browser and the Server Action make before anything is uploaded (the database checks again). */
export function validateLeaseUpload(
  name: unknown,
  size: unknown,
): EditError | null {
  if (typeof name !== "string" || name.trim() === "")
    return invalid("name cannot be blank");
  const nm = name.trim();
  if (nm.length > LEASE_NAME_MAX)
    return invalid(`name is too long (at most ${LEASE_NAME_MAX} characters)`);
  if (/[\u0000-\u001f\u007f-\u009f]/.test(nm) || /[/\\]/.test(nm))
    return invalid(
      "name cannot contain line breaks, slashes or control characters",
    );
  if (!/\.pdf$/i.test(nm)) return invalid("Only PDF files can be added");
  if (typeof size !== "number" || !Number.isFinite(size) || size <= 0)
    return invalid("The file is empty");
  if (size > LEASE_FILE_MAX_BYTES)
    return invalid("The file is too large (at most 25 MB)");
  return null;
}

/** "2. Lease Agreement 9.16.20.pdf" → "2. Lease Agreement 9.16.20" for display. */
export const displayName = (name: string) => name.replace(/\.pdf$/i, "");
