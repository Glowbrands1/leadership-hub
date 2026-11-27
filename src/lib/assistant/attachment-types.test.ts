import { describe, expect, it } from "vitest";
import { ATTACH_ACCEPT, DOCX_TYPE, XLSX_TYPE, resolveAttachment } from "./attachment-types";

/* The Hub's assistant takes what Ask Sunny / Ask Bubbles' chat takes (27 Nov 2026). */
describe("attachment types", () => {
  it("the picker offers images, PDF, Word, Excel, CSV, text and Markdown", () => {
    for (const t of ["image/png", "image/jpeg", "image/gif", "image/webp", "application/pdf", DOCX_TYPE, XLSX_TYPE, "text/csv", "text/plain", "text/markdown", ".docx", ".xlsx", ".csv", ".txt", ".md"]) {
      expect(ATTACH_ACCEPT.split(",")).toContain(t);
    }
    expect(ATTACH_ACCEPT).not.toMatch(/\.doc,|\.xls,|msword|ms-excel/);
  });

  it.each([
    ["plan.docx", DOCX_TYPE, DOCX_TYPE, "docx"],
    ["plan.docx", "", DOCX_TYPE, "docx"],
    ["sales.xlsx", XLSX_TYPE, XLSX_TYPE, "xlsx"],
    ["sales.xlsx", "application/octet-stream", XLSX_TYPE, "xlsx"],
    ["sales.csv", "text/csv", "text/csv", "csv"],
    ["sales.csv", "application/vnd.ms-excel", "text/csv", "csv"], // Windows labels CSV as Excel
    ["notes.txt", "text/plain", "text/plain", "text"],
    ["notes.md", "", "text/markdown", "text"],
    ["notes.MD", "text/x-markdown", "text/markdown", "text"],
  ])("%s (%s) is accepted as %s", (name, type, mediaType, kind) => {
    expect(resolveAttachment(name, type)).toEqual({ ok: true, mediaType, kind });
  });

  it("images and PDFs keep the type they came with (unchanged behaviour)", () => {
    expect(resolveAttachment("a.png", "image/png")).toEqual({ ok: true, mediaType: "image/png", kind: "image" });
    expect(resolveAttachment("photo.png", "image/webp")).toEqual({ ok: true, mediaType: "image/webp", kind: "image" });
    expect(resolveAttachment("lease.pdf", "application/pdf")).toEqual({ ok: true, mediaType: "application/pdf", kind: "pdf" });
  });

  it("old .doc and .xls are refused with how to re-save them", () => {
    expect(resolveAttachment("Plan.doc", "application/msword")).toEqual({ ok: false, problem: "Plan.doc is an older Word file (.doc), which can't be read. Re-save it as .docx or PDF and attach it again." });
    expect(resolveAttachment("Sales.xls", "application/vnd.ms-excel")).toEqual({ ok: false, problem: "Sales.xls is an older Excel file (.xls), which can't be read. Re-save it as .xlsx or PDF and attach it again." });
    expect(resolveAttachment("noext", "application/msword")).toMatchObject({ ok: false, problem: expect.stringContaining("Re-save it as .docx or PDF") });
  });

  it("anything else is refused, naming what can be attached", () => {
    const r = resolveAttachment("clip.mov", "video/quicktime");
    expect(r).toMatchObject({ ok: false });
    expect(!r.ok && r.problem).toBe("clip.mov: only images (PNG, JPG, GIF, WebP), PDFs, Word (.docx), Excel (.xlsx) and text files can be attached.");
    expect(resolveAttachment("photo.heic", "image/heic")).toMatchObject({ ok: false });
  });
});
