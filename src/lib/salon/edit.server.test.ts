import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { applyFileHistory, applyFileList, applyFileRemove, applyFileRestore, applyFileFinish, applyFilePrepare, applyFileUrl, applyResolveDiscrepancy, applyUpdateSetting, applyRowAdd, applyRowRemove, applyRowUpdate, applyBedAdd, applyBedRemove, applyBedUpdate, applyAddHvacUnit, applyHistory, applyHvacUpdate, applyRemoveHvacUnit, applyRemovedRecords, applyRestoreRecord, applyRestoreValue, applyRevertToSource, applySalonUpdate } = await import("./edit.server");

const ID = "0a709e15-6aab-4e88-9d5d-1f2d3c4b5a69";

function client(rpcResult: { data: unknown; error: { code?: string; message?: string } | null } | Error, user: unknown = { id: "u1" }) {
  const rpc = vi.fn(async () => {
    if (rpcResult instanceof Error) throw rpcResult;
    return rpcResult;
  });
  return { auth: { getUser: async () => ({ data: { user } }) }, rpc };
}

describe("applyHvacUpdate", () => {
  it("passes the expected version and the changes to the database function, as the signed-in person", async () => {
    const c = client({ data: { id: ID, version: 3, updated_at: "2026-10-30T00:00:00Z" }, error: null });
    expect(await applyHvacUpdate(c, { id: ID, expectedVersion: 2, changes: { make: "Carrier" } })).toEqual({ ok: true, version: 3 });
    expect(c.rpc).toHaveBeenCalledWith("salon_update_hvac_unit", { p_id: ID, p_expected_version: 2, p_changes: { make: "Carrier" } });
  });

  it("does not touch the database without a session", async () => {
    const c = client({ data: null, error: null }, null);
    const r = await applyHvacUpdate(c, { id: ID, expectedVersion: 1, changes: { make: "x" } });
    expect(r).toMatchObject({ ok: false, error: { kind: "signin" } });
    expect(c.rpc).not.toHaveBeenCalled();
  });

  it("rejects malformed input before calling the database", async () => {
    const c = client({ data: null, error: null });
    for (const input of [
      { id: "nope", expectedVersion: 1, changes: { make: "x" } },
      { id: ID, expectedVersion: 0, changes: { make: "x" } },
      { id: ID, expectedVersion: 1.5, changes: { make: "x" } },
      { id: ID, expectedVersion: 1, changes: [] },
      { id: ID, expectedVersion: 1, changes: { age: 3 } },
      { id: ID, expectedVersion: 1, changes: { tons: "abc" } },
      undefined,
    ]) {
      const r = await applyHvacUpdate(c, input as never);
      expect(r.ok).toBe(false);
    }
    expect(c.rpc).not.toHaveBeenCalled();
  });

  it("maps 22023 to a field message, SL409 to the conflict message and 42501 to a permission message", async () => {
    const run = (error: { code: string; message: string }) => applyHvacUpdate(client({ data: null, error }), { id: ID, expectedVersion: 1, changes: { make: "x" } });
    expect(await run({ code: "22023", message: "make must be text" })).toEqual({ ok: false, error: { kind: "validation", message: "make must be text", field: "make" } });
    expect(await run({ code: "SL409", message: "Someone else changed this. Review and retry." })).toEqual({
      ok: false,
      error: { kind: "conflict", message: "Someone else changed this. Review and retry." },
    });
    expect(await run({ code: "42501", message: "Not authorized to edit Salon Details" })).toMatchObject({ ok: false, error: { kind: "forbidden" } });
  });

  it("an unreachable database is a retryable error, never 'no access'", async () => {
    const r = await applyHvacUpdate(client(new TypeError("fetch failed")), { id: ID, expectedVersion: 1, changes: { make: "x" } });
    expect(r).toMatchObject({ ok: false, error: { kind: "unavailable" } });
    if (!r.ok) expect(r.error.message).not.toMatch(/no access/i);
  });
});

describe("applySalonUpdate", () => {
  it("sends the salon code, expected version and changes as the signed-in person", async () => {
    const c = client({ data: { code: "KS-LAW", version: 2, updated_at: "2026-10-30T00:00:00Z" }, error: null });
    expect(await applySalonUpdate(c, { code: "KS-LAW", expectedVersion: 1, changes: { tv_counter: '55"' } })).toEqual({ ok: true, version: 2 });
    expect(c.rpc).toHaveBeenCalledWith("salon_update_salon", { p_code: "KS-LAW", p_expected_version: 1, p_changes: { tv_counter: '55"' } });
  });

  it("rejects a bad code, version, field or value before calling the database", async () => {
    const c = client({ data: null, error: null });
    for (const input of [
      { code: "KS LAW; drop", expectedVersion: 1, changes: { phone: "402-555-0100" } },
      { code: "KS-LAW", expectedVersion: 0, changes: { phone: "402-555-0100" } },
      { code: "KS-LAW", expectedVersion: 1, changes: { name: "X" } },
      { code: "KS-LAW", expectedVersion: 1, changes: { tv_lobby: "55" } },
      { code: "KS-LAW", expectedVersion: 1, changes: null },
    ]) {
      expect((await applySalonUpdate(c, input as never)).ok).toBe(false);
    }
    expect(c.rpc).not.toHaveBeenCalled();
  });

  it("maps 22023 to the page's field, SL409 to the conflict message and a missing session to sign-in", async () => {
    const run = (error: { code: string; message: string }) => applySalonUpdate(client({ data: null, error }), { code: "KS-LAW", expectedVersion: 1, changes: { phone: "402-555-0100" } });
    expect(await run({ code: "22023", message: "phone must have at least 7 digits, or be blank" })).toEqual({
      ok: false,
      error: { kind: "validation", message: "phone must have at least 7 digits, or be blank", field: "phone" },
    });
    expect(await run({ code: "SL409", message: "x" })).toMatchObject({ error: { kind: "conflict", message: "Someone else changed this. Review and retry." } });
    expect(await run({ code: "SL404", message: "x" })).toMatchObject({ error: { kind: "gone" } });
    const c = client({ data: null, error: null }, null);
    expect(await applySalonUpdate(c, { code: "KS-LAW", expectedVersion: 1, changes: { phone: "402-555-0100" } })).toMatchObject({ error: { kind: "signin" } });
    expect(c.rpc).not.toHaveBeenCalled();
  });

  it("an unreachable database is a retryable error", async () => {
    const r = await applySalonUpdate(client(new TypeError("fetch failed")), { code: "KS-LAW", expectedVersion: 1, changes: { phone: "402-555-0100" } });
    expect(r).toMatchObject({ ok: false, error: { kind: "unavailable" } });
  });
});

describe("history and restore calls", () => {
  const ok = (data: unknown) => client({ data, error: null });

  it("history: allow-listed table and a sane row id only; passes the reply through", async () => {
    const c = ok({ entries: [{ id: 1 }], source: { make: "x" } });
    expect(await applyHistory(c, { table: "hvac_units", rowId: ID })).toEqual({ ok: true, data: { entries: [{ id: 1 }], source: { make: "x" } } });
    expect(c.rpc).toHaveBeenCalledWith("salon_history", { p_table: "hvac_units", p_row_id: ID });
    const d = ok({});
    for (const input of [{ table: "audit_log", rowId: "1" }, { table: "hvac_units", rowId: "" }, { table: "hvac_units", rowId: "x".repeat(81) }, undefined]) {
      expect((await applyHistory(d, input as never)).ok).toBe(false);
    }
    expect(d.rpc).not.toHaveBeenCalled();
  });

  it("history: a viewer's refusal is a permission message, never raw", async () => {
    const r = await applyHistory(client({ data: null, error: { code: "42501", message: "Not authorized to read Salon history" } }), { table: "hvac_units", rowId: ID });
    expect(r).toMatchObject({ ok: false, error: { kind: "forbidden" } });
  });

  it("restore value: sends the entry and the expected version; conflict maps to the conflict message", async () => {
    const c = ok({ id: ID, version: 6, updated_at: "x" });
    expect(await applyRestoreValue(c, { table: "hvac_units", id: ID, expectedVersion: 5, column: "make", auditId: 12 })).toEqual({ ok: true, version: 6 });
    expect(c.rpc).toHaveBeenCalledWith("salon_restore_value", { p_table: "hvac_units", p_id: ID, p_expected_version: 5, p_column: "make", p_audit_id: 12 });
    const stale = client({ data: null, error: { code: "SL409", message: "x" } });
    expect(await applyRestoreValue(stale, { table: "hvac_units", id: ID, expectedVersion: 4, column: "make", auditId: 12 })).toMatchObject({ error: { kind: "conflict", message: "Someone else changed this. Review and retry." } });
  });

  it("restore value and revert reject bad input before any call", async () => {
    const c = ok({});
    for (const input of [
      { table: "hvac_units", id: ID, expectedVersion: 0, column: "make", auditId: 1 },
      { table: "hvac_units", id: ID, expectedVersion: 1, column: "make; drop", auditId: 1 },
      { table: "hvac_units", id: ID, expectedVersion: 1, column: "make", auditId: -1 },
      { table: "nope", id: ID, expectedVersion: 1, column: "make", auditId: 1 },
    ]) {
      expect((await applyRestoreValue(c, input as never)).ok).toBe(false);
    }
    expect((await applyRevertToSource(c, { table: "hvac_units", id: ID, expectedVersion: 1, column: "a b" })).ok).toBe(false);
    expect(c.rpc).not.toHaveBeenCalled();
    const r = ok({ id: ID, version: 3 });
    expect(await applyRevertToSource(r, { table: "salons", id: "KS-LAW", expectedVersion: 2, column: "tv_note" })).toEqual({ ok: true, version: 3 });
    expect(r.rpc).toHaveBeenCalledWith("salon_revert_to_source", { p_table: "salons", p_id: "KS-LAW", p_expected_version: 2, p_column: "tv_note" });
  });

  it("add, remove, restore record and removed list call the right functions", async () => {
    const a = ok({ id: ID, version: 1 });
    expect(await applyAddHvacUnit(a, { code: "KS-LAW", values: { tag: "T-1" } })).toEqual({ ok: true, version: 1 });
    expect(a.rpc).toHaveBeenCalledWith("salon_add_hvac_unit", { p_code: "KS-LAW", p_values: { tag: "T-1" } });
    expect((await applyAddHvacUnit(a, { code: "KS-LAW", values: { pos: "x" } })).ok).toBe(false); // no tag
    const rm = ok({ id: ID, removed: true });
    expect(await applyRemoveHvacUnit(rm, { id: ID, expectedVersion: 3 })).toEqual({ ok: true, version: 3 });
    expect(rm.rpc).toHaveBeenCalledWith("salon_remove_hvac_unit", { p_id: ID, p_expected_version: 3 });
    expect((await applyRemoveHvacUnit(rm, { id: "nope", expectedVersion: 3 })).ok).toBe(false);
    const rr = ok({ id: ID, version: 2 });
    expect(await applyRestoreRecord(rr, { table: "hvac_units", auditId: 31 })).toEqual({ ok: true, version: 2 });
    expect(rr.rpc).toHaveBeenCalledWith("salon_restore_row", { p_table: "hvac_units", p_audit_id: 31 });
    expect((await applyRestoreRecord(rr, { table: "salons", auditId: 31 })).ok).toBe(false);
    const list = ok([{ audit_id: 31, row_id: ID, at: "x", by: null, label: "Unit" }]);
    expect(await applyRemovedRecords(list, { table: "hvac_units", code: "KS-LAW" })).toMatchObject({ ok: true, data: [{ audit_id: 31 }] });
    expect(list.rpc).toHaveBeenCalledWith("salon_removed_records", { p_table: "hvac_units", p_salon_code: "KS-LAW" });
  });

  it("without a session none of them reach the database", async () => {
    const c = client({ data: null, error: null }, null);
    expect(await applyHistory(c, { table: "hvac_units", rowId: ID })).toMatchObject({ error: { kind: "signin" } });
    expect(await applyRestoreRecord(c, { table: "hvac_units", auditId: 1 })).toMatchObject({ error: { kind: "signin" } });
    expect(c.rpc).not.toHaveBeenCalled();
  });

  it("an unreachable database is a retryable error for reads and writes", async () => {
    expect(await applyHistory(client(new TypeError("fetch failed")), { table: "hvac_units", rowId: ID })).toMatchObject({ error: { kind: "unavailable" } });
    expect(await applyRemoveHvacUnit(client(new TypeError("fetch failed")), { id: ID, expectedVersion: 1 })).toMatchObject({ error: { kind: "unavailable" } });
  });
});

describe("beds", () => {
  const BED = "0a709e15-6aab-4e88-9d5d-1f2d3c4b5a69";
  it("update: sends id, expected version and changes; rejects bad input before the call", async () => {
    const c = client({ data: { id: BED, version: 2, updated_at: "x" }, error: null });
    expect(await applyBedUpdate(c, { id: BED, expectedVersion: 1, changes: { sn: "A1", notes: ["x"] } })).toEqual({ ok: true, version: 2 });
    expect(c.rpc).toHaveBeenCalledWith("salon_update_bed", { p_id: BED, p_expected_version: 1, p_changes: { sn: "A1", notes: ["x"] } });
    const d = client({ data: null, error: null });
    for (const input of [{ id: "nope", expectedVersion: 1, changes: { sn: "A" } }, { id: BED, expectedVersion: 0, changes: { sn: "A" } }, { id: BED, expectedVersion: 1, changes: { level: "l1" } }, { id: BED, expectedVersion: 1, changes: { notes: "x" } }]) {
      expect((await applyBedUpdate(d, input as never)).ok).toBe(false);
    }
    expect(d.rpc).not.toHaveBeenCalled();
  });

  it("update: database refusals map to field messages, conflicts and permission", async () => {
    const run = (error: { code: string; message: string }) => applyBedUpdate(client({ data: null, error }), { id: BED, expectedVersion: 1, changes: { sn: "A" } });
    expect(await run({ code: "22023", message: "sn A is already used by another bed at this salon" })).toMatchObject({ error: { kind: "validation", field: "sn" } });
    expect(await run({ code: "SL409", message: "x" })).toMatchObject({ error: { kind: "conflict" } });
    expect(await run({ code: "SL404", message: "x" })).toMatchObject({ error: { kind: "gone" } });
    expect(await run({ code: "42501", message: "x" })).toMatchObject({ error: { kind: "forbidden" } });
  });

  it("add and remove call the right functions and need a model / a valid id", async () => {
    const a = client({ data: { id: BED, version: 1 }, error: null });
    expect(await applyBedAdd(a, { roomId: BED, values: { model: "m1", sn: "Z" } })).toEqual({ ok: true, version: 1 });
    expect(a.rpc).toHaveBeenCalledWith("salon_add_bed", { p_room_id: BED, p_values: { model: "m1", sn: "Z" } });
    expect((await applyBedAdd(a, { roomId: BED, values: { sn: "Z" } })).ok).toBe(false);
    expect((await applyBedAdd(a, { roomId: "x", values: { model: "m1" } })).ok).toBe(false);
    const r = client({ data: { id: BED, removed: true }, error: null });
    expect(await applyBedRemove(r, { id: BED, expectedVersion: 4 })).toEqual({ ok: true, version: 4 });
    expect(r.rpc).toHaveBeenCalledWith("salon_remove_bed", { p_id: BED, p_expected_version: 4 });
  });

  it("restore of beds goes through the same checked calls", async () => {
    const c = client({ data: { id: BED, version: 3 }, error: null });
    expect(await applyRestoreValue(c, { table: "room_equipment", id: BED, expectedVersion: 2, column: "notes", auditId: 9 })).toEqual({ ok: true, version: 3 });
    expect(await applyRestoreRecord(c, { table: "room_equipment", auditId: 9 })).toEqual({ ok: true, version: 3 });
    expect((await applyRestoreRecord(c, { table: "salons", auditId: 9 })).ok).toBe(false);
    const list = client({ data: [{ audit_id: 9, row_id: BED, at: "x", by: null, label: "Rm 1", room_row_id: BED }], error: null });
    expect(await applyRemovedRecords(list, { table: "room_equipment", code: "KS-LAW" })).toMatchObject({ ok: true });
    expect((await applyHistory(client({ data: { entries: [], source: null }, error: null }), { table: "room_equipment", rowId: BED })).ok).toBe(true);
  });
});

describe("fixtures, doors, legend items", () => {
  const ROW = "0a709e15-6aab-4e88-9d5d-1f2d3c4b5a69";
  const reply = (version = 2) => client({ data: { id: ROW, version, updated_at: "x" }, error: null });

  it("update calls the right function for each kind with the checked changes", async () => {
    for (const [kind, rpc, changes] of [
      ["fixture", "salon_update_fixture", { x: 5 }],
      ["door", "salon_update_door", { label: "Back" }],
      ["legend", "salon_update_legend_item", { item: "E = Emergency light" }],
    ] as const) {
      const c = reply();
      expect(await applyRowUpdate(c, { kind, id: ROW, expectedVersion: 1, changes })).toEqual({ ok: true, version: 2 });
      expect(c.rpc).toHaveBeenCalledWith(rpc, { p_id: ROW, p_expected_version: 1, p_changes: changes });
    }
  });

  it("rejects unknown kinds, bad ids and bad values before any call", async () => {
    const c = reply();
    for (const input of [
      { kind: "audit", id: ROW, expectedVersion: 1, changes: { x: 1 } },
      { kind: "toString", id: ROW, expectedVersion: 1, changes: { x: 1 } },
      { kind: "fixture", id: "nope", expectedVersion: 1, changes: { x: 1 } },
      { kind: "fixture", id: ROW, expectedVersion: 0, changes: { x: 1 } },
      { kind: "fixture", id: ROW, expectedVersion: 1, changes: { x: 99999 } },
      { kind: "door", id: ROW, expectedVersion: 1, changes: { w: 0 } },
      { kind: "legend", id: ROW, expectedVersion: 1, changes: { item: "" } },
    ]) {
      expect((await applyRowUpdate(c, input as never)).ok).toBe(false);
    }
    expect(c.rpc).not.toHaveBeenCalled();
  });

  it("rooms go through the same calls", async () => {
    const c = reply();
    expect(await applyRowUpdate(c, { kind: "room", id: ROW, expectedVersion: 2, changes: { dims: "9 x 10" } })).toEqual({ ok: true, version: 2 });
    expect(c.rpc).toHaveBeenCalledWith("salon_update_room", { p_id: ROW, p_expected_version: 2, p_changes: { dims: "9 x 10" } });
    const a = reply(1);
    expect(await applyRowAdd(a, { kind: "room", code: "KS-LAW", values: { level: "empty", x: 1, y: 2, w: 3, h: 4 } })).toEqual({ ok: true, version: 1 });
    expect(a.rpc).toHaveBeenCalledWith("salon_add_room", { p_code: "KS-LAW", p_values: { level: "empty", x: 1, y: 2, w: 3, h: 4 } });
    expect((await applyRowAdd(a, { kind: "room", code: "KS-LAW", values: { level: "l1", x: 1, y: 2, w: 3, h: 4 } })).ok).toBe(false); // bed room without a number
    const r = client({ data: { id: ROW, removed: true }, error: null });
    expect(await applyRowRemove(r, { kind: "room", id: ROW, expectedVersion: 3 })).toEqual({ ok: true, version: 3 });
    expect(r.rpc).toHaveBeenCalledWith("salon_remove_room", { p_id: ROW, p_expected_version: 3 });
    const refused = client({ data: null, error: { code: "22023", message: "Rm 1 still has 2 beds. Remove them first, then remove the room." } });
    expect(await applyRowRemove(refused, { kind: "room", id: ROW, expectedVersion: 3 })).toMatchObject({ error: { kind: "validation", message: expect.stringContaining("still has 2 beds") } });
  });

  it("leases are updated by salon code; documents by uuid; actions and billbacks add without a salon code", async () => {
    const c = reply();
    expect(await applyRowUpdate(c, { kind: "lease", id: "KS-LAW", expectedVersion: 5, changes: { owner: "Me", cam_cap: "x" } })).toEqual({ ok: true, version: 2 });
    expect(c.rpc).toHaveBeenCalledWith("salon_update_lease", { p_code: "KS-LAW", p_expected_version: 5, p_changes: { owner: "Me", cam_cap: "x" } });
    expect((await applyRowUpdate(c, { kind: "lease", id: ROW, expectedVersion: 5, changes: { owner: "Me" } })).ok).toBe(false); // a uuid is not a salon code
    expect((await applyRowUpdate(c, { kind: "leaseDoc", id: "KS-LAW", expectedVersion: 5, changes: { file_name: "a.pdf" } })).ok).toBe(false);
    const a = reply(1);
    expect(await applyRowAdd(a, { kind: "action", code: "", values: { action: "Send notice", codes: ["KS-LAW"] } })).toEqual({ ok: true, version: 1 });
    expect(a.rpc).toHaveBeenCalledWith("salon_add_lease_action", { p_values: { action: "Send notice", codes: ["KS-LAW"] } });
    const d = reply(1);
    expect(await applyRowAdd(d, { kind: "leaseDoc", code: "KS-LAW", values: { file_name: "a.pdf" } })).toEqual({ ok: true, version: 1 });
    expect(d.rpc).toHaveBeenCalledWith("salon_add_lease_document", { p_code: "KS-LAW", p_values: { file_name: "a.pdf" } });
    expect((await applyRowAdd(d, { kind: "lease", code: "KS-LAW", values: { owner: "x" } })).ok).toBe(false); // leases cannot be added
    expect((await applyRowRemove(d, { kind: "lease", id: ROW, expectedVersion: 1 })).ok).toBe(false); // nor removed
    const b = reply(1);
    expect(await applyRowAdd(b, { kind: "billback", code: "", values: { code: "KS-LAW", store: "S", what: "W", low: 1, high: 2 } })).toEqual({ ok: true, version: 1 });
    expect(b.rpc).toHaveBeenCalledWith("salon_add_billback", { p_values: { code: "KS-LAW", store: "S", what: "W", low: 1, high: 2 } });
  });

  it("restore records and removed lists accept rooms, documents, actions and billbacks (portfolio lists use '*')", async () => {
    const c = client({ data: { id: ROW, version: 3 }, error: null });
    for (const table of ["rooms", "lease_documents", "lease_actions", "billbacks"]) expect(await applyRestoreRecord(c, { table, auditId: 5 })).toEqual({ ok: true, version: 3 });
    const l = client({ data: [], error: null });
    expect((await applyRemovedRecords(l, { table: "lease_actions", code: "*" })).ok).toBe(true);
    expect(l.rpc).toHaveBeenCalledWith("salon_removed_records", { p_table: "lease_actions", p_salon_code: "*" });
    expect((await applyRemovedRecords(l, { table: "rooms", code: "KS-LAW" })).ok).toBe(true);
    expect((await applyRemovedRecords(l, { table: "salons", code: "KS-LAW" })).ok).toBe(false);
  });

  it("add and remove", async () => {
    const a = reply(1);
    expect(await applyRowAdd(a, { kind: "fixture", code: "KS-LAW", values: { fixture_key: "EX", x: 1, y: 2 } })).toEqual({ ok: true, version: 1 });
    expect(a.rpc).toHaveBeenCalledWith("salon_add_fixture", { p_code: "KS-LAW", p_values: { fixture_key: "EX", x: 1, y: 2 } });
    expect((await applyRowAdd(a, { kind: "door", code: "KS-LAW", values: { label: "D" } })).ok).toBe(false);
    expect((await applyRowAdd(a, { kind: "legend", code: "bad code!", values: { item: "x" } })).ok).toBe(false);
    const r = client({ data: { id: ROW, removed: true }, error: null });
    expect(await applyRowRemove(r, { kind: "legend", id: ROW, expectedVersion: 3 })).toEqual({ ok: true, version: 3 });
    expect(r.rpc).toHaveBeenCalledWith("salon_remove_legend_item", { p_id: ROW, p_expected_version: 3 });
  });

  it("database refusals map to the page's fields, conflicts and permission", async () => {
    const run = (error: { code: string; message: string }) => applyRowUpdate(client({ data: null, error }), { kind: "door", id: ROW, expectedVersion: 1, changes: { x: 1 } });
    expect(await run({ code: "22023", message: "w must be a number between 1 and 5000" })).toMatchObject({ error: { kind: "validation", field: "w" } });
    expect(await run({ code: "SL409", message: "x" })).toMatchObject({ error: { kind: "conflict" } });
    expect(await run({ code: "42501", message: "x" })).toMatchObject({ error: { kind: "forbidden" } });
  });

  it("history and restore accept the three tables", async () => {
    const c = client({ data: { entries: [], source: null }, error: null });
    for (const table of ["fixtures", "doors", "legend_items"]) expect((await applyHistory(c, { table, rowId: ROW })).ok).toBe(true);
    const d = client({ data: { id: ROW, version: 3 }, error: null });
    expect(await applyRestoreRecord(d, { table: "doors", auditId: 5 })).toEqual({ ok: true, version: 3 });
    expect(await applyRestoreValue(d, { table: "fixtures", id: ROW, expectedVersion: 2, column: "x", auditId: 5 })).toEqual({ ok: true, version: 3 });
  });
});

describe("register actions, settings and gap rows", () => {
  const ROW = "0a709e15-6aab-4e88-9d5d-1f2d3c4b5a69";

  it("a register action sends the item, version, action and a note; nothing without a note", async () => {
    const c = client({ data: { id: "D-T1", version: 4, updated_at: "x" }, error: null });
    expect(await applyResolveDiscrepancy(c, { id: "D-T1", expectedVersion: 3, action: "confirm_newer", note: "Confirmed" })).toEqual({ ok: true, version: 4 });
    expect(c.rpc).toHaveBeenCalledWith("salon_resolve_discrepancy", { p_id: "D-T1", p_expected_version: 3, p_action: "confirm_newer", p_note: "Confirmed" });
    const d = client({ data: null, error: null });
    for (const input of [
      { id: "D-T1", expectedVersion: 3, action: "confirm_newer", note: " " },
      { id: "D-T1", expectedVersion: 3, action: "shrug", note: "n" },
      { id: "bad id!", expectedVersion: 3, action: "reopen", note: "n" },
      { id: "D-T1", expectedVersion: 0, action: "reopen", note: "n" },
    ]) expect((await applyResolveDiscrepancy(d, input as never)).ok).toBe(false);
    expect(d.rpc).not.toHaveBeenCalled();
  });

  it("the database's refusal for a non-administrator is a permission message", async () => {
    const c = client({ data: null, error: { code: "42501", message: "Only a Leadership Hub administrator can change settings" } });
    expect(await applyUpdateSetting(c, { key: "stale_year", expectedVersion: 1, value: "2027" })).toMatchObject({ error: { kind: "forbidden" } });
  });

  it("settings: only stale_year, only a year", async () => {
    const c = client({ data: { key: "stale_year", version: 3, updated_at: "x" }, error: null });
    expect(await applyUpdateSetting(c, { key: "stale_year", expectedVersion: 2, value: "2027" })).toEqual({ ok: true, version: 3 });
    expect(c.rpc).toHaveBeenCalledWith("salon_update_setting", { p_key: "stale_year", p_expected_version: 2, p_value: "2027" });
    expect((await applyUpdateSetting(c, { key: "other", expectedVersion: 2, value: "2027" })).ok).toBe(false);
    expect((await applyUpdateSetting(c, { key: "stale_year", expectedVersion: 2, value: "soon" })).ok).toBe(false);
  });

  it("gap notes and resolutions use the generic calls; a resolution cannot be edited, only reopened", async () => {
    const c = client({ data: { id: ROW, version: 1 }, error: null });
    expect(await applyRowAdd(c, { kind: "gapNote", code: "KS-LAW", values: { text: "Check." } })).toEqual({ ok: true, version: 1 });
    expect(c.rpc).toHaveBeenCalledWith("salon_add_gap_note", { p_code: "KS-LAW", p_values: { text: "Check." } });
    expect(await applyRowAdd(c, { kind: "gapResolution", code: "KS-LAW", values: { gap: "A finding.", note: "Why" } })).toEqual({ ok: true, version: 1 });
    expect(c.rpc).toHaveBeenLastCalledWith("salon_resolve_gap", { p_code: "KS-LAW", p_values: { gap: "A finding.", note: "Why" } });
    expect((await applyRowAdd(c, { kind: "gapResolution", code: "KS-LAW", values: { gap: "A finding." } })).ok).toBe(false);
    expect((await applyRowUpdate(c, { kind: "gapResolution", id: ROW, expectedVersion: 1, changes: { note: "x" } })).ok).toBe(false);
    expect(await applyRowRemove(c, { kind: "gapResolution", id: ROW, expectedVersion: 1 })).toEqual({ ok: true, version: 1 });
    expect(c.rpc).toHaveBeenLastCalledWith("salon_reopen_gap", { p_id: ROW, p_expected_version: 1 });
  });
});

describe("documents", () => {
  const PATH = "KS-SRG/0a709e15-6aab-4e88-9d5d-1f2d3c4b5a69.pdf";
  type Head = Uint8Array | { ok: false };
  function withStorage(rpcResult: { data: unknown; error: { code?: string; message?: string } | null }, opts: { upload?: { message: string } | null; user?: unknown } = {}) {
    const base = client(rpcResult, opts.user === undefined ? { id: "u1" } : opts.user);
    const issued: string[] = [];
    const storage = {
      from: (bucket: string) => {
        expect(bucket).toBe("salon-documents");
        return {
          createSignedUploadUrl: async (path: string) => {
            issued.push(path);
            return opts.upload ? { data: null, error: opts.upload } : { data: { signedUrl: `https://files.example/upload/sign/${path}?token=t`, token: "t", path }, error: null };
          },
          createSignedUrl: vi.fn(async (_p: string, secs: number, o?: { download?: string | boolean }) => ({ data: { signedUrl: `https://files.example/signed?t=${secs}&d=${o?.download}` }, error: null })),
        };
      },
    };
    return { ...base, storage, issued };
  }
  const reader = (head: Head) => async () => ("ok" in head ? { ok: false, arrayBuffer: async () => new ArrayBuffer(0) } : { ok: true, arrayBuffer: async () => head.buffer as ArrayBuffer });
  const pdfHead = new TextEncoder().encode("%PDF-1.7 hello");

  it("step 1: checks name and size, then issues a one-time upload address for <code>/<uuid>.<ext> as the signed-in person", async () => {
    const c = withStorage({ data: null, error: null });
    const r = await applyFilePrepare(c, { code: "KS-SRG", name: "Lease.pdf", size: 5_000_000 });
    expect(r).toMatchObject({ ok: true, data: { contentType: "application/pdf", token: "t" } });
    expect(c.issued[0]).toMatch(/^KS-SRG\/[0-9a-f-]{36}\.pdf$/);
    expect(r.ok && r.data.path).toBe(c.issued[0]);
    expect(c.rpc).not.toHaveBeenCalled();
  });

  it("step 1 refuses bad input and a missing session before asking Storage for anything", async () => {
    const c = withStorage({ data: null, error: null });
    for (const input of [{ code: "bad code!", name: "a.pdf", size: 10 }, { code: "KS-SRG", name: "run.exe", size: 10 }, { code: "KS-SRG", name: "a.pdf", size: 26_214_401 }, { code: "KS-SRG", name: "a.pdf", size: 0 }, undefined]) {
      expect((await applyFilePrepare(c, input as never)).ok).toBe(false);
    }
    expect(c.issued).toHaveLength(0);
    const nobody = withStorage({ data: null, error: null }, { user: null });
    expect(await applyFilePrepare(nobody, { code: "KS-SRG", name: "a.pdf", size: 10 })).toMatchObject({ ok: false, error: { kind: "signin" } });
    expect(nobody.issued).toHaveLength(0);
  });

  it("step 1 maps Storage refusals: permission, ended session, unreachable service; no storage at all", async () => {
    const run = (message: string) => applyFilePrepare(withStorage({ data: null, error: null }, { upload: { message } }), { code: "KS-SRG", name: "a.pdf", size: 10 });
    expect(await run("new row violates row-level security policy")).toMatchObject({ ok: false, error: { kind: "forbidden" } });
    expect(await run("jwt expired")).toMatchObject({ ok: false, error: { kind: "signin" } });
    expect(await run("fetch failed")).toMatchObject({ ok: false, error: { kind: "unavailable" } });
    expect(await applyFilePrepare(client({ data: null, error: null }) as never, { code: "KS-SRG", name: "a.pdf", size: 10 })).toMatchObject({ ok: false, error: { kind: "unavailable" } });
  });

  it("step 2: reads the first bytes of the stored object, then registers it with the person's file name", async () => {
    const c = withStorage({ data: { id: ID, version: 1 }, error: null });
    const seen: { url: string; range: string }[] = [];
    const fetcher = async (url: string, init: { headers: Record<string, string> }) => {
      seen.push({ url, range: init.headers.Range });
      return reader(pdfHead)();
    };
    expect(await applyFileFinish(c, { code: "KS-SRG", path: PATH, name: " Lease.pdf " }, fetcher as never)).toEqual({ ok: true, version: 1 });
    expect(seen).toEqual([{ url: expect.stringContaining("t=60"), range: "bytes=0-15" }]);
    expect(c.rpc).toHaveBeenCalledWith("salon_register_file", { p_code: "KS-SRG", p_path: PATH, p_name: "Lease.pdf" });
  });

  it("step 2 refuses a stored file whose content is not its extension, and registers nothing", async () => {
    const c = withStorage({ data: { id: ID, version: 1 }, error: null });
    expect(await applyFileFinish(c, { code: "KS-SRG", path: PATH, name: "Lease.pdf" }, reader(new TextEncoder().encode("MZ......")) as never)).toMatchObject({ ok: false, error: { kind: "validation" } });
    expect(c.rpc).not.toHaveBeenCalled();
  });

  it("step 2 refuses an object that was never uploaded, a path of another salon or shape, and shows the database's refusal", async () => {
    const c = withStorage({ data: null, error: null });
    expect(await applyFileFinish(c, { code: "KS-SRG", path: PATH, name: "Lease.pdf" }, reader({ ok: false }) as never)).toMatchObject({ ok: false, error: { kind: "validation", message: "The file was not received. Try again." } });
    for (const path of ["NE-GI/0a709e15-6aab-4e88-9d5d-1f2d3c4b5a69.pdf", "KS-SRG/evil.pdf", "../x.pdf", 5]) {
      expect((await applyFileFinish(c, { code: "KS-SRG", path, name: "Lease.pdf" }, reader(pdfHead) as never)).ok).toBe(false);
    }
    expect(c.rpc).not.toHaveBeenCalled();
    const d = withStorage({ data: null, error: { code: "22023", message: "The file is too large (at most 25 MB)" } });
    expect(await applyFileFinish(d, { code: "KS-SRG", path: PATH, name: "Lease.pdf" }, reader(pdfHead) as never)).toMatchObject({ ok: false, error: { kind: "validation", message: "The file is too large (at most 25 MB)" } });
    const e = withStorage({ data: null, error: { code: "42501", message: "Not authorized" } });
    expect(await applyFileFinish(e, { code: "KS-SRG", path: PATH, name: "Lease.pdf" }, reader(pdfHead) as never)).toMatchObject({ ok: false, error: { kind: "forbidden" } });
  });

  it("lists, removes, restores and reads the history through the database functions", async () => {
    const list = client({ data: [{ id: ID, name: "Lease.pdf", size: 10, mime: "application/pdf", version: 1, uploaded_at: "2026-10-30T00:00:00Z" }], error: null });
    expect(await applyFileList(list, { code: "KS-SRG" })).toMatchObject({ ok: true, data: [{ name: "Lease.pdf" }] });
    expect(list.rpc).toHaveBeenCalledWith("salon_files", { p_code: "KS-SRG", p_removed: false });
    const gone = client({ data: [], error: null });
    await applyFileList(gone, { code: "KS-SRG", removed: true });
    expect(gone.rpc).toHaveBeenCalledWith("salon_files", { p_code: "KS-SRG", p_removed: true });
    const rm = client({ data: { id: ID, version: 2 }, error: null });
    expect(await applyFileRemove(rm, { id: ID, expectedVersion: 1 })).toEqual({ ok: true, version: 2 });
    expect(rm.rpc).toHaveBeenCalledWith("salon_remove_file", { p_id: ID, p_expected_version: 1 });
    const rs = client({ data: { id: ID, version: 3 }, error: null });
    expect(await applyFileRestore(rs, { id: ID, expectedVersion: 2 })).toEqual({ ok: true, version: 3 });
    expect(rs.rpc).toHaveBeenCalledWith("salon_restore_file", { p_id: ID, p_expected_version: 2 });
    expect(await applyFileRemove(client({ data: null, error: { code: "SL409", message: "x" } }), { id: ID, expectedVersion: 1 })).toMatchObject({ ok: false, error: { kind: "conflict" } });
    expect(await applyFileRemove(client({ data: null, error: null }), { id: "nope", expectedVersion: 1 })).toMatchObject({ ok: false });
    expect(await applyFileList(client({ data: null, error: null }), { code: "bad code" })).toMatchObject({ ok: false });
    const h = client({ data: [{ id: 1, at: "2026-10-30T00:00:00Z", by: null, action: "uploaded", name: "Lease.pdf", file: ID }], error: null });
    expect(await applyFileHistory(h, { code: "KS-SRG" })).toMatchObject({ ok: true, data: [{ action: "uploaded" }] });
  });

  it("signs a five-minute link for a file that is on file, named for download", async () => {
    const c = withStorage({ data: { path: "KS-SRG/x.pdf", name: "Owner's lease.pdf" }, error: null });
    expect(await applyFileUrl(c, { id: ID })).toEqual({ ok: true, data: { url: "https://files.example/signed?t=300&d=Owner's lease.pdf" } });
    expect(c.rpc).toHaveBeenCalledWith("salon_file_path", { p_id: ID });
    const gone = withStorage({ data: null, error: { code: "SL404", message: "That file no longer exists" } });
    expect(await applyFileUrl(gone, { id: ID })).toMatchObject({ ok: false, error: { kind: "gone" } });
    expect(await applyFileUrl(c, { id: "nope" })).toMatchObject({ ok: false });
  });
});

describe("bed models", () => {
  it("update and remove address the model by its key (p_key), add takes only the values", async () => {
    const u = client({ data: { key: "demo4", version: 4 }, error: null });
    expect(await applyRowUpdate(u, { kind: "model", id: "demo4", expectedVersion: 3, changes: { name: "N", lamps: [["Top", 1, "w", "p", ""]] } })).toEqual({ ok: true, version: 4 });
    expect(u.rpc).toHaveBeenCalledWith("salon_update_model", { p_key: "demo4", p_expected_version: 3, p_changes: { name: "N", lamps: [["Top", 1, "w", "p", ""]] } });
    const a = client({ data: { key: "newmodel", version: 1 }, error: null });
    expect(await applyRowAdd(a, { kind: "model", code: "", values: { name: "New", short: "N", maker: "M", level: "l1" } })).toEqual({ ok: true, version: 1 });
    expect(a.rpc).toHaveBeenCalledWith("salon_add_model", { p_values: { name: "New", short: "N", maker: "M", level: "l1" } });
    const r = client({ data: { key: "demo4", removed: true }, error: null });
    expect(await applyRowRemove(r, { kind: "model", id: "demo4", expectedVersion: 3 })).toEqual({ ok: true, version: 3 });
    expect(r.rpc).toHaveBeenCalledWith("salon_remove_model", { p_key: "demo4", p_expected_version: 3 });
  });
  it("refuses a key that is not a model key, and bad values, before calling the database", async () => {
    const c = client({ data: null, error: null });
    for (const id of ["../x", "Demo4", "", "a".repeat(31), ID]) expect((await applyRowUpdate(c, { kind: "model", id, expectedVersion: 1, changes: { name: "x" } })).ok).toBe(false);
    expect((await applyRowRemove(c, { kind: "model", id: "BAD KEY", expectedVersion: 1 })).ok).toBe(false);
    expect((await applyRowUpdate(c, { kind: "model", id: "demo4", expectedVersion: 1, changes: { total: 500 } })).ok).toBe(false);
    expect((await applyRowAdd(c, { kind: "model", code: "", values: { name: "x" } })).ok).toBe(false);
    expect(c.rpc).not.toHaveBeenCalled();
  });
  it("shows the database's refusal while beds use the model", async () => {
    const c = client({ data: null, error: { code: "22023", message: "3 beds use this model: remove or change them first" } });
    expect(await applyRowRemove(c, { kind: "model", id: "demo4", expectedVersion: 1 })).toMatchObject({ ok: false, error: { kind: "validation", message: "3 beds use this model: remove or change them first" } });
  });
  it("history, restore and the removed list accept models", async () => {
    const h = client({ data: { entries: [], source: null }, error: null });
    expect((await applyHistory(h, { table: "equipment_models", rowId: "demo4" })).ok).toBe(true);
    expect((await applyRestoreRecord(client({ data: { key: "demo4", version: 2 }, error: null }), { table: "equipment_models", auditId: 5 })).ok).toBe(true);
    expect((await applyRemovedRecords(client({ data: [], error: null }), { table: "equipment_models", code: "*" })).ok).toBe(true);
    expect((await applyRestoreValue(client({ data: { key: "demo4", version: 5 }, error: null }), { table: "equipment_models", id: "demo4", expectedVersion: 4, column: "lamp_note", auditId: 9 })).ok).toBe(true);
  });
});
