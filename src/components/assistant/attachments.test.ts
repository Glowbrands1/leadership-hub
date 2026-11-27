import { describe, expect, it } from "vitest";
import { ATTACH_ACCEPT, assistantAttachmentAdapter, attachmentProblem } from "./attachments";

const MB = 1024 * 1024;

describe("the composer's attachment check", () => {
  it.each([
    ["floorplan.png", "image/png"],
    ["lease.pdf", "application/pdf"],
    ["plan.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
    ["sales.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
    ["sales.csv", "application/vnd.ms-excel"],
    ["notes.txt", "text/plain"],
    ["notes.md", ""],
  ])("accepts %s", (name, type) => {
    expect(attachmentProblem({ name, type, size: MB })).toBeUndefined();
  });

  it("refuses .doc and .xls with the re-save message", () => {
    expect(attachmentProblem({ name: "Plan.doc", type: "application/msword", size: MB })).toBe("Plan.doc is an older Word file (.doc), which can't be read. Re-save it as .docx or PDF and attach it again.");
    expect(attachmentProblem({ name: "Sales.xls", type: "application/vnd.ms-excel", size: MB })).toBe("Sales.xls is an older Excel file (.xls), which can't be read. Re-save it as .xlsx or PDF and attach it again.");
  });

  it("refuses files over 10 MB, whatever the type", () => {
    for (const name of ["big.docx", "big.xlsx", "big.csv", "big.md", "big.pdf"]) {
      expect(attachmentProblem({ name, type: "", size: 10 * MB + 1 })).toBe(`${name} is larger than 10 MB.`);
    }
    expect(attachmentProblem({ name: "ok.xlsx", type: "", size: 10 * MB })).toBeUndefined();
  });

  it("the adapter uses the shared accept list and labels a Windows CSV as text/csv", async () => {
    expect(assistantAttachmentAdapter.accept).toBe(ATTACH_ACCEPT);
    const file = new File(["Store,Revenue\nMemphis,10\n"], "sales.csv", { type: "application/vnd.ms-excel" });
    const added = await assistantAttachmentAdapter.add({ file });
    expect(added).toMatchObject({ type: "document", contentType: "text/csv", name: "sales.csv" });
    const sent = await assistantAttachmentAdapter.send({ ...added, file } as never);
    expect(sent.content).toEqual([{ type: "file", data: Buffer.from("Store,Revenue\nMemphis,10\n").toString("base64"), mimeType: "text/csv", filename: "sales.csv" }]);
  });

  it("the adapter refuses a .doc before it is added", async () => {
    await expect(assistantAttachmentAdapter.add({ file: new File(["x"], "Old.doc", { type: "application/msword" }) })).rejects.toThrow("Re-save it as .docx or PDF");
  });
});
