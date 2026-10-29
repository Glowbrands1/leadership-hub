import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { applyImportApply, applyImportList, applyImportPreview, applyImportUndo } = await import("./import.server");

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
