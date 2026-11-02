import { describe, expect, it } from "vitest";
import { CONFLICT_MESSAGE, HVAC_FIELDS, SALON_COLUMN_TO_KEY, isUuid, mapRpcError, parseHvacInput, validateBedAdd, validateBedChanges, validateDoorAdd, validateDoorChanges, validateFixtureAdd, validateFixtureChanges, validateGapNoteChanges, validateGapNoteAdd, validateGapResolutionAdd, validateDiscrepancyAction, validateStaleYear, validateLeaseChanges, validateDocChanges, validateActionChanges, validateBillbackChanges, validateBillbackAdd, validateActionAdd, validateDocAdd, validateRoomAdd, validateRoomChanges, roomProblem, validateLegendAdd, validateLegendChanges, parseInput, FIXTURE_FIELDS, validateHvacAdd, validateHvacChanges, validateSalonChanges, BED_COLUMN_TO_KEY, lampsToLines, parseLamps, validateModelAdd, validateModelChanges, ROW_KINDS } from "./edit";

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

describe("validateBedChanges / validateBedAdd (same rules and words as public.salon_update_bed)", () => {
  it("accepts good values", () => {
    expect(validateBedChanges({ model: "sampleshaper", sn: "SN-1", time: "20 min", notes: ["a", "b"], installed: "", mfg: "Jan 1, 2020" })).toBeNull();
    expect(validateBedChanges({ notes: [] })).toBeNull();
    expect(validateBedAdd({ model: "sampleshaper" })).toBeNull();
  });

  it.each([
    [{ model: " " }, "model cannot be blank", "model"],
    [{ model: "m".repeat(61) }, "model is too long (at most 60 characters)", "model"],
    [{ sn: "s".repeat(61) }, "sn is too long (at most 60 characters)", "sn"],
    [{ time: "t".repeat(41) }, "time is too long (at most 40 characters)", "time"],
    [{ asset: "a".repeat(41) }, "asset is too long (at most 40 characters)", "asset"],
    [{ asset: "a\nb" }, "asset cannot contain line breaks or control characters", "asset"],
    [{ sn: 5 }, "sn must be text", "sn"],
    [{ sn: "a\nb" }, "sn cannot contain line breaks or control characters", "sn"],
    [{ notes: "x" }, "notes must be a list of text", "notes"],
    [{ notes: [1] }, "notes must be a list of text", "notes"],
    [{ notes: Array(21).fill("n") }, "notes has too many items (at most 20)", "notes"],
    [{ notes: ["n".repeat(201)] }, "notes has a note longer than 200 characters", "notes"],
    [{ notes: ["a\nb"] }, "notes cannot contain line breaks or control characters", "notes"],
    [{ level: "l1" }, "Field level cannot be edited", undefined],
    [{}, "No changes given", undefined],
  ])("refuses %j", (changes, message, field) => {
    expect(validateBedChanges(changes)).toEqual({ kind: "validation", message, ...(field ? { field } : {}) });
  });

  it("a new bed needs a model and only bed fields", () => {
    expect(validateBedAdd({ sn: "x" })).toMatchObject({ message: "model cannot be blank", field: "model" });
    expect(validateBedAdd({ model: "m", level: "l1" })).toMatchObject({ message: "Field level cannot be set on a new bed" });
  });

  it("maps database messages to the bed field", () => {
    expect(mapRpcError({ code: "22023", message: "sn X is already used by another bed at this salon" }, BED_COLUMN_TO_KEY)).toMatchObject({ kind: "validation", field: "sn" });
    expect(mapRpcError({ code: "22023", message: "notes has a note longer than 200 characters" }, BED_COLUMN_TO_KEY).field).toBe("notes");
    expect(mapRpcError({ code: "22023", message: "model nope is not a known bed model" }, BED_COLUMN_TO_KEY)).toMatchObject({ kind: "validation" });
  });

  it("maps the restore-a-duplicate-tag message to the tag field", () => {
    expect(mapRpcError({ code: "22023", message: "tag X is already used at this salon. Rename that unit first, then restore." })).toMatchObject({ field: "tag" });
  });
});

describe("fixtures, doors and legend items (same rules and words as the database functions)", () => {
  it("accepts good values, including a marker just outside the plan", () => {
    expect(validateFixtureChanges({ fixture_key: "mw", what: "Main water shut-off", x: -30, y: 5000, inside: false })).toBeNull();
    expect(validateDoorChanges({ label: "Front Door", x: 20, y: -30, w: 60, h: 20.5 })).toBeNull();
    expect(validateLegendChanges({ item: "X = Exit sign" })).toBeNull();
  });

  it.each([
    [validateFixtureChanges, { fixture_key: "E X" }, "fixture_key must be letters or digits, like EX, F or mw", "key"],
    [validateFixtureChanges, { fixture_key: "ABCDEFG" }, "fixture_key is too long (at most 6 characters)", "key"],
    [validateFixtureChanges, { what: " " }, "what cannot be blank", "what"],
    [validateFixtureChanges, { x: -1001 }, "x must be a number between -1000 and 5000", "x"],
    [validateFixtureChanges, { y: "5" }, "y must be a number between -1000 and 5000", "y"],
    [validateFixtureChanges, { x: 1.2345 }, "x can have at most 3 decimals", "x"],
    [validateFixtureChanges, { inside: "yes" }, "inside must be true or false", "inside"],
    [validateFixtureChanges, { sort: 1 }, "Field sort cannot be edited", undefined],
    [validateDoorChanges, { w: 0 }, "w must be a number between 1 and 5000", "w"],
    [validateDoorChanges, { h: 5001 }, "h must be a number between 1 and 5000", "h"],
    [validateDoorChanges, { label: "L".repeat(41) }, "label is too long (at most 40 characters)", "label"],
    [validateDoorChanges, { label: "a\nb" }, "label cannot contain line breaks or control characters", "label"],
    [validateLegendChanges, { item: " " }, "item cannot be blank", "item"],
    [validateLegendChanges, { item: "L".repeat(201) }, "item is too long (at most 200 characters)", "item"],
    [validateLegendChanges, { item: 5 }, "item must be text", "item"],
    [validateLegendChanges, {}, "No changes given", undefined],
  ])("refuses %#", (fn, changes, message, field) => {
    expect(fn(changes as never)).toEqual({ kind: "validation", message, ...(field ? { field } : {}) });
  });

  it("new rows need their required fields and nothing off-list", () => {
    expect(validateFixtureAdd({ fixture_key: "EX", x: 1 })).toMatchObject({ message: "y is required", field: "y" });
    expect(validateFixtureAdd({ fixture_key: "EX", x: 1, y: 2 })).toBeNull();
    expect(validateFixtureAdd({ fixture_key: "EX", x: 1, y: 2, sort: 3 })).toMatchObject({ message: "Field sort cannot be set on a new fixture" });
    expect(validateDoorAdd({ label: "D", x: 1, y: 1, w: 2 })).toMatchObject({ message: "h is required" });
    expect(validateLegendAdd({})).toMatchObject({ message: "item is required" });
  });

  it("decimal input becomes a number; junk is passed on so the rule words come from one place", () => {
    const x = FIXTURE_FIELDS.find((f) => f.key === "x")!;
    expect(parseInput(x, " 12.5 ")).toBe(12.5);
    expect(parseInput(x, "-30")).toBe(-30);
    expect(parseInput(x, "")).toBe("");
    expect(parseInput(x, "abc")).toBe("abc");
  });
});

describe("rooms (same rules and words as public.salon_update_room)", () => {
  it("accepts good values", () => {
    expect(validateRoomChanges({ room_id: "12", level: "l3", label: "Front", dims: "9 x 10", map_label: "Hot", x: -30, y: 5000, w: 80.5, h: 60, stand_up: true, inactive: false })).toBeNull();
    expect(validateRoomChanges({ room_id: "", label: "", dims: "" })).toBeNull();
  });

  it.each([
    [{ level: "l9" }, "level must be one of l1, l2, l3, l4, vpro, spa, empty, util", "level"],
    [{ room_id: "1 2" }, "room_id must be letters or digits, or blank", "roomId"],
    [{ room_id: "123456789" }, "room_id is too long (at most 8 characters)", "roomId"],
    [{ dims: "d".repeat(41) }, "dims is too long (at most 40 characters)", "dims"],
    [{ label: "a\nb" }, "label cannot contain line breaks or control characters", "label"],
    [{ x: -1001 }, "x must be a number between -1000 and 5000", "x"],
    [{ w: 0 }, "w must be a number between 1 and 5000", "w"],
    [{ y: 1.2345 }, "y can have at most 3 decimals", "y"],
    [{ stand_up: "yes" }, "stand_up must be true or false", "standUp"],
    [{ baseline: {} }, "Field baseline cannot be edited", undefined],
  ])("refuses %#", (changes, message, field) => {
    expect(validateRoomChanges(changes as never)).toEqual({ kind: "validation", message, ...(field ? { field } : {}) });
  });

  it("level and number rules: no Empty/Support with beds, a bed room needs a number", () => {
    expect(roomProblem("5", "empty", 2)).toMatchObject({ message: "Rm 5 has 2 beds. Remove them first, then set the room to Empty.", field: "level" });
    expect(roomProblem("5", "util", 1)).toMatchObject({ message: "Rm 5 has 1 bed. Remove them first, then set the room to Utility." });
    expect(roomProblem("5", "empty", 0)).toBeNull();
    expect(roomProblem(null, "l1", 0)).toMatchObject({ message: "A bed room needs a room number.", field: "roomId" });
    expect(roomProblem(null, "util", 0)).toBeNull();
    expect(roomProblem("5", "l2", 3)).toBeNull();
  });

  it("a new room needs level, position and size, and a number if it is a bed room", () => {
    expect(validateRoomAdd({ level: "empty", x: 1, y: 1, w: 2 })).toMatchObject({ message: "h is required" });
    expect(validateRoomAdd({ level: "l1", x: 1, y: 1, w: 2, h: 2 })).toMatchObject({ message: "A bed room needs a room number." });
    expect(validateRoomAdd({ level: "l1", room_id: "7", x: 1, y: 1, w: 2, h: 2 })).toBeNull();
    expect(validateRoomAdd({ level: "util", x: 1, y: 1, w: 2, h: 2, label: "Storage" })).toBeNull();
    expect(validateRoomAdd({ level: "util", x: 1, y: 1, w: 2, h: 2, baseline: {} })).toMatchObject({ message: "Field baseline cannot be set on a new room" });
  });
});

describe("lease, documents, actions and billbacks (same rules and words as the database functions)", () => {
  it("accepts good values; long text may keep its line breaks", () => {
    expect(validateLeaseChanges({ expires: "2030-01-31", notice_deadline: "", location: "Place", cam_cap: "a\nb", hvac_gaps: ["x", "y"], term_note: "line\n\tindented" })).toBeNull();
    expect(validateActionChanges({ action: "Do it", codes: ["KS-LAW"], due: "2026-12-01", status: "Open" })).toBeNull();
    expect(validateBillbackChanges({ low: 100, high: 250.75, status: "Paid" })).toBeNull();
    expect(validateDocChanges({ file_name: "Lease 1.pdf" })).toBeNull();
  });

  it.each([
    [validateLeaseChanges, { expires: "soon" }, "expires must be a date like 2027-06-30, or blank", "expires"],
    [validateLeaseChanges, { expires: "2027-02-30" }, "expires must be a date like 2027-06-30, or blank", "expires"],
    [validateLeaseChanges, { notice_deadline: "6/30/2027" }, "notice_deadline must be a date like 2027-06-30, or blank", "notice_deadline"],
    [validateLeaseChanges, { location: " " }, "location cannot be blank", "location"],
    [validateLeaseChanges, { status: "s".repeat(41) }, "status is too long (at most 40 characters)", "status"],
    [validateLeaseChanges, { cam_cap: "c".repeat(1001) }, "cam_cap is too long (at most 1000 characters)", "cam_cap"],
    [validateLeaseChanges, { term_note: "a\u0001b" }, "term_note cannot contain control characters", "term_note"],
    [validateLeaseChanges, { hvac_gaps: "x" }, "hvac_gaps must be a list of text", "hvac_gaps"],
    [validateLeaseChanges, { hvac_gaps: Array(31).fill("g") }, "hvac_gaps has too many items (at most 30)", "hvac_gaps"],
    [validateLeaseChanges, { cam: {} }, "Field cam cannot be edited", undefined],
    [validateActionChanges, { action: " " }, "action cannot be blank", "action"],
    [validateActionChanges, { due: "Friday" }, "due must be a date like 2027-06-30, or blank", "due"],
    [validateActionChanges, { n: 5 }, "Field n cannot be edited", undefined],
    [validateBillbackChanges, { low: -1 }, "low must be an amount between 0 and 10000000", "low"],
    [validateBillbackChanges, { high: 1.234 }, "high can have at most 2 decimals", "high"],
    [validateBillbackChanges, { low: 500, high: 100 }, "low cannot be more than high", "low"],
    [validateDocChanges, { file_name: "" }, "file_name cannot be blank", "file_name"],
  ])("refuses %#", (fn, changes, message, field) => {
    expect(fn(changes as never)).toEqual({ kind: "validation", message, ...(field ? { field } : {}) });
  });

  it("new rows need their required fields", () => {
    expect(validateDocAdd({})).toMatchObject({ message: "file_name is required" });
    expect(validateActionAdd({ action: "Do it" })).toBeNull();
    expect(validateBillbackAdd({ code: "KS-LAW", store: "S", what: "W", low: 1 })).toMatchObject({ message: "high is required" });
    expect(validateBillbackAdd({ code: "KS-LAW", store: "S", what: "W", low: 5, high: 2 })).toMatchObject({ message: "low cannot be more than high" });
  });
});

describe("gap notes, resolutions, register actions and the stale year", () => {
  it("typed notes and resolutions", () => {
    expect(validateGapNoteChanges({ text: "Check the roof." })).toBeNull();
    expect(validateGapNoteChanges({ text: " " })).toMatchObject({ message: "text cannot be blank" });
    expect(validateGapNoteChanges({ text: "t".repeat(301) })).toMatchObject({ message: "text is too long (at most 300 characters)" });
    expect(validateGapNoteChanges({ text: "a\nb" })).toMatchObject({ message: "text cannot contain line breaks or control characters" });
    expect(validateGapNoteAdd({})).toMatchObject({ message: "text is required" });
    expect(validateGapResolutionAdd({ gap: "A finding." })).toMatchObject({ message: "note is required" });
    expect(validateGapResolutionAdd({ gap: "A finding.", note: " " })).toMatchObject({ message: "note cannot be blank" });
    expect(validateGapResolutionAdd({ gap: "A finding.", note: "n".repeat(501) })).toMatchObject({ message: "note is too long (at most 500 characters)" });
    expect(validateGapResolutionAdd({ gap: "A finding.", note: "Counted again" })).toBeNull();
  });

  it("register actions always need a note", () => {
    expect(validateDiscrepancyAction("confirm_newer", "Confirmed by phone")).toBeNull();
    expect(validateDiscrepancyAction("reopen", "Looking again")).toBeNull();
    expect(validateDiscrepancyAction("shrug", "n")).toMatchObject({ message: "action must be one of confirm_newer, keep_original, mark_disputed, reopen" });
    expect(validateDiscrepancyAction("confirm_newer", " ")).toMatchObject({ message: "note cannot be blank", field: "note" });
    expect(validateDiscrepancyAction("keep_original", "n".repeat(501))).toMatchObject({ message: "note is too long (at most 500 characters)" });
  });

  it("the stale year is a year", () => {
    expect(validateStaleYear("2027")).toBeNull();
    for (const v of ["abcd", "1999", "20277", 2027, ""]) expect(validateStaleYear(v)).toMatchObject({ message: "stale_year must be a year like 2026" });
  });
});


describe("bed model rules", () => {
  it("lamp lines and lamp rows convert both ways", () => {
    expect(parseLamps("Top | 24 | 200w | P-1 | A lamp\n\n Facial|4|800w|—| ")).toEqual([["Top", 24, "200w", "P-1", "A lamp"], ["Facial", 4, "800w", "—", ""]]);
    expect(lampsToLines([["Top", 24, "200w", "P-1", "A lamp"], ["X", null, "w", "p", ""]])).toBe("Top | 24 | 200w | P-1 | A lamp\nX |  | w | p | ");
    expect(parseInput({ key: "lamps", column: "lamps", label: "Lamps", kind: "lamps" }, "A | 1 | b | c | d")).toEqual([["A", 1, "b", "c", "d"]]);
  });
  it("uses the database's words", () => {
    expect(validateModelChanges({ name: " " })?.message).toBe("name cannot be blank");
    expect(validateModelChanges({ name: "n".repeat(81) })?.message).toBe("name is too long (at most 80 characters)");
    expect(validateModelChanges({ level: "l9" })?.message).toBe("level must be one of l4, vpro, l3, l2, l1, spa");
    expect(validateModelChanges({ total: 0 })?.message).toBe("total must be a whole number from 1 to 99, or blank");
    expect(validateModelChanges({ total: "" })).toBeNull();
    expect(validateModelChanges({ total: null })).toBeNull();
    expect(validateModelChanges({ total: 40, time: "12 min", lamp_note: "a\nb" })).toBeNull(); // a note may have line breaks
    expect(validateModelChanges({ lamps: "x" })?.message).toBe("lamps must be a list of lamp rows");
    expect(validateModelChanges({ lamps: [["a", 1, "b", "c"]] })?.message).toBe("lamp row 1 must have 5 parts: position, count, watts, part number, description");
    expect(validateModelChanges({ lamps: [["a", -1, "b", "c", "d"]] })?.message).toBe("lamp row 1: count must be a whole number from 0 to 999");
    expect(validateModelChanges({ lamps: [[" ", 1, "b", "c", "d"]] })?.message).toBe("lamp row 1: position cannot be blank");
    expect(validateModelChanges({ lamps: Array(41).fill(["a", 1, "b", "c", "d"]) })?.message).toBe("lamps has too many rows (at most 40)");
    expect(validateModelChanges({ model_key: "x" })?.message).toBe("Field model_key cannot be edited");
    expect(validateModelAdd({ short: "s", maker: "m", level: "l1" })?.message).toBe("name is required");
    expect(validateModelAdd({ name: "n", short: "s", maker: "m", level: "l1", model_key: "x" })?.message).toBe("Field model_key cannot be set on a new model");
    expect(validateModelAdd({ name: "n", short: "s", maker: "m", level: "l1", lamps: [] })).toBeNull();
    expect(ROW_KINDS.model).toMatchObject({ table: "equipment_models", idKind: "key", addArg: "none" });
  });
});
