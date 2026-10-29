import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { applyHvacUpdate } = await import("./edit.server");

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
