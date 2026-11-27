// @vitest-environment node
import { describe, expect, it } from "vitest";
import { DOCX_TYPE, XLSX_TYPE, dataUrl, sampleDocx, sampleXlsx, zip } from "./__fixtures__/office-files";
import { AttachmentReadError, MAX_FILE_TEXT_CHARS, attachmentToText, docxXmlToText, filesAsText } from "./file-text.server";
import type { UIMessage } from "ai";

const user = (parts: unknown[]): UIMessage => ({ id: "u", role: "user", parts: parts as UIMessage["parts"] });

describe("reading attachments into text", () => {
  it("a .docx becomes its visible text: paragraphs, tabs, table rows; tracked deletions left out", async () => {
    const text = await attachmentToText({ name: "Plan.docx", kind: "docx", bytes: sampleDocx() });
    expect(text).toContain("[Attached file: Plan.docx (Word document), read as text]");
    expect(text).toContain("Q4 Plan\nGrow memberships & retail\tby 10%\nKept words");
    expect(text).toContain("Store | Target\nMemphis | 120");
    expect(text).not.toContain("Removed words");
    expect(text.endsWith("[End of Plan.docx]")).toBe(true);
  });

  it("an .xlsx becomes CSV per sheet, with cached formula results and quoted cells", async () => {
    const text = await attachmentToText({ name: "Sales.xlsx", kind: "xlsx", bytes: await sampleXlsx() });
    expect(text).toContain("[Attached file: Sales.xlsx (Excel workbook), read as text]");
    expect(text).toContain("## Sheet: Sales\nStore,Revenue,Note,,2001\nMemphis,1000,\"up, strong\"\nStore 2,1001");
    expect(text).toContain("## Sheet: Notes\nReviewed by DM");
  });

  it("CSV, text and Markdown are read as they are (BOM and UTF-16 handled)", async () => {
    const csv = await attachmentToText({ name: "s.csv", kind: "csv", bytes: Buffer.from("﻿Store,Revenue\nMemphis,10\n") });
    expect(csv).toContain("(CSV file), read as text]\nStore,Revenue\nMemphis,10");
    const md = await attachmentToText({ name: "n.md", kind: "text", bytes: Buffer.from("# Notes\n- one") });
    expect(md).toContain("# Notes\n- one");
    const utf16 = await attachmentToText({ name: "w.txt", kind: "text", bytes: Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("Héllo", "utf16le")]) });
    expect(utf16).toContain("Héllo");
  });

  it("long text is cut at the per-file cap and the model is told", async () => {
    const text = await attachmentToText({ name: "big.txt", kind: "text", bytes: Buffer.from("x".repeat(MAX_FILE_TEXT_CHARS + 500)) });
    expect(text).toContain("the rest of big.txt (500 more characters) was left out");
    expect(text.length).toBeLessThan(MAX_FILE_TEXT_CHARS + 400);
  });

  it("a big spreadsheet stops reading rows once over the budget", async () => {
    const text = await attachmentToText({ name: "big.xlsx", kind: "xlsx", bytes: await sampleXlsx(5000) }, 2_000);
    expect(text).toContain("was left out to keep the answer affordable");
    expect(text.length).toBeLessThan(2_500);
  });

  it("a file that isn't really Word or Excel is refused with a plain message", async () => {
    await expect(attachmentToText({ name: "fake.docx", kind: "docx", bytes: Buffer.from("not a zip") })).rejects.toThrow(new AttachmentReadError("fake.docx couldn't be read as a Word document. Save it again as .docx or PDF and attach that."));
    await expect(attachmentToText({ name: "fake.xlsx", kind: "xlsx", bytes: zip({ "a.txt": "x" }) })).rejects.toThrow("fake.xlsx couldn't be read as an Excel workbook");
  });

  it("a workbook with macros is refused", async () => {
    const real = await sampleXlsx();
    // Same workbook plus a VBA project entry: refused by the inbound route's zip guard before ExcelJS sees it.
    const withMacro = zip({ "[Content_Types].xml": "<Types/>", "xl/workbook.xml": "<workbook/>", "xl/vbaProject.bin": real.subarray(0, 64) });
    await expect(attachmentToText({ name: "m.xlsx", kind: "xlsx", bytes: withMacro })).rejects.toThrow("m.xlsx contains macros");
  });

  it("docxXmlToText decodes entities and line breaks", () => {
    expect(docxXmlToText('<w:p><w:r><w:t>A &lt;b&gt; &#233;</w:t><w:br/><w:t>next</w:t></w:r></w:p>')).toBe("A <b> é\nnext");
  });

  it("filesAsText swaps Word, Excel, CSV and text parts for text and leaves images and PDFs alone", async () => {
    const pdf = { type: "file", mediaType: "application/pdf", url: "data:application/pdf;base64,JVBERi0=", filename: "a.pdf" };
    const [m] = await filesAsText([
      user([
        { type: "text", text: "Compare these" },
        pdf,
        { type: "file", mediaType: DOCX_TYPE, url: dataUrl(DOCX_TYPE, sampleDocx()), filename: "Plan.docx" },
        { type: "file", mediaType: XLSX_TYPE, url: dataUrl(XLSX_TYPE, await sampleXlsx()), filename: "Sales.xlsx" },
        { type: "file", mediaType: "application/vnd.ms-excel", url: dataUrl("application/vnd.ms-excel", Buffer.from("a,b\n1,2")), filename: "w.csv" },
      ]),
    ]);
    expect(m.parts.map((p) => p.type)).toEqual(["text", "file", "text", "text", "text"]);
    expect(m.parts[1]).toEqual(pdf);
    expect((m.parts[2] as { text: string }).text).toContain("Memphis | 120");
    expect((m.parts[3] as { text: string }).text).toContain("Memphis,1000");
    expect((m.parts[4] as { text: string }).text).toContain("a,b\n1,2");
  });
});

describe("an unreadable file further back in the chat", () => {
  it("becomes a note, so the next question is still answered", async () => {
    const bad = { type: "file", mediaType: DOCX_TYPE, url: dataUrl(DOCX_TYPE, Buffer.from("nope")), filename: "Fake.docx" };
    const out = await filesAsText([user([bad]), { id: "a", role: "assistant", parts: [{ type: "text", text: "…" }] }, user([{ type: "text", text: "Next question" }])]);
    expect(out[0].parts[0]).toEqual({ type: "text", text: expect.stringMatching(/^\[Attached earlier: Fake\.docx\. It couldn't be read: Fake\.docx couldn't be read as a Word document/) });
  });

  it("but is refused when it is in the newest message", async () => {
    const bad = { type: "file", mediaType: DOCX_TYPE, url: dataUrl(DOCX_TYPE, Buffer.from("nope")), filename: "Fake.docx" };
    await expect(filesAsText([user([bad])])).rejects.toBeInstanceOf(AttachmentReadError);
  });
});
