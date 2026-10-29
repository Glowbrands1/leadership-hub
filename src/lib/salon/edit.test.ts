import { describe, expect, it } from "vitest";
import { CONFLICT_MESSAGE, HVAC_FIELDS, isUuid, mapRpcError, parseHvacInput, validateHvacChanges } from "./edit";

const field = (key: string) => HVAC_FIELDS.find((f) => f.key === key)!;

describe("validateHvacChanges (same rules and words as the database function)", () => {
  it("accepts good values, blank tons and blank mfg", () => {
    expect(validateHvacChanges({ make: "Carrier", tons: 4.5, mfg: "Mar 2019", retired: true })).toBeNull();
    expect(validateHvacChanges({ tons: "", mfg: "" })).toBeNull();
  });

  it.each([
    [{ tons: "abc" }, "tons must be a number or blank", "tons"],
    [{ tons: -1 }, "tons must be a number or blank", "tons"],
    [{ retired: "yes" }, "retired must be true or false", "retired"],
    [{ mfg: "2019-03" }, 'mfg must look like "Mar 2019" or be blank', "mfg"],
    [{ tag: "   " }, "tag cannot be blank", "tag"],
    [{ make: 5 }, "make must be text", "make"],
    [{ age: 3 }, "Field age cannot be edited", undefined],
    [{}, "No changes given", undefined],
  ])("refuses %j", (changes, message, fieldKey) => {
    expect(validateHvacChanges(changes)).toEqual({ kind: "validation", message, ...(fieldKey ? { field: fieldKey } : {}) });
  });
});

describe("parseHvacInput", () => {
  it("trims text, turns numbers into numbers and keeps junk so the message comes from the rules", () => {
    expect(parseHvacInput(field("make"), "  Carrier ")).toBe("Carrier");
    expect(parseHvacInput(field("tons"), " 4.5 ")).toBe(4.5);
    expect(parseHvacInput(field("tons"), "")).toBe("");
    expect(parseHvacInput(field("tons"), "-1")).toBe("-1");
    expect(parseHvacInput(field("retired"), true)).toBe(true);
  });
});

describe("mapRpcError", () => {
  it("22023 becomes the database's own message, pinned to the page's field", () => {
    expect(mapRpcError({ code: "22023", message: "tons must be a number or blank" })).toEqual({ kind: "validation", message: "tons must be a number or blank", field: "tons" });
    expect(mapRpcError({ code: "22023", message: "tag cannot be blank" }).field).toBe("tag");
    expect(mapRpcError({ code: "22023", message: "location_note must be text" }).field).toBe("where");
    expect(mapRpcError({ code: "22023", message: "No changes given" }).field).toBeUndefined();
  });

  it("SL409 is the conflict message", () => {
    expect(mapRpcError({ code: "SL409", message: "anything" })).toEqual({ kind: "conflict", message: "Someone else changed this. Review and retry." });
    expect(CONFLICT_MESSAGE).toBe("Someone else changed this. Review and retry.");
  });

  it("42501 is a permission message, SL404 a missing-item message, an expired session asks to sign in", () => {
    expect(mapRpcError({ code: "42501", message: "x" })).toMatchObject({ kind: "forbidden", message: "You do not have permission to edit Salon Details." });
    expect(mapRpcError({ code: "SL404", message: "x" }).kind).toBe("gone");
    expect(mapRpcError({ code: "PGRST301", message: "JWT expired" }).kind).toBe("signin");
  });

  it("anything else (network, gateway, unknown) is a retryable 'could not reach', never 'no access'", () => {
    for (const e of [{ code: "", message: "TypeError: fetch failed" }, { code: "PGRST002", message: "schema cache" }, { code: "08006", message: "down" }, null, undefined]) {
      const r = mapRpcError(e);
      expect(r.kind).toBe("unavailable");
      expect(r.message).toMatch(/try again/i);
      expect(r.message).not.toMatch(/no access|permission/i);
    }
  });
});

describe("isUuid", () => {
  it("accepts a uuid and nothing else", () => {
    expect(isUuid("0a709e15-6aab-4e88-9d5d-1f2d3c4b5a69")).toBe(true);
    for (const v of ["", "1", "0a709e15", null, 5, "0a709e15-6aab-4e88-9d5d-1f2d3c4b5a69x"]) expect(isUuid(v)).toBe(false);
  });
});
