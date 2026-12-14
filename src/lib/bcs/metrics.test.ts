import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BCS_METRICS, BCS_STORES, bcsStoreByName, bcsStoreByNumber } from "./metrics";

const sql = readFileSync(join(process.cwd(), "supabase/migrations/20270101120000_bcs_figures.sql"), "utf8");

describe("BCS stores and measures", () => {
  it("are the same seven stores and the same measures the migration seeds", () => {
    const stores = [...sql.matchAll(/\('(\d{4})', '((?:[^']|'')+)', \d\)/g)].map((m) => [m[1], m[2].replace("''", "'")]);
    expect(stores).toEqual(BCS_STORES.map((s) => [s.number, s.name]));
    const metrics = [...sql.matchAll(/\('([a-z_]+)', '[^']+', '(currency|count|percent|ratio)'\)/g)].map((m) => [m[1], m[2]]);
    expect(metrics).toEqual(BCS_METRICS.map((m) => [m.code, m.unit]));
  });

  it("are exactly the seven stores asked for", () => {
    expect(BCS_STORES.map((s) => `${s.number} ${s.name}`)).toEqual([
      "0066 Kearney", "0067 Bellevue", "0219 Lee's Summit", "0225 Sioux Falls", "0236 Grand Island", "0264 Omaha Dodge", "0309 Sioux Falls Dawley Farms",
    ]);
  });

  it("matches report names exactly (case and spacing aside), never loosely", () => {
    expect(bcsStoreByName("SD Dawley farms")).toBe("0309");
    expect(bcsStoreByName("  MO  Lees Summit ")).toBe("0219");
    expect(bcsStoreByName("Dawley")).toBeNull();
    expect(bcsStoreByName("NE Grand Island 2")).toBeNull();
    expect(bcsStoreByNumber("66")).toBe("0066");
    expect(bcsStoreByNumber("0123")).toBeNull();
  });
});
