import { describe, expect, it } from "vitest";
import { CONFLICT_MESSAGE, HVAC_FIELDS, SALON_COLUMN_TO_KEY, isUuid, mapRpcError, parseHvacInput, validateHvacAdd, validateHvacChanges, validateSalonChanges } from "./edit";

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
    [{ tag: "T".repeat(41) }, "tag is too long (at most 40 characters)", "tag"],
    [{ make: "m".repeat(100000) }, "make is too long (at most 60 characters)", "make"],
    [{ location_note: "w".repeat(201) }, "location_note is too long (at most 200 characters)", "where"],
    [{ model: "a\nb" }, "model cannot contain line breaks or control characters", "model"],
    [{ tons: 1001 }, "tons must be at most 1000", "tons"],
  ])("refuses %j", (changes, message, fieldKey) => {
    expect(validateHvacChanges(changes)).toEqual({ kind: "validation", message, ...(fieldKey ? { field: fieldKey } : {}) });
  });
});

it("values at the limits are accepted", () => {
  expect(validateHvacChanges({ tag: "T".repeat(40), make: "m".repeat(60), location_note: "w".repeat(200), tons: 1000 })).toBeNull();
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

describe("validateSalonChanges (same rules and words as public.salon_update_salon)", () => {
  it("accepts good values and blanks", () => {
    expect(validateSalonChanges({ phone: "(402) 555-0100", sqft: "2,800", tv_counter: '55"', tv_lobby: '', tv_note: "wall mount", as_of: "10/01/2026" })).toBeNull();
    expect(validateSalonChanges({ sqft: "", phone: "", address: "", removed_note: "" })).toBeNull();
    expect(validateSalonChanges({ sqft: "2800", tv_lobby: '43.5"' })).toBeNull();
  });

  it.each([
    [{ phone: "12345" }, "phone must have at least 7 digits, or be blank", "phone"],
    [{ sqft: "2.5k" }, "sqft must be a whole number like 2,800, or blank", "sqft"],
    [{ sqft: "02,800" }, "sqft must be a whole number like 2,800, or blank", "sqft"],
    [{ tv_counter: "55" }, 'tv_counter must be a size like 55" or blank', "tvCounter"],
    [{ tv_lobby: "big" }, 'tv_lobby must be a size like 55" or blank', "tvLobby"],
    [{ brand_code: " " }, "brand_code cannot be blank", "brand"],
    [{ sheet: "" }, "sheet cannot be blank", "sheet"],
    [{ address: 5 }, "address must be text", "address"],
    [{ address: "x".repeat(201) }, "address is too long (at most 200 characters)", "address"],
    [{ removed_note: "a\nb" }, "removed_note cannot contain line breaks or control characters", "removedNote"],
    [{ name: "X" }, "Field name cannot be edited", undefined],
    [{}, "No changes given", undefined],
  ])("refuses %j", (changes, message, field) => {
    expect(validateSalonChanges(changes)).toEqual({ kind: "validation", message, ...(field ? { field } : {}) });
  });

  it("maps database 22023 messages to the salon field names", () => {
    expect(mapRpcError({ code: "22023", message: "address is too long (at most 200 characters)" }, SALON_COLUMN_TO_KEY).field).toBe("address");
    expect(mapRpcError({ code: "22023", message: 'tv_note must be text' }, SALON_COLUMN_TO_KEY).field).toBe("tvNote");
  });
});

describe("validateHvacAdd", () => {
  it("needs a tag and only the fields a new unit can have", () => {
    expect(validateHvacAdd({ tag: "T-1", tons: 3.5, mfg: "Jan 2024" })).toBeNull();
    expect(validateHvacAdd({ pos: "Roof" })).toMatchObject({ message: "tag cannot be blank", field: "tag" });
    expect(validateHvacAdd({ tag: " " })).toMatchObject({ message: "tag cannot be blank" });
    expect(validateHvacAdd({ tag: "T-1", age: 3 })).toMatchObject({ message: "Field age cannot be set on a new unit" });
    expect(validateHvacAdd({ tag: "T-1", retired: true })).toMatchObject({ message: "Field retired cannot be set on a new unit" });
    expect(validateHvacAdd({ tag: "T-1", tons: "x" })).toMatchObject({ message: "tons must be a number or blank" });
  });

  it("maps the database's 'tag is already used' message to the tag field", () => {
    expect(mapRpcError({ code: "22023", message: "tag T-1 is already used at this salon" })).toMatchObject({ kind: "validation", field: "tag" });
  });
});
