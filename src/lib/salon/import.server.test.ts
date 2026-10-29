import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { applyImportApply, applyImportList, applyImportPreview, applyImportUndo, applyRebuildPreview, applySourcePrepare } = await import("./import.server");

const REVIEW = "0a709e15-6aab-4e88-9d5d-1f2d3c4b5a69";
const TEXT = JSON.stringify({ SALONS: { A: {} } });

function client(result: { data: unknown; error: { code?: string; message?: string } | null } | Error, user: unknown = { id: "u1" }) {
  const rpc = vi.fn(async () => {
    if (result instanceof Error) throw result;
    return result;
  });
  return { auth: { getUser: async () => ({ data: { user } }) }, rpc };
}

describe("applyImportPreview", () => {
  it("sends the parsed dataset to the database as the signed-in person and returns the review", async () => {
    const reply = { review: REVIEW, sha256: "x", summary: { ops: {}, byTable: {}, bySalon: {}, conflicts: 0, blocked: 0, missingSalons: [], documentsCompared: true }, items: [] };
    const c = client({ data: reply, error: null });
    expect(await applyImportPreview(c, { text: TEXT })).toEqual({ ok: true, data: reply });
    expect(c.rpc).toHaveBeenCalledWith("salon_import_preview", { p_candidate: { SALONS: { A: {} } } });
  });
  it("refuses a file that is not a dataset, too large, or not text, before calling the database", async () => {
    const c = client({ data: null, error: null });
    for (const text of ["", "{nope", '{"a":1}', "x".repeat(4_000_001), 5, undefined]) expect((await applyImportPreview(c, { text } as never)).ok).toBe(false);
    expect(c.rpc).not.toHaveBeenCalled();
  });
  it("needs a session", async () => {
    const c = client({ data: null, error: null }, null);
    expect(await applyImportPreview(c, { text: TEXT })).toMatchObject({ ok: false, error: { kind: "signin" } });
    expect(c.rpc).not.toHaveBeenCalled();
  });
  it("shows the database's own words, a permission message, and a retry message for an unreachable database (never 'no access')", async () => {
    expect(await applyImportPreview(client({ data: null, error: { code: "22023", message: "Unknown field \"x\" at $" } }), { text: TEXT })).toMatchObject({ ok: false, error: { kind: "validation", message: 'Unknown field "x" at $' } });
    expect(await applyImportPreview(client({ data: null, error: { code: "42501", message: "Only a Leadership Hub administrator can import source data" } }), { text: TEXT })).toMatchObject({ ok: false, error: { kind: "forbidden" } });
    expect(await applyImportPreview(client(new Error("fetch failed")), { text: TEXT })).toMatchObject({ ok: false, error: { kind: "unavailable" } });
  });
});

describe("applyImportApply", () => {
  it("passes the review, the choices and the trimmed note", async () => {
    const c = client({ data: { batch: REVIEW, changes: {} }, error: null });
    const choices = { "rooms|S/1": { dims: "hub" }, "doors|S/Front": "source", "rooms|S/2": "skip" };
    expect(await applyImportApply(c, { review: REVIEW, choices, note: " Fall update " })).toMatchObject({ ok: true });
    expect(c.rpc).toHaveBeenCalledWith("salon_import_apply", { p_review: REVIEW, p_choices: choices, p_note: "Fall update" });
  });
  it("refuses a bad review id, bad choices or a missing note before calling the database", async () => {
    const c = client({ data: { batch: REVIEW }, error: null });
    for (const input of [
      { review: "nope", choices: {}, note: "x" },
      { review: REVIEW, choices: { a: "maybe" }, note: "x" },
      { review: REVIEW, choices: { a: { dims: "both" } }, note: "x" },
      { review: REVIEW, choices: [], note: "x" },
      { review: REVIEW, choices: {}, note: "  " },
      { review: REVIEW, choices: {}, note: "n".repeat(501) },
      undefined,
    ]) expect((await applyImportApply(c, input as never)).ok).toBe(false);
    expect(c.rpc).not.toHaveBeenCalled();
  });
  it("keeps the database's wording for a stale review and for undecided conflicts", async () => {
    const stale = await applyImportApply(client({ data: null, error: { code: "SL409", message: "The data changed since this review. Run the review again." } }), { review: REVIEW, choices: {}, note: "x" });
    expect(stale).toEqual({ ok: false, error: { kind: "conflict", message: "The data changed since this review. Run the review again." } });
    const open = await applyImportApply(client({ data: null, error: { code: "22023", message: "Decide every conflict first (2 left)" } }), { review: REVIEW, choices: {}, note: "x" });
    expect(open).toMatchObject({ ok: false, error: { kind: "validation", message: "Decide every conflict first (2 left)" } });
  });
});

describe("applyImportUndo and applyImportList", () => {
  it("undoes a batch, optionally only the untouched records", async () => {
    const c = client({ data: { batch: REVIEW, undone: 3, skipped: 1 }, error: null });
    expect(await applyImportUndo(c, { batch: REVIEW, onlyUntouched: true })).toMatchObject({ ok: true, data: { undone: 3 } });
    expect(c.rpc).toHaveBeenCalledWith("salon_undo_import", { p_batch: REVIEW, p_only_untouched: true });
    await applyImportUndo(c, { batch: REVIEW });
    expect(c.rpc).toHaveBeenLastCalledWith("salon_undo_import", { p_batch: REVIEW, p_only_untouched: false });
    expect((await applyImportUndo(c, { batch: "nope" })).ok).toBe(false);
  });
  it("lists the batches", async () => {
    expect(await applyImportList(client({ data: [{ id: REVIEW }], error: null }))).toMatchObject({ ok: true, data: [{ id: REVIEW }] });
    expect((await applyImportList(client({ data: {}, error: null }))).ok).toBe(false);
  });
});

describe("rebuild from source files", () => {
  const FOLDER = "0a709e15-6aab-4e88-9d5d-1f2d3c4b5a69";
  const NAMES = ["SALON DETAILS (August 31, 2026).xlsx", "Assets Export 20261006.csv", "Lease_Portfolio_Master.xlsx", "HVAC Quick Reference - Sun Tan City.xlsx"];
  const PATHS = NAMES.map((n) => `${FOLDER}/${n}`);
  const reply = { review: REVIEW, sha256: "x", summary: { ops: {}, byTable: {}, bySalon: {}, conflicts: 0, blocked: 0, missingSalons: [], documentsCompared: false }, items: [] };

  function storageClient(over: { upload?: { message: string } | null; session?: string | null; rpc?: { data: unknown; error: { code?: string; message?: string } | null } } = {}) {
    const issued: string[] = [];
    const rpc = vi.fn(async () => over.rpc ?? { data: reply, error: null });
    return {
      issued,
      rpc,
      auth: { getUser: async () => ({ data: { user: { id: "u" } } }), getSession: async () => ({ data: { session: over.session === null ? null : { access_token: over.session ?? "jwt-123" } } }) },
      storage: {
        from: (bucket: string) => {
          expect(bucket).toBe("salon-sources");
          return {
            createSignedUploadUrl: async (p: string) => {
              issued.push(p);
              return over.upload ? { data: null, error: over.upload } : { data: { signedUrl: `https://files.example/up/${p}`, token: "t", path: p }, error: null };
            },
            createSignedUrl: async () => ({ data: null, error: null }),
          };
        },
      },
    };
  }

  it("issues one upload address per file under one new folder, typed from the extension", async () => {
    const c = storageClient();
    const r = await applySourcePrepare(c, { files: NAMES.map((name) => ({ name, size: 1000 })) });
    expect(r.ok && r.data.map((x) => x.name)).toEqual(NAMES);
    expect(new Set(c.issued.map((p) => p.split("/")[0])).size).toBe(1);
    expect(r.ok && r.data.map((x) => x.contentType)).toEqual(["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "text/csv", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"]);
  });
  it("stores a file under the name the parser looks for, whichever way the person spelled it", async () => {
    const c = storageClient();
    const names = ["SALON_DETAILS (Aug 31, 2026).xlsx", "Assets_Export 2026.csv", "Lease Portfolio Master.xlsx", "HVAC_Quick_Reference - Sun Tan City.xlsx", "lease docs.json"];
    const r = await applySourcePrepare(c, { files: names.map((name) => ({ name, size: 10 })) });
    expect(r.ok && r.data.map((x) => x.path.split("/")[1])).toEqual(["SALON DETAILS (Aug 31, 2026).xlsx", "Assets Export 2026.csv", "Lease_Portfolio_Master.xlsx", "HVAC Quick Reference - Sun Tan City.xlsx", "lease_docs.json"]);
    expect(r.ok && r.data.map((x) => x.name)).toEqual(names); // the browser matches its files by the name it sent
  });
  it("refuses missing or unknown files, odd names, big files and non-administrators", async () => {
    const c = storageClient();
    for (const files of [[], NAMES.slice(0, 3).map((name) => ({ name, size: 1 })), [...NAMES, "x.txt"].map((name) => ({ name, size: 1 })), NAMES.map((name) => ({ name: name + "/../x", size: 1 })), NAMES.map((name) => ({ name, size: 26_214_401 }))]) {
      expect((await applySourcePrepare(c, { files })).ok).toBe(false);
    }
    expect(c.issued).toHaveLength(0);
    const denied = storageClient({ upload: { message: "new row violates row-level security policy" } });
    expect(await applySourcePrepare(denied, { files: NAMES.map((name) => ({ name, size: 1 })) })).toMatchObject({ ok: false, error: { kind: "forbidden" } });
  });

  const ok = (body: unknown, status = 200) => vi.fn(async () => ({ ok: status < 300, status, json: async () => body }));
  it("calls the parse function with the caller's own token and the file locations, then reviews the dataset", async () => {
    const c = storageClient();
    const f = ok({ ok: true, dataset: { SALONS: { A: {} } }, run: {} });
    expect(await applyRebuildPreview(c, { paths: PATHS, origin: "https://hub.example" }, f as never)).toEqual({ ok: true, data: reply });
    expect(f).toHaveBeenCalledWith("https://hub.example/api/salon_parse", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer jwt-123" },
      body: JSON.stringify({ files: PATHS.map((path) => ({ bucket: "salon-sources", path })) }),
    });
    expect(c.rpc).toHaveBeenCalledWith("salon_import_preview", { p_candidate: { SALONS: { A: {} } } });
  });
  it("refuses bad paths, mixed folders and a bad origin without calling anything", async () => {
    const f = ok({ ok: true, dataset: {} });
    const c = storageClient();
    for (const input of [
      { paths: PATHS.slice(0, 3), origin: "https://hub.example" },
      { paths: ["../x", ...PATHS.slice(1)], origin: "https://hub.example" },
      { paths: [PATHS[0], ...PATHS.slice(1, 3), `1a709e15-6aab-4e88-9d5d-1f2d3c4b5a69/${NAMES[3]}`], origin: "https://hub.example" },
      { paths: PATHS, origin: "javascript:alert(1)" },
      { paths: PATHS, origin: "https://evil.example/path" },
    ]) expect((await applyRebuildPreview(c, input, f as never)).ok).toBe(false);
    expect(f).not.toHaveBeenCalled();
  });
  it("needs a session; passes the function's own error message; maps 401/403; an unreachable function is a retry message", async () => {
    expect(await applyRebuildPreview(storageClient({ session: null }), { paths: PATHS, origin: "https://hub.example" }, ok({}) as never)).toMatchObject({ ok: false, error: { kind: "signin" } });
    const c = storageClient();
    expect(await applyRebuildPreview(c, { paths: PATHS, origin: "https://hub.example" }, ok({ ok: false, code: "unmapped", message: "UNMAPPED LOCATION NE Nowhere" }, 422) as never)).toMatchObject({ ok: false, error: { kind: "validation", message: "UNMAPPED LOCATION NE Nowhere" } });
    expect(await applyRebuildPreview(c, { paths: PATHS, origin: "https://hub.example" }, ok({}, 401) as never)).toMatchObject({ ok: false, error: { kind: "signin" } });
    expect(await applyRebuildPreview(c, { paths: PATHS, origin: "https://hub.example" }, ok({}, 403) as never)).toMatchObject({ ok: false, error: { kind: "forbidden" } });
    expect(await applyRebuildPreview(c, { paths: PATHS, origin: "https://hub.example" }, vi.fn(async () => { throw new Error("boom"); }) as never)).toMatchObject({ ok: false, error: { kind: "unavailable" } });
    expect(await applyRebuildPreview(c, { paths: PATHS, origin: "https://hub.example" }, ok({ ok: false, message: "down" }, 502) as never)).toMatchObject({ ok: false, error: { kind: "unavailable" } });
  });
});
