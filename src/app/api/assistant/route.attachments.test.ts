// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DOCX_TYPE, XLSX_TYPE, dataUrl, sampleDocx, sampleXlsx } from "@/lib/assistant/__fixtures__/office-files";

/* A chat reopened from history whose attachment's bytes were not stored is answered, not refused (13 Nov 2026). */
const calls = vi.hoisted(() => ({ model: [] as { messages: { role: string; content: { type: string; text?: string }[] }[] }[] }));
vi.mock("next/server", () => ({ after: () => {} }));
vi.mock("@/lib/assistant/question-log.server", () => ({ saveQuestion: async () => {} }));
vi.mock("@/lib/assistant/app-loaders.server", () => ({ appLoaders: {} }));
vi.mock("@/lib/reporting/data.server", () => ({ loadReporting: async () => ({}) }));
// The route checks the caller itself (route.auth.test.ts): here, always a signed-in person with an active role.
vi.mock("@/lib/salon/supabase.server", () => ({
  supabaseConfig: () => ({ url: "https://hub.example.test", key: "publishable-test" }),
  createRequestClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "00000000-0000-4000-8000-0000000000e2", email: "casey.example@example.test" } }, error: null }) },
    rpc: async () => ({ data: ["salon_viewer"], error: null }),
  }),
}));
vi.mock("ai", async (orig) => {
  const real = await orig<typeof import("ai")>();
  return {
    ...real,
    streamText: (args: { messages: never }) => {
      calls.model.push(args as never);
      return { toUIMessageStreamResponse: () => new Response("ok") };
    },
  };
});

beforeEach(() => {
  vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
  vi.stubEnv("SALON_DATA_SOURCE", "supabase");
  vi.stubEnv("LEADERSHIP_HUB_SUPABASE_URL", "https://hub.example.test");
  vi.stubEnv("LEADERSHIP_HUB_SUPABASE_PUBLISHABLE_KEY", "publishable-test");
  calls.model = [];
});
afterEach(() => vi.unstubAllEnvs());

const post = (parts: unknown[]) =>
  new Request("https://hub.example.test/api/assistant", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": `10.0.0.${Math.floor(Math.random() * 250)}` }, body: JSON.stringify({ messages: [{ id: "u", role: "user", parts }] }) });

describe("the assistant route and a reopened chat's attachments", () => {
  it("a file whose bytes were dropped from history becomes a note for the model (it was a 413 before)", async () => {
    const { POST } = await import("./route");
    const res = await POST(post([{ type: "text", text: "And the totals?" }, { type: "file", mediaType: "application/pdf", url: "", filename: "Plan.pdf" }]));
    expect(res.status).toBe(200);
    const texts = calls.model[0].messages[0].content.map((c) => c.text);
    expect(texts).toContain("[Attached earlier: Plan.pdf. Its contents are no longer available in this saved chat.]");
  });

  it("a file from somewhere else is still refused (413)", async () => {
    const { POST } = await import("./route");
    const res = await POST(post([{ type: "file", mediaType: "application/pdf", url: "https://elsewhere.example.test/a.pdf", filename: "a.pdf" }]));
    expect(res.status).toBe(413);
    expect(calls.model).toEqual([]);
  });
});

/* Word, Excel, CSV and text attachments, as in Ask Sunny / Ask Bubbles (27 Nov 2026): read into text for the model. */
describe("the assistant route and Office, CSV and text attachments", () => {
  const texts = () => calls.model[0].messages[0].content.map((c) => ({ type: c.type, text: c.text }));

  it("a .docx and an .xlsx reach the model as text, next to the question; an image stays an image", async () => {
    const { POST } = await import("./route");
    const res = await POST(
      post([
        { type: "text", text: "Does the plan match the numbers?" },
        { type: "file", mediaType: DOCX_TYPE, url: dataUrl(DOCX_TYPE, sampleDocx()), filename: "Plan.docx" },
        { type: "file", mediaType: XLSX_TYPE, url: dataUrl(XLSX_TYPE, await sampleXlsx()), filename: "Sales.xlsx" },
        { type: "file", mediaType: "image/png", url: "data:image/png;base64,iVBORw0KGgo=", filename: "a.png" },
      ]),
    );
    expect(res.status).toBe(200);
    const content = texts();
    expect(content[0]).toEqual({ type: "text", text: "Does the plan match the numbers?" });
    expect(content[1].type).toBe("text");
    expect(content[1].text).toContain("[Attached file: Plan.docx (Word document), read as text]");
    expect(content[1].text).toContain("Memphis | 120");
    expect(content[2].type).toBe("text");
    expect(content[2].text).toContain("[Attached file: Sales.xlsx (Excel workbook), read as text]");
    expect(content[2].text).toContain("Memphis,1000");
    expect(content[3].type).not.toBe("text");
    expect(content.some((c) => c.type === "file" && /officedocument/.test(String(c.text)))).toBe(false);
  });

  it("CSV (even labelled as Excel by Windows), text and Markdown reach the model as text", async () => {
    const { POST } = await import("./route");
    const res = await POST(
      post([
        { type: "file", mediaType: "application/vnd.ms-excel", url: dataUrl("application/vnd.ms-excel", Buffer.from("Store,Revenue\nMemphis,10")), filename: "s.csv" },
        { type: "file", mediaType: "text/plain", url: dataUrl("text/plain", Buffer.from("plain words")), filename: "n.txt" },
        { type: "file", mediaType: "text/markdown", url: dataUrl("text/markdown", Buffer.from("# Heading")), filename: "n.md" },
      ]),
    );
    expect(res.status).toBe(200);
    const joined = texts().map((c) => c.text).join("\n");
    expect(texts().every((c) => c.type === "text")).toBe(true);
    expect(joined).toContain("Store,Revenue\nMemphis,10");
    expect(joined).toContain("plain words");
    expect(joined).toContain("# Heading");
  });

  it("an old .doc or .xls is refused with how to re-save it", async () => {
    const { POST } = await import("./route");
    const doc = await POST(post([{ type: "file", mediaType: "application/msword", url: "data:application/msword;base64,AAAA", filename: "Plan.doc" }]));
    expect(doc.status).toBe(413);
    expect(await doc.json()).toMatchObject({ message: "Plan.doc is an older Word file (.doc), which can't be read. Re-save it as .docx or PDF and attach it again." });
    const xls = await POST(post([{ type: "file", mediaType: "application/vnd.ms-excel", url: "data:application/vnd.ms-excel;base64,AAAA", filename: "Sales.xls" }]));
    expect(xls.status).toBe(413);
    expect(await xls.json()).toMatchObject({ message: "Sales.xls is an older Excel file (.xls), which can't be read. Re-save it as .xlsx or PDF and attach it again." });
    expect(calls.model).toEqual([]);
  });

  it("more than 5 files, or a file over 10 MB, is refused", async () => {
    const { POST } = await import("./route");
    const csv = { type: "file", mediaType: "text/csv", url: dataUrl("text/csv", Buffer.from("a")), filename: "a.csv" };
    const six = await POST(post(Array.from({ length: 6 }, () => csv)));
    expect(six.status).toBe(413);
    expect(await six.json()).toMatchObject({ message: "Attach at most 5 files per message." });
    const big = await POST(post([{ ...csv, url: dataUrl("text/csv", Buffer.alloc(10 * 1024 * 1024 + 300_000, 97)) }]));
    expect(big.status).toBe(413);
    expect(await big.json()).toMatchObject({ message: "Each file must be 10 MB or smaller." });
    expect(calls.model).toEqual([]);
  });

  it("a .docx that isn't really Word gets a plain message (422), and nothing reaches the model", async () => {
    const { POST } = await import("./route");
    const res = await POST(post([{ type: "file", mediaType: DOCX_TYPE, url: dataUrl(DOCX_TYPE, Buffer.from("not a zip")), filename: "Fake.docx" }]));
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ error: "attachment", message: expect.stringContaining("Fake.docx couldn't be read as a Word document") });
    expect(calls.model).toEqual([]);
  });
});
