import { describe, expect, it } from "vitest";
import { FILE_MAX_BYTES, extensionOf, formatBytes, looksLike, validateFileUpload } from "./files";

describe("validateFileUpload", () => {
  it("accepts the five file types up to 25 MB", () => {
    for (const n of ["Lease.pdf", "a.DOCX", "b.xlsx", "c.png", "d.jpg", "e.JPEG", " spaced name (1).pdf "]) expect(validateFileUpload(n, 1000)).toBeNull();
    expect(validateFileUpload("Lease.pdf", FILE_MAX_BYTES)).toBeNull();
  });
  it("uses the database's words for each refusal", () => {
    expect(validateFileUpload("  ", 10)?.message).toBe("name cannot be blank");
    expect(validateFileUpload("a".repeat(117) + ".pdf", 10)?.message).toBe("name is too long (at most 120 characters)");
    expect(validateFileUpload("a/b.pdf", 10)?.message).toContain("cannot contain line breaks, slashes");
    expect(validateFileUpload("a\nb.pdf", 10)?.message).toContain("cannot contain line breaks, slashes");
    expect(validateFileUpload("run.exe", 10)?.message).toBe("Only PDF, Word (docx), Excel (xlsx), PNG and JPG files can be added");
    expect(validateFileUpload("Lease", 10)?.message).toContain("Only PDF");
    expect(validateFileUpload("a.pdf", 0)?.message).toBe("The file is empty");
    expect(validateFileUpload("a.pdf", FILE_MAX_BYTES + 1)?.message).toBe("The file is too large (at most 25 MB)");
    expect(validateFileUpload(undefined, 10)?.kind).toBe("validation");
  });
});

describe("looksLike", () => {
  it("checks the start of the file against its extension", () => {
    expect(looksLike("pdf", new TextEncoder().encode("%PDF-1.7"))).toBe(true);
    expect(looksLike("pdf", new TextEncoder().encode("MZ......"))).toBe(false);
    expect(looksLike("docx", Uint8Array.from([0x50, 0x4b, 3, 4]))).toBe(true);
    expect(looksLike("png", Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0]))).toBe(true);
    expect(looksLike("jpeg", Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]))).toBe(true);
    expect(looksLike("jpg", Uint8Array.from([0, 0, 0]))).toBe(false);
    expect(looksLike("exe", Uint8Array.from([0x4d, 0x5a]))).toBe(false);
  });
});

describe("helpers", () => {
  it("extension and size text", () => {
    expect(extensionOf("a.b.PDF")).toBe("pdf");
    expect(extensionOf("noext")).toBeNull();
    expect(formatBytes(10)).toBe("10 B");
    expect(formatBytes(2048)).toBe("2 KB");
    expect(formatBytes(5 * 1024 * 1024)).toBe("5.0 MB");
  });
});
