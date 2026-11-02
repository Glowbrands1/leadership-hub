import { describe, expect, it } from "vitest";
import { buildPath, downloadName, isLegacyFile, parseNewPath, parseOpenPath, sanitiseName, validateL10Upload } from "./files";

describe("L10 file rules", () => {
  it("accepts the five types and refuses the rest", () => {
    for (const n of ["a.pdf", "a.DOCX", "a.xlsx", "a.png", "a.jpg", "a.jpeg"]) expect(validateL10Upload(n, 10)).toBeNull();
    for (const n of ["a.exe", "a.csv", "a", "a.pdf.exe", ".pdf"]) expect(validateL10Upload(n, 10)?.kind).toBe("validation");
  });
  it("limits size to 25 MB and refuses empty files", () => {
    expect(validateL10Upload("a.pdf", 26_214_400)).toBeNull();
    expect(validateL10Upload("a.pdf", 26_214_401)?.message).toMatch(/25 MB/);
    expect(validateL10Upload("a.pdf", 0)?.message).toMatch(/empty/);
    expect(validateL10Upload("a.pdf", Number.NaN)?.kind).toBe("validation");
  });
  it("refuses slashes, control characters and long names", () => {
    expect(validateL10Upload("../a.pdf", 1)?.kind).toBe("validation");
    expect(validateL10Upload("a\\b.pdf", 1)?.kind).toBe("validation");
    expect(validateL10Upload("a\nb.pdf", 1)?.kind).toBe("validation");
    expect(validateL10Upload(`${"a".repeat(130)}.pdf`, 1)?.kind).toBe("validation");
  });
  it("sanitises names for the path", () => {
    expect(sanitiseName("Q3 plan (final).PDF")).toBe("Q3_plan_final.pdf");
    expect(sanitiseName("../../etc/passwd.pdf")).toBe("etc_passwd.pdf");
    expect(sanitiseName("..pdf")).not.toContain("..");
    expect(sanitiseName("résumé.png")).toMatch(/^[\w.-]+$/);
  });
  it("builds only paths the database accepts", () => {
    const p = buildPath("leadership", "i1", "abcdef123456", "Q3 plan.pdf");
    expect(p).toBe("leadership/i1/abcdef123456-Q3_plan.pdf");
    expect(parseNewPath(p)).toEqual({ key: "leadership", issueId: "i1", ext: "pdf" });
    expect(buildPath("nosuch", "i1", "abcdef123456", "a.pdf")).toBeNull();
    expect(buildPath("leadership", "../x", "abcdef123456", "a.pdf")).toBeNull();
    expect(buildPath("leadership", "i1", "a/b", "a.pdf")).toBeNull();
  });
  it("refuses traversal and extra folders when opening", () => {
    expect(parseOpenPath("leadership/i3/k3j2h1x9-a.pdf")).toEqual({ key: "leadership", issueId: "i3" });
    expect(parseOpenPath("leadership/../maintenance/x-a.pdf")).toBeNull();
    expect(parseOpenPath("leadership/i3/sub/x-a.pdf")).toBeNull();
    expect(parseOpenPath("/leadership/i3/a.pdf")).toBeNull();
    expect(parseOpenPath("nosuch/i3/a.pdf")).toBeNull();
    expect(parseOpenPath("leadership/i3/..%2fa.pdf")).toBeNull();
  });
  it("lower-cases the extension, turns .jpeg into .jpg, and cleans spaces and accents (the original name stays for display)", () => {
    expect(validateL10Upload("REPORT.PDF", 10)).toBeNull();
    expect(buildPath("leadership", "i1", "abcdef123456", "REPORT.PDF")).toBe("leadership/i1/abcdef123456-REPORT.pdf");
    expect(buildPath("leadership", "i1", "abcdef123456", "Photo.JPEG")).toBe("leadership/i1/abcdef123456-Photo.jpg");
    const p = buildPath("leadership", "i1", "abcdef123456", "Résumé Q3 – août (final).XLSX");
    expect(p).toBe("leadership/i1/abcdef123456-Resume_Q3_aout_final.xlsx");
    expect(parseNewPath(p)).not.toBeNull();
  });
  it("accepts PowerPoint but not csv or txt", () => {
    expect(validateL10Upload("deck.pptx", 10)).toBeNull();
    expect(parseNewPath(buildPath("leadership", "i1", "abcdef123456", "deck.pptx"))?.ext).toBe("pptx");
    expect(validateL10Upload("a.csv", 10)?.kind).toBe("validation");
    expect(validateL10Upload("a.txt", 10)?.kind).toBe("validation");
  });
});

describe("isLegacyFile: only an entry the hub marked is a current file", () => {
  it("treats an old-app path that looks like the hub's own as legacy when it has no bucket mark", () => {
    expect(isLegacyFile({ path: "leadership/crgn3fpv/n4z62oqa-L10.docx" })).toBe(true);
    expect(isLegacyFile({ path: "leadership/oibhtkup/lczmvuzi-LOTO_Policy_Addendum_-_Tanning_Equipment.pdf" })).toBe(true);
  });
  it("treats a marked entry with a valid path as current, and a marked entry with a bad path as legacy", () => {
    expect(isLegacyFile({ path: "leadership/i1/abcdef123456-a.pdf", bucket: "l10-files" })).toBe(false);
    expect(isLegacyFile({ path: "leadership/i3/sample.pdf", bucket: "l10-files" })).toBe(true);
    expect(isLegacyFile({ path: "leadership/i1/abcdef123456-a.pdf", bucket: "ids-files" })).toBe(true);
  });
});

describe("downloadName", () => {
  const path = "leadership/i1/abcdef123456-Q3_plan.pdf";
  it("uses the name shown on the issue", () => {
    expect(downloadName("Q3 plan (final).pdf", path)).toBe("Q3 plan (final).pdf");
    expect(downloadName("LOTO Policy Addendum - Tanning Equipment.pdf", path)).toBe("LOTO Policy Addendum - Tanning Equipment.pdf");
  });
  it("falls back to the stored name without its random prefix", () => {
    expect(downloadName(undefined, path)).toBe("Q3_plan.pdf");
    expect(downloadName("   ", path)).toBe("Q3_plan.pdf");
    expect(downloadName(42, path)).toBe("Q3_plan.pdf");
  });
  it("replaces characters that are unsafe in a file name or a header", () => {
    expect(downloadName('a/b\\c:d*e?f"g<h>i|j;k.pdf', path)).toBe("a_b_c_d_e_f_g_h_i_j_k.pdf");
    expect(downloadName("line\nbreak\r.pdf", path)).toBe("line_break_.pdf");
    expect(downloadName("../../etc/passwd.pdf", path)).toBe("etc_passwd.pdf");
  });
  it("keeps the extension of the stored file, and accepts .jpeg for a .jpg object", () => {
    expect(downloadName("notes", path)).toBe("notes.pdf");
    expect(downloadName("photo.jpeg", "leadership/i1/abcdef123456-photo.jpg")).toBe("photo.jpeg");
    expect(downloadName("photo", "leadership/i1/abcdef123456-photo.jpg")).toBe("photo.jpg");
  });
  it("never returns more than 120 characters of the name", () => {
    expect(downloadName(`${"x".repeat(300)}.pdf`, path).length).toBeLessThanOrEqual(124);
  });
});
