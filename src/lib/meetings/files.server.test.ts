import { beforeEach, describe, expect, it } from "vitest";
import { fixtureFiles } from "./files.fixture";
import { finishUpload, openFile, prepareUpload, type Ctx, type FilesClient } from "./files.server";

const PDF = Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0, 0, 0, 0, 0, 0, 0, 0]);
const ZIP = Uint8Array.from([0x50, 0x4b, 3, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);

function client(over: { signedUrl?: string; uploadError?: string; signError?: string } = {}): FilesClient & { calls: string[]; downloads: unknown[] } {
  const calls: string[] = [];
  const downloads: unknown[] = [];
  return {
    calls,
    downloads,
    auth: { getUser: async () => ({ data: { user: { user_metadata: { full_name: "Pat Example" } } } }) },
    storage: {
      from: (bucket: string) => ({
        createSignedUploadUrl: async (path: string) => {
          calls.push(`upload:${bucket}:${path}`);
          return over.uploadError ? { data: null, error: { message: over.uploadError } } : { data: { signedUrl: "https://s.example/up", token: "t", path }, error: null };
        },
        createSignedUrl: async (path: string, seconds: number, options?: { download?: string | boolean }) => {
          calls.push(`sign:${bucket}:${path}:${seconds}`);
          downloads.push(options?.download);
          return over.signError ? { data: null, error: { message: over.signError } } : { data: { signedUrl: over.signedUrl ?? "https://s.example/get" }, error: null };
        },
      }),
    },
  };
}
const real = (c: FilesClient): Ctx => ({ client: c, fixture: false, random: () => "abcdef123456" });
const fixture: Ctx = { client: null, fixture: true, random: () => "abcdef123456" };
const found = async () => ({ ok: true, status: 206, headers: { get: () => null }, arrayBuffer: async () => new ArrayBuffer(1) });
const status = (code: number) => async () => ({ ok: code >= 200 && code < 300, status: code, headers: { get: () => null }, arrayBuffer: async () => new ArrayBuffer(0) });
const range = (bytes: Uint8Array, total: number) => async () => ({ ok: true, headers: { get: () => `bytes 0-15/${total}` }, arrayBuffer: async () => bytes.buffer.slice(0) as ArrayBuffer });

describe("prepareUpload", () => {
  it("signs an upload address for exactly <meeting>/<issue>/<random>-<clean name> in the private bucket", async () => {
    const c = client();
    const r = await prepareUpload(real(c), { key: "leadership", issueId: "i1", name: "Q3 plan.pdf", size: 100 });
    expect(r).toMatchObject({ ok: true, data: { mode: "storage", path: "leadership/i1/abcdef123456-Q3_plan.pdf", contentType: "application/pdf" } });
    expect(c.calls).toEqual(["upload:l10-files:leadership/i1/abcdef123456-Q3_plan.pdf"]);
  });
  it("refuses a bad meeting, issue id, type or size before touching storage", async () => {
    const c = client();
    for (const input of [
      { key: "nosuch", issueId: "i1", name: "a.pdf", size: 1 },
      { key: "leadership", issueId: "../x", name: "a.pdf", size: 1 },
      { key: "leadership", issueId: "i1", name: "a.exe", size: 1 },
      { key: "leadership", issueId: "i1", name: "a.pdf", size: 26_214_401 },
    ]) expect((await prepareUpload(real(c), input)).ok).toBe(false);
    expect(c.calls).toEqual([]);
  });
  it("says so plainly when storage refuses the person or is not connected", async () => {
    const denied = await prepareUpload(real(client({ uploadError: "new row violates row-level security policy" })), { key: "leadership", issueId: "i1", name: "a.pdf", size: 1 });
    expect(denied).toMatchObject({ ok: false, error: { kind: "forbidden" } });
    const none = await prepareUpload({ client: null, fixture: false }, { key: "leadership", issueId: "i1", name: "a.pdf", size: 1 });
    expect(none).toMatchObject({ ok: false, error: { kind: "unavailable" } });
  });
});

describe("finishUpload", () => {
  const input = { key: "leadership", issueId: "i1", path: "leadership/i1/abcdef123456-a.pdf", name: "a.pdf" };
  it("returns the reference when the stored file looks like a PDF, with its real size", async () => {
    const r = await finishUpload(real(client()), input, range(PDF, 4321));
    expect(r).toEqual({ ok: true, data: { name: "a.pdf", path: input.path, size: 4321, bucket: "l10-files", uploadedBy: "Pat" } });
  });
  it("refuses a renamed file (first bytes) and an oversized stored object", async () => {
    expect(await finishUpload(real(client()), input, range(ZIP, 10))).toMatchObject({ ok: false, error: { kind: "validation" } });
    expect(await finishUpload(real(client()), input, range(PDF, 30_000_000))).toMatchObject({ ok: false, error: { message: expect.stringMatching(/25 MB/) } });
  });
  it("refuses a path for another meeting or issue, or with traversal", async () => {
    for (const path of ["maintenance/i1/abcdef123456-a.pdf", "leadership/i2/abcdef123456-a.pdf", "leadership/i1/../abcdef123456-a.pdf", "leadership/i1/x/abcdef123456-a.pdf"])
      expect((await finishUpload(real(client()), { ...input, path }, range(PDF, 10))).ok).toBe(false);
  });
  it("refuses an extension that differs from the stored file's", async () => {
    expect((await finishUpload(real(client()), { ...input, name: "a.png" }, range(PDF, 10))).ok).toBe(false);
  });
});

describe("openFile", () => {
  it("signs a link for exactly one hour for a path inside the meeting", async () => {
    const c = client();
    expect(await openFile(real(c), { key: "leadership", path: "leadership/i1/abcdef123456-a.pdf" }, found)).toEqual({ ok: true, data: { kind: "url", url: "https://s.example/get" } });
    expect(c.calls).toEqual(["sign:l10-files:leadership/i1/abcdef123456-a.pdf:3600"]);
  });
  it("asks for the link to download under the name shown on the issue, not the stored name with its random prefix", async () => {
    const c = client();
    const path = "leadership/crgn3fpv/abcdef123456-L10.docx";
    await openFile(real(c), { key: "leadership", path, name: "L10.docx" }, found);
    await openFile(real(c), { key: "leadership", path, name: 'Q3 "plan"; final/v2.docx' }, found);
    await openFile(real(c), { key: "leadership", path }, found); // no name known: the stored name without its prefix
    expect(c.downloads).toEqual(["L10.docx", "Q3 _plan_ final_v2.docx", "L10.docx"]);
  });
  it("looks for the stored object before handing out a link: a missing one gets a plain message, not a dead link", async () => {
    const path = "leadership/crgn3fpv/n4z62oqa-L10.docx"; // an old-app path that happens to look like the hub's own
    for (const code of [404, 400]) {
      expect(await openFile(real(client()), { key: "leadership", path }, status(code))).toMatchObject({ ok: false, error: { kind: "missing", message: expect.stringMatching(/not been copied/) } });
    }
    expect(await openFile(real(client()), { key: "leadership", path }, status(500))).toMatchObject({ ok: false, error: { kind: "unavailable" } });
    expect(await openFile(real(client()), { key: "leadership", path }, async () => { throw new Error("offline"); })).toMatchObject({ ok: false, error: { kind: "unavailable" } });
  });
  it("never signs a path outside the meeting or with traversal", async () => {
    const c = client();
    for (const path of ["maintenance/i1/x-a.pdf", "leadership/../maintenance/x-a.pdf", "leadership/i1/a/b.pdf"]) expect((await openFile(real(c), { key: "leadership", path })).ok).toBe(false);
    expect(c.calls).toEqual([]);
  });
  it("never sends a legacy path to Storage: it is reported as not copied yet", async () => {
    const c = client();
    for (const path of ["leadership/i3/sample.pdf", "leadership/i3/k3j2h1x9-notes.txt", "leadership/i3/abcdef123456-Plan.PDF"]) {
      expect(await openFile(real(c), { key: "leadership", path })).toMatchObject({ ok: false, error: { kind: "missing" } });
    }
    expect(c.calls).toEqual([]);
  });
  it("uploads a mixed-case name with spaces and accents under a clean path", async () => {
    const r = await prepareUpload(real(client()), { key: "leadership", issueId: "i1", name: "Résumé REPORT.PDF", size: 10 });
    expect(r).toMatchObject({ ok: true, data: { path: "leadership/i1/abcdef123456-Resume_REPORT.pdf" } });
  });
  it("says clearly that a listed file has not been copied yet instead of failing", async () => {
    const r = await openFile(real(client({ signError: "Object not found" })), { key: "leadership", path: "leadership/i1/abcdef123456-sample.pdf" });
    expect(r).toMatchObject({ ok: false, error: { kind: "missing", message: expect.stringMatching(/not been copied/) } });
  });
});

describe("fixture mode (fake in-memory store)", () => {
  beforeEach(() => fixtureFiles().clear());
  it("attaches and opens a file without any storage, and reports a missing one", async () => {
    const prep = await prepareUpload(fixture, { key: "leadership", issueId: "i1", name: "a.pdf", size: PDF.length });
    expect(prep).toMatchObject({ ok: true, data: { mode: "fixture" } });
    const path = (prep as { ok: true; data: { path: string } }).data.path;
    expect((await finishUpload(fixture, { key: "leadership", issueId: "i1", path, name: "a.pdf" })).ok).toBe(false); // nothing uploaded yet
    fixtureFiles().set(path, { bytes: PDF, mime: "application/pdf" });
    expect(await finishUpload(fixture, { key: "leadership", issueId: "i1", path, name: "a.pdf" })).toMatchObject({ ok: true, data: { size: 16 } });
    expect(await openFile(fixture, { key: "leadership", path })).toMatchObject({ ok: true, data: { kind: "inline", mime: "application/pdf" } });
    expect(await openFile(fixture, { key: "leadership", path: "leadership/i3/sample.pdf" })).toMatchObject({ ok: false, error: { kind: "missing" } });
  });
});
